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
  phone: null as string | null, // keep existing phone
  email: null as string | null, // keep existing email
  country: 'Nigeria',
  state: 'Lagos State',
  chapterZone: 'Lagos State',
};

// Order matters: [0] = oldest Participant, [1] = 2nd Participant
const ATTENDEES = [
  {
    name: 'Evangelist Godwin', // Leader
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
    name: null as string | null, // Female - keep existing name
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
  console.log(`Order ${order._id} isGroup=${order.isGroup} seats=${order.seats}`);

  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).sort({ createdAt: 1 });
  console.log(`Found ${participants.length} Participants`);

  if (participants.length !== 2) {
    console.warn(`⚠️ Expected 2 Participants, found ${participants.length}. Aborting - check Admin.`);
    await mongoose.disconnect();
    return;
  }

  // 1. ORDER - this is what Admin KPIs read
  order.payerName = BUYER.name;
  if (BUYER.phone) order.payerPhoneE164 = phone(BUYER.phone) || order.payerPhoneE164;
  if (BUYER.email) order.payerEmail = email(BUYER.email);
  order.country = BUYER.country;
  order.state = BUYER.state;
  order.isGroup = true;
  order.seats = 2;
  order.inviteeCount = 2;
  order.attendanceCounts = { physically: 2, online: 0, not_sure: 0 };
  order.genderCounts = { male: 1, female: 1 };
  order.firstTimeCounts = { yes: 0, no: 2 };
  order.hasChildren = false;
  order.childCount = 0;
  await order.save();
  console.log(`Order updated: payer=${order.payerName} gender=${JSON.stringify(order.genderCounts)} attendance=${JSON.stringify(order.attendanceCounts)}`);

  // 2. GROUP
  const group: any = await Group.findOne({ orderId: order._id });
  if (group) {
    group.leaderName = BUYER.name;
    if (BUYER.phone) group.leaderPhoneE164 = phone(BUYER.phone) || group.leaderPhoneE164;
    if (BUYER.email) group.leaderEmail = email(BUYER.email);
    group.chapterZoneName = BUYER.chapterZone;
    group.country = BUYER.country;
    group.state = BUYER.state;
    group.totalSeats = 2;
    group.claimedSeats = 2;
    group.attendanceCounts = { physically: 2, online: 0, not_sure: 0 };
    group.genderCounts = { male: 1, female: 1 };
    group.firstTimeCounts = { yes: 0, no: 2 };
    group.inviteeCount = 2;
    group.hasChildren = false;
    group.childCount = 0;
    await group.save();
    console.log(`Group updated: leader=${group.leaderName} totalSeats=${group.totalSeats}`);
  } else {
    console.warn('No Group doc found - Order + Participants fixed, Group skipped');
  }

  // 3. PARTICIPANTS - keep refCode + QR unchanged
  for (let i = 0; i < 2; i++) {
    const p = participants[i];
    const a = ATTENDEES[i];
    if (a.name) p.name = a.name;
    if (a.phone) p.phoneE164 = phone(a.phone) || p.phoneE164;
    if (a.email) p.email = email(a.email);
    p.country = a.country;
    p.state = a.state;
    p.chapterZone = a.chapterZone;
    p.attendanceMode = a.attendanceMode;
    p.gender = a.gender;
    p.firstTime = !!a.firstTime;
    p.isMinor = !!a.isMinor;
    p.isChild = !!a.isMinor;
    p.status = 'confirmed';
    if (group) p.groupId = group._id;
    await p.save();
    console.log(`  Participant ${i + 1}: ${p.refCode} -> ${p.name} gender=${p.gender} state=${p.state} mode=${p.attendanceMode}`);
  }

  console.log(`✅ Done ${REFERENCE} - KPIs should now show Male 1 / Female 1 / Lagos 2 / Physically 2`);
  await mongoose.disconnect();
}

main().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });