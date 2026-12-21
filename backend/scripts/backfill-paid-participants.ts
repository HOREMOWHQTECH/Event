import crypto from 'node:crypto';
import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import { Order, Payment, PendingCheckout } from '../schema/orders.ts';
import { Participant, TicketType } from '../schema/participants.ts';
import { CURRENCIES } from '../constants/enums.ts';
import { toE164 } from '../lib/phone.ts';
import { minorUnitsFor } from '../constants/currency-rates.ts';

dotenv.config({ path: '../.env' });
dotenv.config();

type Provider = 'paystack' | 'flutterwave' | 'auto';

type ManualEntry = {
  reference: string;
  provider: Provider;
  name: string;
  email?: string;
  phone?: string;
  country?: string;
  state?: string | null;
  chapterZone?: string | null;
  attendanceMode?: 'physically' | 'online' | 'not_sure';
  gender?: 'male' | 'female' | null;
  firstTime?: boolean;
  isMinor?: boolean;
  currency?: string;
  amountMinor?: number;
  ticketTypeId?: string;
};

// Fill the entries, then run: pnpm run backfill:paid
const MANUAL_ENTRIES: ManualEntry[] = [
  {
    reference: 'HGC-TJJP8CEE6CYF',
    provider: 'auto',
    name: 'Mummy Felix',
    email: '',
    phone: '09011195990',
    country: 'Nigeria',
    state: 'Abuja',
    chapterZone: 'Nyanya Zone',
    attendanceMode: 'physically',
    gender: 'female',
    firstTime: false,
    isMinor: false,
  },
  {
    reference: 'HGC-4V3PKTJ9VAKY',
    provider: 'auto',
    name: 'Elijah Edumumoh',
    email: '',
    phone: '08142550949',
    country: 'Nigeria',
    state: 'Akwa Ibom',
    chapterZone: null,
    attendanceMode: 'physically',
    gender: 'male',
    firstTime: false,
    isMinor: false,
  },
  {
    reference: 'HGC-DDEUHRPA43T6',
    provider: 'flutterwave',
    name: 'Kennedy Okey Elele',
    email: '',
    phone: '',
    country: 'Scotland',
    state: null,
    chapterZone: null,
    attendanceMode: 'physically',
    gender: 'male',
    firstTime: false,
    isMinor: false,
    currency: 'GBP',
  },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function env(name: string): string { return String(process.env[name] || '').trim(); }
function qrSecret(): string {
  const secret = env('QR_TOKEN_SECRET') || env('CHECKOUT_TOKEN_SECRET');
  if (!secret || secret.length < 16) throw new Error('QR_TOKEN_SECRET or CHECKOUT_TOKEN_SECRET must be set (min 16 chars)');
  return secret;
}
function checkoutSecret(): string {
  const secret = env('CHECKOUT_TOKEN_SECRET') || env('QR_TOKEN_SECRET');
  if (!secret || secret.length < 16) throw new Error('CHECKOUT_TOKEN_SECRET or QR_TOKEN_SECRET must be set (min 16 chars)');
  return secret;
}
function normalizeEmail(value: unknown): string | null {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return EMAIL_RE.test(email) ? email : null;
}
function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return toE164(value.trim()) || (value.trim().startsWith('+') ? value.trim() : null);
}
function generateRefCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  return `HGC-${out}`;
}
function hashQrToken(rawToken: string): string { return crypto.createHash('sha256').update(rawToken).digest('hex'); }
function qrTokenFor(participantId: unknown): string {
  return crypto.createHmac('sha256', qrSecret()).update(`participant:${String(participantId)}`).digest('base64url').slice(0, 32);
}
function accessTokenFor(value: unknown): string {
  return crypto.createHmac('sha256', qrSecret()).update(`order-access:${String(value)}`).digest('base64url').slice(0, 32);
}
function referenceFor(idempotencyKey: string): string {
  const digest = crypto.createHmac('sha256', checkoutSecret()).update(`checkout-reference:${idempotencyKey}`).digest();
  let out = '';
  for (let i = 0; i < 12; i++) out += REF_ALPHABET[digest[i] % REF_ALPHABET.length];
  return `HGC-${out}`;
}

async function fetchPaystack(reference: string): Promise<any | null> {
  const key = env('PAYSTACK_SECRET_KEY');
  if (!key) return null;
  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const body: any = await res.json().catch(() => ({}));
  if (res.status === 404) return null;
  if (!res.ok || !body?.status || !body?.data) throw new Error(`Paystack verify failed: ${body?.message || res.status}`);
  return body.data;
}

