import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import { Order } from '../schema/orders.ts';
import { Participant, Group } from '../schema/participants.ts';
import { toE164 } from '../lib/phone.ts';

dotenv.config({ path: '../.env' });
dotenv.config();

const REFERENCE = 'HGC-MFXWM2YM3HMH';

const BUYER = {
  name: 'Evangelist Godwin',
  phone: null as string | null,
  email: null as string | null,
  country: 'Nigeria',
  state: 'Lagos State',
  chapterZone: 'Lagos State',
};

const ATTENDEES = [
  {
    name: 'Evangelist Godwin',
    phone: null as string | null,
    email: null as string | null,
    gender: 'male' as const,
    attendanceMode: 'physically' as const,
    firstTime: false,
    isMinor: false,
    state: 'Lagos State',
    country: 'Nigeria',
    chapterZone: 'Lagos State',
  },
  {
    name: null as string | null,
    phone: null as string | null,
    email: null as string | null,
    gender: 'female' as const,
    attendanceMode: 'physically' as const,
    firstTime: false,
    isMinor: false,
    state: 'Lagos State',
    country: 'Nigeria',
    chapterZone: 'Lagos State',
  },
];

function phone(v: string | null) {
  if (!v) return null;
  return toE164(v) || null;
}
function email(v: string | null) {
  if (!v) return null;
  const e = v.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('MONGODB_URI not set');
  await mongoose.connect(uri);

  const order: any = await Order.findOne({ reference: REFERENCE });
  if (!order) throw new Error(`No Order for ${REFERENCE}`);
  console.log(`BEFORE: isGroup=${order.isGroup} seats=${order.seats} gender=${order.gender} genderCounts=${JSON.stringify(order.genderCounts)} attendanceCounts=${JSON.stringify(order.attendanceCounts)}`);

  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).sort({ createdAt: 1 });
  console.log(`Found ${participants.length} Participants`);
  if (participants.length !== 2) {
    console.warn(`⚠️ Expected 2 Participants, found ${participants.length}. Aborting.`);
    await mongoose.disconnect();
    return;
  }

  // 1. ORDER - force isGroup=true so dashboard uses genderCounts
  // Using updateOne so it cannot be skipped by schema / save hooks
  await Order.updateOne(
    { _id: order._id },
    {
      $set: {
        payerName: BUYER.name,
        country: BUYER.country,
        state: BUYER.state,
        isGroup: true,
        seats: 2,
        inviteeCount: 2,
        gender: null,
        attendanceMode: null,
        firstTime: false,
        isMinor: false,
        attendanceCounts: { physically: 2, online: 0, not_sure: 0 },
        genderCounts: { male: 1, female: 1 },
        firstTimeCounts: { yes: 0, no: 2 },
        hasChildren: false,
        childCount: 0,
      },
    }
  );
  if (BUYER.phone) await Order.updateOne({ _id: order._id }, { $set: { payerPhoneE164: phone(BUYER.phone) } });
  if (BUYER.email) await Order.updateOne({ _id: order._id }, { $set: { payerEmail: email(BUYER.email) } });

  // 2. GROUP
  const group: any = await Group.findOne({ orderId: order._id });
  if (group) {
    await Group.updateOne(
      { _id: group._id },
      {
        $set: {
          leaderName: BUYER.name,
          chapterZoneName: BUYER.chapterZone,
          country: BUYER.country,
          state: BUYER.state,
          totalSeats: 2,
          claimedSeats: 2,
          attendanceCounts: { physically: 2, online: 0, not_sure: 0 },
          genderCounts: { male: 1, female: 1 },
          firstTimeCounts: { yes: 0, no: 2 },
          inviteeCount: 2,
          hasChildren: false,
          childCount: 0,
        },
      }
    );
    console.log(`Group updated: leader=${BUYER.name}`);
  } else {
    console.warn('No Group doc found - Order + Participants fixed, Group skipped');
  }

  // 3. PARTICIPANTS - keep refCode + QR unchanged
  for (let i = 0; i < 2; i++) {
    const p = participants[i];
    const a = ATTENDEES[i];
    const update: any = {
      country: a.country,
      state: a.state,
      chapterZone: a.chapterZone,
      attendanceMode: a.attendanceMode,
      gender: a.gender,
      firstTime: !!a.firstTime,
      isMinor: !!a.isMinor,
      isChild: !!a.isMinor,
      status: 'confirmed',
    };
    if (a.name) update.name = a.name;
    if (a.phone) update.phoneE164 = phone(a.phone);
    if (a.email) update.email = email(a.email);
    if (group) update.groupId = group._id;
    await Participant.updateOne({ _id: p._id }, { $set: update });
    console.log(`  Participant ${i + 1}: ${p.refCode} -> ${a.name || p.name} gender=${a.gender}`);
  }

  const after: any = await Order.findOne({ reference: REFERENCE }).lean();
  console.log(`AFTER: isGroup=${after.isGroup} genderCounts=${JSON.stringify(after.genderCounts)} attendanceCounts=${JSON.stringify(after.attendanceCounts)}`);
  console.log(`✅ Done ${REFERENCE} - Dashboard should now show Male +1 / Female +1 (total gender = total participants)`);
  await mongoose.disconnect();
}

main().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });