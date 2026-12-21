import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';

import { Order, Payment } from '../schema/orders.ts';
import { Participant, Group, GroupSeat, TicketType } from '../schema/participants.ts';
import { ScanEvent } from '../schema/scans.ts';
import { ATTENDANCE_MODES, CURRENCIES, GENDERS } from '../constants/enums.ts';
import { authenticateStaff, requireRole } from './auth.ts';
import { lookupOrRecoverProviderOrder } from './participants.ts';
import { listPaidPayments, recordGateScan } from '../lib/gate-scan.ts';
import { toE164 } from '../lib/phone.ts';


const router = express.Router();

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRefCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  return `HGC-${out}`;
}

function generateToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashQrToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function accessTokenFor(orderId: unknown): string {
  const secret = process.env.QR_TOKEN_SECRET;
  if (!secret || secret.length < 16) return '';
  return tokenDigest('order-access:' + String(orderId), secret);
}

function qrTokenFor(participantId: unknown): string {
  const secret = process.env.QR_TOKEN_SECRET;
  if (!secret || secret.length < 16) return '';
  return tokenDigest('participant:' + String(participantId), secret);
}

function tokenDigest(value: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url').slice(0, 32);
}

async function ticketsForOrder(order: any) {
  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
  const group: any = order.isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;

  return {
    order: {
      reference: order.reference,
      currency: order.currency,
      totalMinor: order.totalMinor,
      isGroup: !!order.isGroup,
      groupName: order.groupName || null,
    },
    participants: participants.map((participant) => ({
      id: String(participant._id),
      refCode: participant.refCode,
      name: participant.name,
      status: participant.status,
      qrToken: qrTokenFor(participant._id),
    })),
    group: group
      ? {
          id: String(group._id),
          totalSeats: group.totalSeats,
          claimedSeats: group.claimedSeats,
          managementToken: group.managementToken,
          qrToken: `HGCGROUP.${String(order._id)}.${accessTokenFor(order._id)}`,
        }
      : null,
  };
}

function isPlaceholderParticipant(participant: any): boolean {
  return participant?.name === 'Anonymous (recovered)' || participant?.phoneE164 === '+0000000000';
}

async function recoveryState(order: any) {
  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
  const group: any = order.isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;
  const needsDetails =
    participants.length === 0 ||
    participants.some(isPlaceholderParticipant) ||
    (!!order.isGroup && !group) ||
    (!!order.isGroup && participants.some((participant) => !participant.groupId));

  return {
    needsDetails,
    prefill: {
      registrationType: order.isGroup ? 'group' : 'individual',
      name: order.payerName === 'Anonymous (recovered)' ? '' : order.payerName || '',
      phone: order.payerPhoneE164 === '+0000000000' ? '' : order.payerPhoneE164 || '',
      email: order.payerEmail || '',
      country: order.country || '',
      state: order.state || '',
      chapterZone: participants[0]?.chapterZone || '',
      attendanceMode: order.attendanceMode || 'not_sure',
      gender: order.gender || '',
      firstTime: !!order.firstTime,
      isMinor: !!order.isMinor,
      guardianName: participants[0]?.guardianName || '',
      guardianPhone: participants[0]?.guardianPhoneE164 || '',
      groupName: order.groupName || group?.chapterZoneName || '',
      totalSeats: group?.totalSeats || order.seats || (order.isGroup ? 2 : 1),
      leaderName: group?.leaderName || order.payerName || '',
      leaderPhone: group?.leaderPhoneE164 || (order.payerPhoneE164 === '+0000000000' ? '' : order.payerPhoneE164 || ''),
      leaderEmail: group?.leaderEmail || order.payerEmail || '',
    },
  };
}

async function resolveTicketTypeId(raw: unknown) {
  if (raw && mongoose.isValidObjectId(String(raw))) return new mongoose.Types.ObjectId(String(raw));
  const active: any = await TicketType.findOne({ isActive: true }).sort({ createdAt: 1 }).select('_id').lean();
  if (active?._id) return active._id;
  const anyType: any = await TicketType.findOne({}).sort({ createdAt: 1 }).select('_id').lean();
  return anyType?._id || null;
}

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function oneOf<T extends readonly string[]>(values: T, value: unknown, fallback: T[number]): T[number] {
  return values.includes(String(value) as T[number]) ? (String(value) as T[number]) : fallback;
}

router.get(
  '/admin/dashboard-stats',
  authenticateStaff,
  requireRole('admin'),
  async (_req: Request, res: Response) => {
    try {
      const empty = {
        totalPaidParticipants: 0,
        attendanceTotals: { physically: 0, online: 0, not_sure: 0 },
        genderTotals: { male: 0, female: 0 },
        firstTimeTotals: { yes: 0, no: 0 },
        children: 0,
        qrScans: 0,
        scannedParticipants: 0,
        checkedInParticipants: 0,
        byState: [] as Array<{ name: string; total: number }>,
        byNation: [] as Array<{ name: string; total: number }>,
        financeByCurrency: [] as Array<{
          currency: string;
          orders: number;
          seats: number;
          grossMinor: number;
          feeMinor: number;
          netMinor: number;
        }>,
      };

      const [kpiRows, scanRows, locationRows, financeRows] = await Promise.all([
        Order.aggregate([
          { $match: { status: 'paid' } },
          {
            $project: {
              seats: { $ifNull: ['$seats', 0] },
              isGroup: { $eq: ['$isGroup', true] },
              attendanceMode: { $ifNull: ['$attendanceMode', 'not_sure'] },
              attendanceCounts: { $ifNull: ['$attendanceCounts', {}] },
              gender: { $ifNull: ['$gender', null] },
              genderCounts: { $ifNull: ['$genderCounts', {}] },
              firstTime: { $eq: ['$firstTime', true] },
              firstTimeCounts: { $ifNull: ['$firstTimeCounts', {}] },
              isMinor: { $eq: ['$isMinor', true] },
              hasChildren: { $eq: ['$hasChildren', true] },
              childCount: { $ifNull: ['$childCount', 0] },
              country: { $ifNull: ['$country', 'Unknown'] },
              state: { $ifNull: ['$state', null] },
            },
          },
          {
            $group: {
              _id: null,
              totalPaidParticipants: { $sum: '$seats' },
              physically: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$attendanceCounts.physically', 0] },
                    { $cond: [{ $eq: ['$attendanceMode', 'physically'] }, '$seats', 0] },
                  ],
                },
              },
              online: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$attendanceCounts.online', 0] },
                    { $cond: [{ $eq: ['$attendanceMode', 'online'] }, '$seats', 0] },
                  ],
                },
              },
              not_sure: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$attendanceCounts.not_sure', 0] },
                    { $cond: [{ $eq: ['$attendanceMode', 'not_sure'] }, '$seats', 0] },
                  ],
                },
              },
              male: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$genderCounts.male', 0] },
                    { $cond: [{ $eq: ['$gender', 'male'] }, '$seats', 0] },
                  ],
                },
              },
              female: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$genderCounts.female', 0] },
                    { $cond: [{ $eq: ['$gender', 'female'] }, '$seats', 0] },
                  ],
                },
              },
              firstYes: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$firstTimeCounts.yes', 0] },
                    { $cond: ['$firstTime', '$seats', 0] },
                  ],
                },
              },
              firstNo: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $ifNull: ['$firstTimeCounts.no', 0] },
                    { $cond: ['$firstTime', 0, '$seats'] },
                  ],
                },
              },
              children: {
                $sum: {
                  $cond: [
                    '$isGroup',
                    { $cond: ['$hasChildren', '$childCount', 0] },
                    { $cond: ['$isMinor', '$seats', 0] },
                  ],
                },
              },
            },
          },
        ]),
        ScanEvent.aggregate([
          { $match: { result: 'valid' } },
          {
            $group: {
              _id: null,
              qrScans: { $sum: 1 },
              scannedParticipants: { $sum: { $ifNull: ['$seats', 1] } },
            },
          },
        ]),
        Order.aggregate([
          { $match: { status: 'paid' } },
          {
            $project: {
              seats: { $ifNull: ['$seats', 0] },
              nation: {
                $cond: [
                  { $in: [{ $ifNull: ['$country', ''] }, ['', null]] },
                  'Unknown',
                  '$country',
                ],
              },
              state: {
                $cond: [
                  { $in: [{ $ifNull: ['$state', ''] }, ['', null]] },
                  null,
                  '$state',
                ],
              },
            },
          },
          {
            $facet: {
              states: [
                { $match: { state: { $ne: null } } },
                {
                  $group: {
                    _id: { nation: '$nation', state: '$state' },
                    total: { $sum: '$seats' },
                  },
                },
                { $sort: { total: -1, '_id.state': 1 } },
                { $limit: 12 },
                {
                  $project: {
                    name: {
                      $cond: [
                        { $eq: ['$_id.nation', 'Nigeria'] },
                        '$_id.state',
                        { $concat: ['$_id.state', ' · ', '$_id.nation'] },
                      ],
                    },
                    total: 1,
                    _id: 0,
                  },
                },
              ],
              nations: [
                { $group: { _id: '$nation', total: { $sum: '$seats' } } },
                { $sort: { total: -1, _id: 1 } },
                { $limit: 12 },
                { $project: { name: '$_id', total: 1, _id: 0 } },
              ],
            },
          },
        ]),
        // Return every supported currency, even with no paid orders.
        Order.aggregate([
          { $match: { status: 'paid' } },
          {
            $group: {
              _id: { $toUpper: { $ifNull: ['$currency', 'NGN'] } },
              orders: { $sum: 1 },
              seats: { $sum: { $ifNull: ['$seats', 0] } },
              grossMinor: { $sum: { $ifNull: ['$totalMinor', 0] } },
              feeMinor: { $sum: { $ifNull: ['$feeMinor', 0] } },
            },
          },
          {
            $project: {
              _id: 0,
              currency: '$_id',
              orders: 1,
              seats: 1,
              grossMinor: 1,
              feeMinor: 1,
              netMinor: { $subtract: ['$grossMinor', '$feeMinor'] },
            },
          },
          { $sort: { currency: 1 } },
        ]),
      ]);

      const kpi = (kpiRows[0] as any) || {};
      const scans = (scanRows[0] as any) || {};
      const locations = (locationRows[0] as any) || {};

      const financeByCurrency = CURRENCIES.map((currency) => {
        const row = (financeRows as any[]).find((item) => item.currency === currency);
        return {
          currency,
          orders: Number(row?.orders) || 0,
          seats: Number(row?.seats) || 0,
          grossMinor: Number(row?.grossMinor) || 0,
          feeMinor: Number(row?.feeMinor) || 0,
          netMinor: Number(row?.netMinor) || 0,
        };
      });

      const checkedInCount = await Participant.countDocuments({
        status: 'checked_in',
        deletedAt: null,
      });

      return res.json({
        ...empty,
        totalPaidParticipants: Number(kpi.totalPaidParticipants) || 0,
        attendanceTotals: {
          physically: Number(kpi.physically) || 0,
          online: Number(kpi.online) || 0,
          not_sure: Number(kpi.not_sure) || 0,
        },
        genderTotals: {
          male: Number(kpi.male) || 0,
          female: Number(kpi.female) || 0,
        },
        firstTimeTotals: {
          yes: Number(kpi.firstYes) || 0,
          no: Number(kpi.firstNo) || 0,
        },
        children: Number(kpi.children) || 0,
        qrScans: Number(scans.qrScans) || 0,
        scannedParticipants: Number(scans.scannedParticipants) || 0,
        checkedInParticipants: Number(scans.scannedParticipants) || checkedInCount || 0,
        byState: Array.isArray(locations.states) ? locations.states : [],
        byNation: Array.isArray(locations.nations) ? locations.nations : [],
        financeByCurrency,
      });
    } catch (err) {
      console.error('[GET /admin/dashboard-stats] error:', err);
      return res.status(500).json({ error: 'Failed to load dashboard statistics' });
    }
  }
);

router.get(
  '/admin/participants',
  authenticateStaff,
  requireRole('staff'),
  async (_req: Request, res: Response) => {
    try {
      const participants = await Participant.find({ deletedAt: null })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      return res.json({
        participants: participants.map((att: any) => ({ ...att, id: String(att._id) })),
      });
    } catch (err) {
      console.error('[GET /admin/participants] error:', err);
      return res.status(500).json({ error: 'Failed to load participants' });
    }
  }
);

async function paymentsHandler(_req: Request, res: Response) {
  try {
    const payments = await listPaidPayments(200);
    return res.json({ payments, orders: payments });
  } catch (err) {
    console.error('[GET /admin/payments] error:', err);
    return res.status(500).json({ error: 'Failed to load payments' });
  }
}

router.get('/admin/payments', authenticateStaff, requireRole('admin'), paymentsHandler);
router.get('/admin/orders', authenticateStaff, requireRole('admin'), paymentsHandler);

router.post('/admin/payments/recover', authenticateStaff, requireRole('admin'), async (req: Request, res: Response) => {
  try {
    const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    if (!reference) return res.status(400).json({ error: 'reference is required' });

    const appBase = (process.env.INTERNAL_API_BASE || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/[/]+$/, '');
    const r = await fetch(`${appBase}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json(data);

    if (data.status === 'paid') {
      const variants = [...new Set([reference, reference.toUpperCase()])];
      const order: any = await Order.findOne({ reference: { $in: variants } }).lean();
      if (order) {
        const [tickets, stateInfo] = await Promise.all([ticketsForOrder(order), recoveryState(order)]);
        return res.json({ ...data, tickets, ...stateInfo });
      }
    }

    return res.json(data);
  } catch (err: any) {
    console.error('[POST /admin/payments/recover] error:', err);
    return res.status(502).json({ error: err?.message || 'Could not recover payment' });
  }
});

router.post('/admin/payments/recover-details', authenticateStaff, requireRole('admin'), async (req: Request, res: Response) => {
  try {
    const reference = cleanString(req.body?.reference, 100);
    if (!reference) return res.status(400).json({ error: 'reference is required' });

    const variants = [...new Set([reference, reference.toUpperCase()])];
    const order: any = await Order.findOne({ reference: { $in: variants }, status: 'paid' }).lean();
    if (!order) return res.status(404).json({ error: 'Paid order not found' });

    const details = req.body?.details || {};
    const isGroup = details.registrationType === 'group';
    const name = cleanString(details.name, 255) || order.payerName || '';
    if (!name || name === 'Anonymous (recovered)') {
      return res.status(400).json({ error: 'Full name is required' });
    }

    const phoneInput = cleanString(details.phone, 32) || (order.payerPhoneE164 === '+0000000000' ? '' : order.payerPhoneE164 || '');
    const phone = toE164(phoneInput);
    if (!phone) {
      return res.status(400).json({ error: 'Phone number is invalid. Use a format like +234 801 234 5678 or 08012345678.' });
    }

    const email = cleanString(details.email, 255).toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Email address is invalid' });
    }

    const country = cleanString(details.country, 64) || order.country || 'Nigeria';
    const state = cleanString(details.state, 128) || null;
    const attendanceMode = oneOf(ATTENDANCE_MODES, details.attendanceMode, 'not_sure');
    const gender = GENDERS.includes(details.gender) ? details.gender : null;
    const firstTime = !!details.firstTime;
    const isMinor = !isGroup && !!details.isMinor;

    let guardianName: string | null = null;
    let guardianPhoneE164: string | null = null;
    if (isMinor) {
      guardianName = cleanString(details.guardianName, 255) || null;
      guardianPhoneE164 = toE164(details.guardianPhone);
      if (!guardianName || !guardianPhoneE164) {
        return res.status(400).json({ error: 'Guardian name and valid guardian phone are required for a minor' });
      }
    }

    let groupName: string | null = null;
    let totalSeats = 1;
    if (isGroup) {
      groupName = cleanString(details.groupName, 255) || null;
      totalSeats = Number(details.totalSeats);
      if (!groupName) return res.status(400).json({ error: 'Group/chapter/zone name is required' });
      if (!Number.isInteger(totalSeats) || totalSeats < 2 || totalSeats > 500) {
        return res.status(400).json({ error: 'Group seats must be a whole number between 2 and 500' });
      }
    }

    const ticketTypeId = await resolveTicketTypeId(order.ticketTypeId);
    if (!ticketTypeId) return res.status(500).json({ error: 'No ticket type configured' });

    const chapterZone = isGroup ? groupName : cleanString(details.chapterZone, 255) || null;
    const seats = isGroup ? totalSeats : 1;
    const attendanceCounts = {
      physically: attendanceMode === 'physically' ? seats : 0,
      online: attendanceMode === 'online' ? seats : 0,
      not_sure: attendanceMode === 'not_sure' ? seats : 0,
    };

    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          payerName: name,
          payerPhoneE164: phone,
          payerEmail: email,
          country,
          state,
          isGroup,
          groupName,
          attendanceMode,
          attendanceCounts,
          gender: isGroup ? null : gender,
          firstTime: isGroup ? false : firstTime,
          isMinor,
          seats,
          ticketTypeId,
        },
      }
    );

    let group: any = null;
    if (isGroup) {
      const leaderName = cleanString(details.leaderName, 255) || name;
      const leaderPhoneE164 = toE164(details.leaderPhone) || phone;
      const leaderEmail = cleanString(details.leaderEmail, 255).toLowerCase() || email;
      group = await Group.findOne({ orderId: order._id });
      if (group) {
        group.chapterZoneName = groupName;
        group.leaderName = leaderName;
        group.leaderPhoneE164 = leaderPhoneE164;
        group.leaderEmail = leaderEmail;
        group.country = country;
        group.state = state;
        group.totalSeats = totalSeats;
        group.claimedSeats = Math.max(Number(group.claimedSeats) || 0, 1);
        await group.save();
      } else {
        group = await Group.create({
          orderId: order._id,
          chapterZoneName: groupName,
          leaderName,
          leaderPhoneE164,
          leaderEmail,
          country,
          state,
          totalSeats,
          attendanceCounts,
          genderCounts: { male: 0, female: 0 },
          firstTimeCounts: { yes: 0, no: 0 },
          inviteeCount: 0,
          hasChildren: false,
          childCount: 0,
          claimedSeats: totalSeats,
          managementToken: generateToken(32),
        });
      }
    }

    const existing: any = await Participant.findOne({ orderId: order._id, deletedAt: null });
    let participantId: mongoose.Types.ObjectId;
    const participantFields = {
      groupId: group ? group._id : null,
      ticketTypeId,
      name,
      phoneE164: phone,
      email,
      country,
      state,
      chapterZone,
      attendanceMode,
      gender: isGroup ? null : gender,
      firstTime: isGroup ? false : firstTime,
      isChild: isMinor,
      isMinor,
      guardianName,
      guardianPhoneE164,
    };

    if (existing) {
      participantId = existing._id;
      await Participant.updateOne(
        { _id: existing._id },
        {
          $set: {
            ...participantFields,
            status: existing.status === 'checked_in' ? 'checked_in' : 'confirmed',
          },
        }
      );
    } else {
      participantId = new mongoose.Types.ObjectId();
      const rawQr = qrTokenFor(participantId);
      await Participant.create({
        _id: participantId,
        orderId: order._id,
        refCode: generateRefCode(),
        ...participantFields,
        status: 'confirmed',
        qrTokenHash: hashQrToken(rawQr),
      });
    }

    if (group) {
      const seatCount = await GroupSeat.countDocuments({ groupId: group._id });
      if (seatCount < totalSeats) {
        const seatsToCreate = [];
        for (let index = seatCount; index < totalSeats; index++) {
          seatsToCreate.push({
            groupId: group._id,
            inviteCode: generateToken(12),
            participantId: null,
            isClaimed: false,
            claimedAt: null,
          });
        }
        if (seatsToCreate.length) await GroupSeat.insertMany(seatsToCreate, { ordered: true });
      }

      const claimed = await GroupSeat.findOne({ groupId: group._id, isClaimed: true }).select('_id').lean();
      if (!claimed) {
        const firstSeat: any = await GroupSeat.findOne({ groupId: group._id }).sort({ createdAt: 1 }).lean();
        if (firstSeat) {
          await GroupSeat.updateOne(
            { _id: firstSeat._id },
            { $set: { participantId, isClaimed: true, claimedAt: new Date() } }
          );
        }
      }
    }

    const updatedOrder: any = await Order.findById(order._id).lean();
    const [tickets, stateInfo] = await Promise.all([ticketsForOrder(updatedOrder), recoveryState(updatedOrder)]);
    return res.json({ status: 'paid', reference, tickets, ...stateInfo });
  } catch (err: any) {
    console.error('[POST /admin/payments/recover-details] error:', err);
    return res.status(500).json({ error: err?.message || 'Could not save recovery details' });
  }
});

router.get(
  '/admin/tickets/:reference',
  authenticateStaff,
  requireRole('staff'),
  async (req: Request, res: Response) => {
    try {
      const rawReference = typeof req.params.reference === 'string' ? req.params.reference.trim() : '';
      if (!rawReference) return res.status(400).json({ error: 'reference is required' });

      const reference = rawReference.toUpperCase();
      const variants = [...new Set([rawReference, reference])];
      let order: any = await Order.findOne({ reference: { $in: variants }, status: 'paid' }).lean();

      if (!order) {
        const ticket = await Participant.findOne({ refCode: reference, deletedAt: null })
          .select('orderId')
          .lean();
        if (ticket?.orderId) {
          order = await Order.findOne({ _id: ticket.orderId, status: 'paid' }).lean();
        }
      }

      if (!order) {
        const payment: any = await Payment.findOne({
          $or: [
            { providerRef: { $in: variants } },
            { providerChargeId: { $in: variants } },
          ],
          status: 'completed',
        })
          .select('orderId')
          .lean();
        if (payment?.orderId) {
          order = await Order.findOne({ _id: payment.orderId, status: 'paid' }).lean();
        }
      }

      // The local record can be missing (missed webhook, legacy/restored data,
      // or a provider reference whose format differs from the order reference).
      // Verify with the payment provider and recover the order before giving up.
      if (!order) {
        try {
          order = await lookupOrRecoverProviderOrder(rawReference);
        } catch (err) {
          console.warn('[GET /admin/tickets/:reference] provider recovery failed', {
            reference: rawReference,
            err: (err as Error)?.message,
          });
        }
      }

      if (!order) return res.status(404).json({ error: 'Paid order not found' });

      const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
      const group: any = order.isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;

      return res.json({
        order: {
          id: String(order._id),
          reference: order.reference,
          status: order.status,
          isGroup: order.isGroup,
          totalMinor: order.totalMinor,
          currency: order.currency,
        },
        participants: participants.map((att) => ({
          id: String(att._id),
          refCode: att.refCode,
          name: att.name,
          chapterZone: att.chapterZone,
          status: att.status,
          qrToken: qrTokenFor(att._id),
        })),
        group: group
          ? {
              id: String(group._id),
              managementToken: group.managementToken,
              totalSeats: group.totalSeats,
              claimedSeats: group.claimedSeats,
              qrToken: `HGCGROUP.${String(order._id)}.${accessTokenFor(order._id)}`,
            }
          : null,
      });
    } catch (err) {
      console.error('[GET /admin/tickets/:reference] error:', err);
      return res.status(500).json({ error: 'Failed to load ticket data' });
    }
  }
);

router.post(
  '/admin/scan',
  authenticateStaff,
  requireRole('staff'),
  async (req: Request, res: Response) => {
    try {
      const response = await recordGateScan({
        qrToken: req.body?.qrToken,
        standId: req.body?.standId,
        staffId: (req as any).staff?._id,
        scanType: req.body?.scanType || 'arrival',
        clientTimestamp: req.body?.clientTimestamp,
        idempotencyKey: req.body?.idempotencyKey,
      });
      if (response.result === 'forged') return res.status(404).json(response);
      if (response.result === 'already_checked_in') return res.status(409).json(response);
      return res.json(response);
    } catch (err: any) {
      console.error('[POST /admin/scan] error:', err);
      return res.status(400).json({ error: err?.message || 'Scan processing failed' });
    }
  }
);

export default router;