async function fetchFlutterwave(reference: string): Promise<any | null> {
  const key = env('FLW_SECRET_KEY');
  if (!key) return null;
  const ref = reference.trim();
  const isNumericId = /^\d+$/.test(ref);
  const url = isNumericId
    ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(ref)}/verify`
    : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(ref)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
  const body: any = await res.json().catch(() => ({}));
  if (res.status === 404) return null;
  if (!res.ok || body?.status !== 'success' || !body?.data) throw new Error(`Flutterwave verify failed: ${body?.message || res.status}`);
  return body.data;
}

async function lookupProvider(entry: ManualEntry) {
  const ref = entry.reference.trim();
  const provider = entry.provider;
  if (provider === 'paystack' || provider === 'auto') {
    try {
      const tx = await fetchPaystack(ref);
      if (tx?.status === 'success') return { provider: 'paystack' as const, tx };
      if (provider === 'paystack') return { provider: 'paystack' as const, tx };
    } catch (err) {
      console.warn(`[${ref}] Paystack lookup failed:`, (err as Error)?.message || err);
      if (provider === 'paystack') throw err;
    }
  }
  if (provider === 'flutterwave' || provider === 'auto') {
    try {
      const tx = await fetchFlutterwave(ref);
      if (tx?.status === 'successful') return { provider: 'flutterwave' as const, tx };
      if (provider === 'flutterwave') return { provider: 'flutterwave' as const, tx };
    } catch (err) {
      console.warn(`[${ref}] Flutterwave lookup failed:`, (err as Error)?.message || err);
      if (provider === 'flutterwave') throw err;
    }
  }
  return null;
}

function detailsFromProvider(provider: 'paystack' | 'flutterwave', tx: any) {
  if (provider === 'paystack') {
    const currency = String(tx?.currency || '').toUpperCase();
    const amountMinor = Number(tx?.amount);
    const email = normalizeEmail(tx?.customer?.email);
    const name =
      (typeof tx?.metadata?.custom_fields?.find?.((f: any) => f?.variable_name === 'name')?.value === 'string'
        ? tx.metadata.custom_fields.find((f: any) => f?.variable_name === 'name').value
        : null) ||
      [tx?.customer?.first_name, tx?.customer?.last_name].filter(Boolean).join(' ').trim() ||
      (typeof tx?.customer?.email === 'string' ? tx.customer.email.split('@')[0] : '') || '';
    const phone = normalizePhone(tx?.customer?.phone || tx?.metadata?.phone || '');
    const paidAt = new Date(Date.parse(String(tx?.paid_at || tx?.created_at || '')) || Date.now());
    return {
      providerRef: String(tx?.reference || ''),
      providerChargeId: String(tx?.id || tx?.reference || ''),
      currency: (CURRENCIES as readonly string[]).includes(currency) ? currency : '',
      amountMinor: Number.isInteger(amountMinor) && amountMinor > 0 ? amountMinor : undefined,
      email, phone, name: String(name).trim(), paidAt, raw: tx,
    };
  }
  const currency = String(tx?.currency || tx?.currency_code || '').toUpperCase();
  const amountMajor = Number(tx?.amount);
  const units = minorUnitsFor(currency);
  const amountMinor = Number.isFinite(amountMajor) ? Math.round(amountMajor * (units || 100)) : NaN;
  const email = normalizeEmail(tx?.customer?.email);
  const name = String(tx?.customer?.name || tx?.customer?.fullName || tx?.customer?.email?.split?.('@')?.[0] || tx?.meta?.name || '').trim();
  const phone = normalizePhone(tx?.customer?.phone_number || tx?.customer?.phonenumber || tx?.customer?.phone || '');
  const paidAt = new Date(Date.parse(String(tx?.created_at || tx?.paid_at || tx?.date || '')) || Date.now());
  const providerRef = String(tx?.tx_ref || tx?.reference || '').trim();
  return {
    providerRef,
    providerChargeId: String(tx?.id || tx?.flw_ref || providerRef || ''),
    currency: (CURRENCIES as readonly string[]).includes(currency) ? currency : '',
    amountMinor: Number.isInteger(amountMinor) && amountMinor > 0 ? amountMinor : undefined,
    email, phone, name, paidAt, raw: tx,
  };
}

async function resolveTicketTypeId(entry: ManualEntry): Promise<mongoose.Types.ObjectId | null> {
  if (entry.ticketTypeId && mongoose.isValidObjectId(entry.ticketTypeId)) return new mongoose.Types.ObjectId(entry.ticketTypeId);
  const active: any = await TicketType.findOne({ isActive: true }).sort({ createdAt: 1 }).select('_id').lean();
  if (active?._id) return active._id;
  const anyType: any = await TicketType.findOne({}).sort({ createdAt: 1 }).select('_id').lean();
  return anyType?._id || null;
}

async function ensureParticipantForOrder(order: any, details: any) {
  const existing = await Participant.findOne({ orderId: order._id, deletedAt: null }).lean();
  if (existing) return existing;
  const participantId = new mongoose.Types.ObjectId();
  const rawQr = qrTokenFor(participantId);
  const participant = await Participant.create({
    _id: participantId,
    orderId: order._id,
    groupId: null,
    ticketTypeId: details.ticketTypeId,
    refCode: generateRefCode(),
    name: details.name,
    phoneE164: details.phone || '+0000000000',
    email: details.email,
    country: details.country,
    state: details.state,
    chapterZone: details.chapterZone,
    attendanceMode: details.attendanceMode,
    gender: details.gender,
    firstTime: details.firstTime,
    isChild: details.isMinor,
    isMinor: details.isMinor,
    guardianName: null,
    guardianPhoneE164: null,
    status: 'confirmed',
    qrTokenHash: hashQrToken(rawQr),
  });
  return participant.toObject();
}

async function upsertEntry(entry: ManualEntry) {
  const reference = String(entry.reference || '').trim();
  if (!reference || reference.startsWith('PUT_PROVIDER_REFERENCE_')) { console.log('SKIP placeholder entry'); return; }

  const existingOrder: any = await Order.findOne({ reference }).lean();
  if (existingOrder) {
    const participant = await ensureParticipantForOrder(existingOrder, {
      name: String(entry.name || existingOrder.payerName || 'Participant').trim() || 'Participant',
      phone: normalizePhone(entry.phone) || existingOrder.payerPhoneE164 || null,
      email: normalizeEmail(entry.email) || existingOrder.payerEmail || null,
      country: entry.country || existingOrder.country || 'Unknown',
      state: entry.state ?? existingOrder.state ?? null,
      chapterZone: entry.chapterZone ?? null,
      attendanceMode: entry.attendanceMode || existingOrder.attendanceMode || 'not_sure',
      gender: (entry.gender as any) ?? existingOrder.gender ?? null,
      firstTime: entry.firstTime ?? !!existingOrder.firstTime,
      isMinor: entry.isMinor ?? !!existingOrder.isMinor,
      ticketTypeId: existingOrder.ticketTypeId || await resolveTicketTypeId(entry),
    });
    console.log(`EXISTS order for ${reference}`);
    console.log(`  orderId=${existingOrder._id} participantId=${(participant as any)?._id} refCode=${(participant as any)?.refCode || ''} phone=${(participant as any)?.phoneE164 || existingOrder.payerPhoneE164 || ''}`);
    return;
  }

  const existingPayment: any = await Payment.findOne({ $or: [{ providerRef: reference }, { providerChargeId: reference }] }).lean();
  if (existingPayment?.orderId) {
    const order: any = await Order.findById(existingPayment.orderId).lean();
    if (order) { console.log(`EXISTS payment-linked order for ${reference} -> ${order.reference}`); return; }
  }

  const lookedUp = await lookupProvider(entry);
  const provider = lookedUp?.provider || (entry.provider === 'auto' ? null : entry.provider);
  const providerDetails = lookedUp?.tx && lookedUp?.provider ? detailsFromProvider(lookedUp.provider, lookedUp.tx) : null;
  if (!provider) throw new Error(`Could not determine provider for ${reference}. Set provider or configure provider keys.`);
  if (!providerDetails) console.warn(`[${reference}] Provider lookup did not return a successful tx; using manual values where possible.`);
  if (providerDetails) {
    console.log(`[${reference}] provider=${lookedUp?.provider} currency=${providerDetails.currency || '(none)'} amountMinor=${providerDetails.amountMinor ?? '(none)'} email=${providerDetails.email || '(none)'} phone=${providerDetails.phone || '(none)'}`);
  }

  const currency = String(providerDetails?.currency || entry.currency || '').toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency)) throw new Error(`[${reference}] Missing/invalid currency. Set entry.currency or ensure provider lookup succeeds.`);
  const amountMinor = providerDetails?.amountMinor ?? entry.amountMinor;
  if (!Number.isInteger(amountMinor) || (amountMinor as number) <= 0) throw new Error(`[${reference}] Missing/invalid amountMinor. Set entry.amountMinor or ensure provider lookup succeeds.`);

  const email = providerDetails?.email || normalizeEmail(entry.email);
  const phone = providerDetails?.phone || normalizePhone(entry.phone);
  const name = String(entry.name || providerDetails?.name || 'Participant').trim() || 'Participant';
  const ticketTypeId = await resolveTicketTypeId(entry);
  const paidAt = providerDetails?.paidAt || new Date();
  const providerRef = providerDetails?.providerRef || reference;
  const providerChargeId = providerDetails?.providerChargeId || reference;
  const idempotencyKey = `backfill_${reference}`;

  const order: any = await Order.create({
    reference, status: 'paid', disputed: false, currency, totalMinor: amountMinor, feeMinor: 0,
    payerName: name, payerPhoneE164: phone || '+0000000000', payerEmail: email,
    country: entry.country || 'Unknown', state: entry.state ?? null,
    isGroup: false, groupName: null,
    attendanceCounts: { physically: 0, online: 0, not_sure: 1 }, attendanceMode: entry.attendanceMode || 'not_sure',
    gender: entry.gender ?? null, firstTime: !!entry.firstTime, isMinor: !!entry.isMinor,
    genderCounts: { male: 0, female: 0 }, firstTimeCounts: { yes: 0, no: 0 },
    inviteeCount: 0, hasChildren: false, childCount: 0, seats: 1, ticketTypeId,
    paidAt, idempotencyKey, expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
  } as any);

  await Payment.create({
    orderId: order._id, provider, providerRef, providerChargeId, status: 'completed', currency,
    amountMinor, providerFeeMinor: null, rawPayloadHash: null,
    rawPayload: providerDetails?.raw || { source: 'manual-backfill', reference },
    webhookEventId: `backfill:${reference}`,
  } as any);

  const participant: any = await ensureParticipantForOrder(order, {
    name, phone, email, country: entry.country || 'Unknown', state: entry.state ?? null,
    chapterZone: entry.chapterZone ?? null, attendanceMode: entry.attendanceMode || 'not_sure',
    gender: entry.gender ?? null, firstTime: !!entry.firstTime, isMinor: !!entry.isMinor, ticketTypeId,
  });

  await PendingCheckout.findOneAndUpdate(
    { reference },
    { $set: { reference, idempotencyKey, provider, providerRef, checkoutUrl: null, currency, totalMinor: amountMinor, status: 'paid', payload: { source: 'manual-backfill', reference, provider, providerRef, entry, providerDetails: providerDetails ? { ...providerDetails, raw: undefined } : null }, expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30) }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true }
  ).catch(() => {});

  console.log(`CREATED ${reference}`);
  console.log(`  provider=${provider} providerRef=${providerRef} amount=${currency} ${amountMinor}`);
  console.log(`  orderId=${order._id} participantId=${participant?._id} refCode=${participant?.refCode || ''}`);
  console.log(`  name=${name} email=${email || '(null)'} phone=${phone || '(fallback +0000000000)'}`);
  console.log(`  accessToken=${accessTokenFor(order._id)}`);
}

async function main() {
  const mongoUri = env('MONGODB_URI') || env('MONGO_URI');
  if (!mongoUri) throw new Error('MONGODB_URI or MONGO_URI is not set');
  const entries = MANUAL_ENTRIES.filter((e) => String(e.reference || '').trim() && !String(e.reference).startsWith('PUT_PROVIDER_REFERENCE_'));
  if (entries.length === 0) { console.error('No entries to process. Edit MANUAL_ENTRIES in backend/scripts/backfill-paid-participants.ts'); process.exit(1); }
  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');
  let ok = 0; let failed = 0;
  for (const entry of entries) {
    try { await upsertEntry(entry); ok++; }
    catch (err: any) { failed++; console.error(`FAILED ${entry.reference}: ${err?.message || err}`); console.error(err?.stack || ''); }
  }
  console.log(`Done. success=${ok} failed=${failed}`);
  await mongoose.disconnect();
  if (failed > 0) process.exit(1);
}

main().catch(async (err) => { console.error(err?.stack || err?.message || err); try { await mongoose.disconnect(); } catch {} process.exit(1); });
