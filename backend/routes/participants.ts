import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';

import { Order, Payment, PendingCheckout } from '../schema/orders.ts';
import {
  ATTENDANCE_MODES,
  CURRENCIES,
  GENDERS,
  providerForCurrency,
  type Currency,
  type PaymentProvider,
} from '../constants/enums.ts';
import { TicketType, Participant, Group, GroupSeat } from '../schema/participants.ts';
import { EventSettings } from '../schema/settings.ts';
import { defaultPriceMinor, minorUnitsFor, toMinor } from '../constants/currency-rates.ts';
import { toE164 } from '../lib/phone.ts';
import { markViolation } from '../lib/security.ts';

const router = express.Router();


const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAID_STATUS = 'paid';

function providerAmountForCheckout(data: CheckoutData): number {
  const units = minorUnitsFor(data.currency);
  return units === 1 ? data.totalMinor : data.totalMinor / units;
}

function amountsMatchCurrency(currency: string, providerAmount: number, expectedMinor: number): boolean {
  const units = minorUnitsFor(currency);
  if (units === 1) return Math.round(providerAmount) === Math.round(expectedMinor);
  return Math.abs(providerAmount - expectedMinor / units) <= 0.01;
}

type Gender = 'male' | 'female';
type AttendanceMode = 'physically' | 'online' | 'not_sure';

type AttendanceCounts = { physically: number; online: number; not_sure: number };

interface CheckoutData {
  v: 1;
  reference: string;
  idempotencyKey: string;
  currency: Currency;
  totalMinor: number;
  provider: PaymentProvider;
  providerRef: string;
  checkoutUrl: string;
  createdAt: number;
  expiresAt: number;
  payer: { name: string; phoneE164: string; email: string };
  country: string;
  state: string | null;
  chapterZone: string | null;
  attendanceMode: AttendanceMode;
  attendanceCounts: AttendanceCounts | null;
  gender: Gender | null;
  firstTime: boolean;
  isMinor: boolean;
  guardianName: string | null;
  guardianPhoneE164: string | null;
  isGroup: boolean;
  seats: number;
  ticketTypeId: string | null;
  group: {
    name: string;
    totalSeats: number;
    genderCounts: { male: number; female: number };
    firstTimeCounts: { yes: number; no: number };
    inviteeCount: number;
    hasChildren: boolean;
    childCount: number;
  } | null;
}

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

function checkoutSecret(): string {
  const secret = process.env.CHECKOUT_TOKEN_SECRET || process.env.QR_TOKEN_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('CHECKOUT_TOKEN_SECRET or QR_TOKEN_SECRET must be set (min 16 chars)');
  }
  return secret;
}

function qrSecret(): string {
  const secret = process.env.QR_TOKEN_SECRET || process.env.CHECKOUT_TOKEN_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('QR_TOKEN_SECRET or CHECKOUT_TOKEN_SECRET must be set (min 16 chars)');
  }
  return secret;
}

function hmac(value: string): string {
  return crypto.createHmac('sha256', checkoutSecret()).update(value).digest('base64url');
}

function referenceFor(idempotencyKey: string): string {
  const digest = crypto.createHmac('sha256', checkoutSecret())
    .update(`checkout-reference:${idempotencyKey}`)
    .digest();
  let out = '';
  for (let i = 0; i < 12; i++) out += REF_ALPHABET[digest[i] % REF_ALPHABET.length];
  return `HGC-${out}`;
}

function signCheckout(data: CheckoutData): string {
  const encoded = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${encoded}.${hmac(encoded)}`;
}

function readCheckout(token: unknown): CheckoutData | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature || !safeEqual(signature, hmac(encoded))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (parsed?.v !== 1 || typeof parsed.reference !== 'string') return null;
    return parsed as CheckoutData;
  } catch {
    return null;
  }
}

function qrTokenFor(participantId: unknown): string {
  return crypto
    .createHmac('sha256', qrSecret())
    .update(`participant:${String(participantId)}`)
    .digest('base64url')
    .slice(0, 32);
}

function accessTokenFor(value: unknown): string {
  return crypto
    .createHmac('sha256', qrSecret())
    .update(`order-access:${String(value)}`)
    .digest('base64url')
    .slice(0, 32);
}

function groupTokenFor(orderId: unknown): string {
  return `HGCGROUP.${String(orderId)}.${accessTokenFor(orderId)}`;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function clampSeatCount(value: unknown, seats: number): number {
  const count = Number(value);
  if (!Number.isInteger(count) || count < 0) return 0;
  return Math.min(count, seats);
}

/**
 * Rebuild the group payload for a paid provider transaction that never made it
 * into the database (missed webhook, legacy checkout, restored database, etc.).
 * Seat counts come from metadata when present, otherwise they are derived from
 * the amount paid and the configured ticket price.
 */
async function providerGroupFromTransaction(
  tx: any,
  currency: string,
  amountMinor: number
): Promise<CheckoutData['group'] | null> {
  const meta = tx?.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const groupMeta = meta.group && typeof meta.group === 'object' ? meta.group : {};
  const flagged =
    meta.isGroup === true ||
    meta.registrationType === 'group' ||
    meta.type === 'group' ||
    Object.keys(groupMeta).length > 0;
  if (!flagged) return null;

  let seats = Number(meta.totalSeats ?? meta.seats ?? groupMeta.totalSeats ?? groupMeta.seats);
  if (!Number.isInteger(seats) || seats < 2 || seats > 500) {
    const ticketType = await getStandardTicketType().catch(() => null);
    const unit = ticketType ? ticketPriceMinor(ticketType, currency) : 0;
    const derived = unit > 0 ? amountMinor / unit : NaN;
    seats = Number.isInteger(derived) && derived >= 2 && derived <= 500 ? derived : 2;
  }

  const inviteeCount = clampSeatCount(meta.inviteeCount ?? groupMeta.inviteeCount, seats);
  const hasChildren = meta.hasChildren === true || groupMeta.hasChildren === true;

  return {
    name:
      cleanText(meta.groupName, 255) ||
      cleanText(groupMeta.name, 255) ||
      cleanText(meta.chapterZone, 255) ||
      'Recovered group',
    totalSeats: seats,
    genderCounts: {
      male: clampSeatCount(meta.genderCounts?.male ?? groupMeta.genderCounts?.male, seats),
      female: clampSeatCount(meta.genderCounts?.female ?? groupMeta.genderCounts?.female, seats),
    },
    firstTimeCounts: { yes: inviteeCount, no: Math.max(0, seats - inviteeCount) },
    inviteeCount,
    hasChildren,
    childCount: hasChildren ? clampSeatCount(meta.childCount ?? groupMeta.childCount, seats) : 0,
  };
}


function checkoutDataFromPaystack(
  
  reference: string,
  tx: any,
  group: CheckoutData['group'] | null = null
): CheckoutData | null {
  const currency = String(tx?.currency || '').toUpperCase();
  const amountMinor = Number(tx?.amount);
  const email = normalizeEmail(tx?.customer?.email);
  const name =
    (typeof tx?.metadata?.custom_fields?.find?.((f: any) => f?.variable_name === 'name')?.value === 'string'
      ? tx.metadata.custom_fields.find((f: any) => f?.variable_name === 'name').value
      : null) ||
    [tx?.customer?.first_name, tx?.customer?.last_name].filter(Boolean).join(' ').trim() ||
    (typeof tx?.customer?.email === 'string' ? tx.customer.email.split('@')[0] : '') ||
    'Participant';

  const rawPhone = tx?.customer?.phone || tx?.metadata?.phone || '';
  const phoneE164 = toE164(rawPhone) || (String(rawPhone).trim() || '+0000000000');
  const paidAt = Date.parse(String(tx?.paid_at || tx?.created_at || '')) || Date.now();

  if (!reference || !(CURRENCIES as readonly string[]).includes(currency) || !Number.isInteger(amountMinor) || amountMinor <= 0) {
    return null;
  }
  const safeEmail = EMAIL_RE.test(email) ? email : `${reference.toLowerCase()}@recovered.local`;
  const displayName = String(name).trim() || 'Anonymous (recovered)';
  const needsReview = !EMAIL_RE.test(email) || !String(name).trim();
  const seats = group ? group.totalSeats : 1;

  return {
    v: 1,
    reference,
    idempotencyKey: `recovered_${reference}`,
    currency: currency as Currency,
    totalMinor: amountMinor,
    provider: 'paystack',
    providerRef: String(tx?.reference || reference),
    checkoutUrl: '',
    createdAt: paidAt,
    expiresAt: paidAt + 1000 * 60 * 60 * 24 * 30,
    payer: { name: displayName, phoneE164, email: safeEmail },
    country: typeof tx?.metadata?.country === 'string' ? tx.metadata.country : 'Unknown',
    state: typeof tx?.metadata?.state === 'string' ? tx.metadata.state : null,
    chapterZone: null,
    attendanceMode: 'not_sure',
    attendanceCounts: { physically: 0, online: 0, not_sure: seats },
    gender: null,
    firstTime: false,
    isMinor: false,
    guardianName: null,
    guardianPhoneE164: null,
    isGroup: !!group,
    seats,
    ticketTypeId: null as any,
    group,
    _recovered: true,
    _needsReview: needsReview,
  } as any;
}

function checkoutDataFromFlutterwave(
  reference: string,
  tx: any,
  group: CheckoutData['group'] | null = null
): CheckoutData | null {
  const currency = String(tx?.currency || '').toUpperCase();
  const amountMajor = Number(tx?.amount);
  const units = minorUnitsFor(currency);
  const amountMinor = Number.isFinite(amountMajor) ? Math.round(amountMajor * (units || 100)) : NaN;
  const email = normalizeEmail(tx?.customer?.email);
  const name = String(tx?.customer?.name || tx?.customer?.email?.split?.('@')?.[0] || 'Participant').trim() || 'Participant';
  const rawPhone = tx?.customer?.phone_number || tx?.customer?.phonenumber || '';
  const phoneE164 = toE164(rawPhone) || (String(rawPhone).trim() || '+0000000000');
  const paidAt = Date.parse(String(tx?.created_at || '')) || Date.now();

  if (!reference || !(CURRENCIES as readonly string[]).includes(currency) || !Number.isInteger(amountMinor) || amountMinor <= 0) {
    return null;
  }
  const safeEmail = EMAIL_RE.test(email) ? email : `${reference.toLowerCase()}@recovered.local`;
  const displayName = String(name).trim() || 'Anonymous (recovered)';
  const needsReview = !EMAIL_RE.test(email) || !String(name).trim();
  const seats = group ? group.totalSeats : 1;

  return {
    v: 1,
    reference,
    idempotencyKey: `recovered_${reference}`,
    currency: currency as Currency,
    totalMinor: amountMinor,
    provider: 'flutterwave',
    providerRef: String(tx?.tx_ref || reference),
    checkoutUrl: '',
    createdAt: paidAt,
    expiresAt: paidAt + 1000 * 60 * 60 * 24 * 30,
    payer: { name: displayName, phoneE164, email: safeEmail },
    country: 'Unknown',
    state: null,
    chapterZone: null,
    attendanceMode: 'not_sure',
    attendanceCounts: { physically: 0, online: 0, not_sure: seats },
    gender: null,
    firstTime: false,
    isMinor: false,
    guardianName: null,
    guardianPhoneE164: null,
    isGroup: !!group,
    seats,
    ticketTypeId: null as any,
    group,
    _recovered: true,
    _needsReview: needsReview,
  } as any;
}

async function recoverCheckoutDataFromProvider(reference: string): Promise<{ data: CheckoutData; raw: any } | null> {
  try {
    const tx = await fetchPaystackTransaction(reference);
    if (tx?.status === 'success') {
      const currency = String(tx?.currency || '').toUpperCase();
      const amountMinor = Number(tx?.amount);
      const group = Number.isInteger(amountMinor) && amountMinor > 0
        ? await providerGroupFromTransaction(tx, currency, amountMinor).catch(() => null)
        : null;
      const data = checkoutDataFromPaystack(reference, tx, group);
      if (data) return { data, raw: tx };
    }
  } catch (err) {
    console.warn('[recover] Paystack lookup failed', { reference, err: (err as Error)?.message });
  }

  try {
    const tx = await fetchFlutterwaveTransaction(reference);
    if (tx?.status === 'successful') {
      const currency = String(tx?.currency || '').toUpperCase();
      const units = minorUnitsFor(currency);
      const amountMinor = Number.isFinite(Number(tx?.amount))
        ? Math.round(Number(tx.amount) * (units || 100))
        : NaN;
      const group = Number.isInteger(amountMinor) && amountMinor > 0
        ? await providerGroupFromTransaction(tx, currency, amountMinor).catch(() => null)
        : null;
      const data = checkoutDataFromFlutterwave(reference, tx, group);
      if (data) return { data, raw: tx };
    }
  } catch (err) {
    console.warn('[recover] Flutterwave lookup failed', { reference, err: (err as Error)?.message });
  }

  return null;
}

async function loadCheckoutData(reference: string): Promise<CheckoutData | null> {
  const row: any = await PendingCheckout.findOne({ reference }).lean();
  if (row?.payload) {
    const data = row.payload as CheckoutData;
    if (data?.reference === reference) return data;
  }

  const recovered = await recoverCheckoutDataFromProvider(reference);
  if (!recovered) return null;

  await PendingCheckout.findOneAndUpdate(
    { reference },
    {
      $set: {
        reference,
        idempotencyKey: recovered.data.idempotencyKey,
        provider: recovered.data.provider,
        providerRef: recovered.data.providerRef || reference,
        checkoutUrl: null,
        currency: recovered.data.currency,
        totalMinor: recovered.data.totalMinor,
        status: 'pending',
        payload: recovered.data,
        expiresAt: new Date(recovered.data.expiresAt),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  ).catch(() => {});

  return recovered.data;
}

async function verifyAndFulfill(reference: string, data: CheckoutData, meta?: { providerChargeId?: string | null; rawPayload?: unknown; webhookEventId?: string | null }) {
  const existing: any = await Order.findOne({ reference }).lean();
  if (existing?.status === PAID_STATUS) {
    await syncPaidOrderDetails(existing, data).catch((err) =>
      console.error('[fulfill] sync existing order details failed', {
        reference,
        err: err?.message,
      })
    );
    return { status: 'paid' as const, order: existing };
  }

  const outcome = data.provider === 'paystack'
    ? await verifyPaystack(data)
    : await verifyFlutterwave(data);

  if (outcome !== 'paid') {
    if (outcome === 'failed') {
      await PendingCheckout.updateOne({ reference }, { $set: { status: 'failed' } }).catch(() => {});
    }
    return { status: outcome, order: null };
  }

  try {
    const order = await fulfillPaidOrder(data, meta);
    return { status: 'paid' as const, order };
  } catch (error: any) {
    if (error?.code === 11000) {
      const order = await Order.findOne({ reference }).lean();
      if (order?.status === PAID_STATUS) return { status: 'paid' as const, order };
    }
    throw error;
  }
}

async function recoverPaidCheckout(reference: string): Promise<CheckoutData | null> {
  const recovered = await recoverCheckoutDataFromProvider(reference);
  return recovered?.data || null;
}

/**
 * Resolve a provider reference to a paid order, recovering and fulfilling the
 * order from the provider when the local record is missing (missed webhook,
 * legacy checkout, restored database, etc.). This is what lets admin ticket
 * lookup find group orders whose provider reference format differs from the
 * order reference.
 */
export async function lookupOrRecoverProviderOrder(reference: string): Promise<any | null> {
  const clean = String(reference || '').trim();
  if (!clean) return null;

  const variants = [...new Set([clean, clean.toUpperCase()])];

  const existingOrder = await Order.findOne({ reference: { $in: variants }, status: PAID_STATUS }).lean();
  if (existingOrder) return existingOrder;

  let provider: PaymentProvider | null = null;
  let tx: any = null;
  try {
    const paystackTx = await fetchPaystackTransaction(clean);
    if (paystackTx?.status === 'success') {
      provider = 'paystack';
      tx = paystackTx;
    }
  } catch {
    // not a Paystack reference; try Flutterwave below
  }
  if (!tx) {
    try {
      const flwTx = await fetchFlutterwaveTransaction(clean);
      if (flwTx?.status === 'successful') {
        provider = 'flutterwave';
        tx = flwTx;
      }
    } catch {
      // not found with either provider
    }
  }
  if (!tx || !provider) return null;

  const meta = tx?.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const isEventPayment =
    /^HGC-/i.test(clean) ||
    (typeof meta.orderId === 'string' && meta.orderId.length > 0) ||
    meta.isGroup === true ||
    meta.registrationType === 'group';
  if (!isEventPayment) return null;

  // Legacy orders stored the Mongo id in metadata.orderId rather than using it
  // as the order reference.
  if (typeof meta.orderId === 'string' && mongoose.isValidObjectId(meta.orderId)) {
    const byMetadata = await Order.findOne({ _id: meta.orderId, status: PAID_STATUS }).lean();
    if (byMetadata) return byMetadata;
  }

  const refs = new Set<string>(variants);
  const providerRef = provider === 'paystack' ? tx?.reference : tx?.tx_ref;
  if (providerRef) refs.add(String(providerRef));
  const chargeIds = new Set<string>();
  for (const id of [tx?.id, tx?.flw_ref, provider === 'paystack' ? tx?.reference : null]) {
    if (id !== undefined && id !== null && String(id).trim()) chargeIds.add(String(id));
  }

  const payment: any = await Payment.findOne({
    status: 'completed',
    $or: [
      { providerRef: { $in: [...refs] } },
      { providerChargeId: { $in: [...chargeIds] } },
    ],
  })
    .select('orderId')
    .lean();
  if (payment?.orderId) {
    const paid = await Order.findOne({ _id: payment.orderId, status: PAID_STATUS }).lean();
    if (paid) return paid;
  }

  const currency = String(tx?.currency || '').toUpperCase();
  const canonical = provider === 'paystack'
    ? String(tx?.reference || clean)
    : String(tx?.tx_ref || clean);
  let data: CheckoutData | null = null;
  if (provider === 'paystack') {
    const amountMinor = Number(tx?.amount);
    const group = Number.isInteger(amountMinor) && amountMinor > 0
      ? await providerGroupFromTransaction(tx, currency, amountMinor).catch(() => null)
      : null;
    data = checkoutDataFromPaystack(canonical, tx, group);
  } else {
    const units = minorUnitsFor(currency);
    const amountMinor = Number.isFinite(Number(tx?.amount))
      ? Math.round(Number(tx.amount) * (units || 100))
      : NaN;
    const group = Number.isInteger(amountMinor) && amountMinor > 0
      ? await providerGroupFromTransaction(tx, currency, amountMinor).catch(() => null)
      : null;
    data = checkoutDataFromFlutterwave(canonical, tx, group);
  }
  if (!data) return null;

  const result = await verifyAndFulfill(canonical, data, {
    providerChargeId: tx?.id !== undefined && tx?.id !== null ? String(tx.id) : null,
    webhookEventId: `recovered:${canonical}`,
  });
  return result.status === 'paid' ? result.order : null;
}

function verifyPaystackWebhookSignature(req: Request): boolean {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const sig = req.get('x-paystack-signature');
  if (!secret || !sig) return false;
  const raw = (req as any).rawBody;
  const payload = Buffer.isBuffer(raw) ? raw : Buffer.from(JSON.stringify(req.body || {}));
  const hash = crypto.createHmac('sha512', secret).update(payload).digest('hex');
  return safeEqual(hash, sig);
}


function phonesMatch(a: unknown, b: unknown): boolean {
  const da = String(a || '').replace(/\D/g, '');
  const db = String(b || '').replace(/\D/g, '');
  return da.length >= 10 && db.length >= 10 && da.slice(-10) === db.slice(-10);
}

function phoneFieldMatch(
  field: string,
  exact: string | null,
  last10: string
): { $or: Record<string, unknown>[] } {
  const clauses: Record<string, unknown>[] = [];
  if (exact) clauses.push({ [field]: exact });
  clauses.push({ [field]: { $regex: `${last10}$` } });
  return { $or: clauses };
}

function attendanceModeOrFallback(value: unknown): AttendanceMode {
  return typeof value === 'string' && (ATTENDANCE_MODES as readonly string[]).includes(value)
    ? value as AttendanceMode
    : 'not_sure';
}

function providerConfigured(provider: PaymentProvider): boolean {
  if (provider === 'paystack') return !!process.env.PAYSTACK_SECRET_KEY;
  if (provider === 'flutterwave') return !!process.env.FLW_SECRET_KEY;
  return false;
}

function paystackKeyMode(): 'live' | 'test' | 'unknown' {
  const key = process.env.PAYSTACK_SECRET_KEY || '';
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return 'unknown';
}

function frontendUrl(): string {
  return (process.env.FRONTEND_URL || '').replace(/\/+$/, '');
}

const MAX_TICKETS = (() => {
  const value = Number(process.env.MAX_TICKETS);
  return Number.isInteger(value) && value > 0 ? value : 20000;
})();

// NGN payers may enter a custom contribution amount only from this moment
// (00:00 WAT on day 2 of the event). Before that the standard fee is locked.
const NGN_CUSTOM_AMOUNT_UNLOCK_AT = Date.parse(
  process.env.NGN_CUSTOM_AMOUNT_UNLOCK_AT || '2026-12-09T00:00:00+01:00'
);

// Foreign currencies are locked at a flat 20 units of their own currency
// ($20.00 / €20.00 / £20.00) per participant, regardless of ticket type price.
const FOREIGN_LOCKED_MINOR: Record<string, number> = {
  USD: 2000,
  EUR: 2000,
  GBP: 2000,
};

function envTicketPrices(): { currency: string; amountMinor: number }[] {
  return CURRENCIES.map((currency) => {
    const raw = process.env[`TICKET_PRICE_${currency}`];
    const major = raw ? Number(raw) : NaN;
    const configured = Number.isFinite(major) && major > 0 ? toMinor(currency, major) : 0;
    return {
      currency,
      // Static $20-equivalent prices (NGN 5,000) are the out-of-the-box
      // defaults; an env/admin price always wins.
      amountMinor: configured || defaultPriceMinor(currency),
    };
  });
}

/** Configured price wins; static price fills currencies added later. */
function ticketPriceMinor(ticketType: any, currency: string): number {
  const entry = ticketType?.prices?.find((row: any) => row.currency === currency);
  const configured = Number(entry?.amountMinor);
  if (Number.isInteger(configured) && configured > 0) return configured;
  return defaultPriceMinor(currency);
}

type EventWindow = {
  /** Registration is open until the end of the last conference day. */
  registrationEndsAt: number | null;
  /** Before this instant the standard fee is the minimum; after it, any amount. */
  customAmountCutoffAt: number | null;
};

/**
 * Day 2 closes at 00:00 in the event's own timezone (the start of Day 3).
 * The ISO offset on startsAt is honoured so "+01:00" events close at local
 * midnight, while admin-saved UTC dates use their UTC calendar day.
 */
function dayTwoCloseMs(startsAt: unknown): number | null {
  const raw = String(startsAt ?? '');
  const startMs = Date.parse(raw);
  if (!Number.isFinite(startMs)) return null;

  const offsetMatch = raw.match(/(Z|[+-]\d{2}:\d{2})$/);
  let offsetMinutes = 0;
  if (offsetMatch && offsetMatch[1] !== 'Z') {
    const sign = offsetMatch[1][0] === '-' ? -1 : 1;
    offsetMinutes =
      sign * (Number(offsetMatch[1].slice(1, 3)) * 60 + Number(offsetMatch[1].slice(4, 6)));
  }

  const localStart = new Date(startMs + offsetMinutes * 60_000);
  const cutoffAsUtc = Date.UTC(
    localStart.getUTCFullYear(),
    localStart.getUTCMonth(),
    localStart.getUTCDate() + 2,
    0,
    0,
    0
  );
  return cutoffAsUtc - offsetMinutes * 60_000;
}

async function eventWindow(): Promise<EventWindow> {
  const settings: any = await EventSettings.findOne({ singleton: 'event' })
    .select('startsAt endsAt')
    .lean();
  const endsAt = settings?.endsAt ? Date.parse(String(settings.endsAt)) : NaN;
  return {
    registrationEndsAt: Number.isFinite(endsAt) ? endsAt : null,
    customAmountCutoffAt: dayTwoCloseMs(settings?.startsAt),
  };
}

function registrationOpenFor(window: EventWindow): boolean {
  return window.registrationEndsAt === null || Date.now() <= window.registrationEndsAt;
}

let ensuringTicketType: Promise<any | null> | null = null;

async function ensureStandardTicketType(): Promise<any | null> {
  const prices = envTicketPrices();
  if (prices.length === 0) return null;

  if (!ensuringTicketType) {
    ensuringTicketType = (async () => {
      try {
        const name = (process.env.TICKET_NAME || '').trim() || 'Participant Pass';
        const doc: any = await TicketType.findOneAndUpdate(
          { name },
          { $setOnInsert: { isActive: true, prices } },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );
        return doc && doc.isActive ? doc : null;
      } finally {
        ensuringTicketType = null;
      }
    })();
  }
  return ensuringTicketType;
}

async function getStandardTicketType(): Promise<any | null> {
  const pinned = process.env.STANDARD_TICKET_TYPE_ID;
  const filter: any = { isActive: true };
  if (pinned) filter._id = pinned;

  let found: any[] = await TicketType.find(filter);
  if (found.length === 0 && !pinned) {
    const created = await ensureStandardTicketType();
    if (created) found = [created];
  }
  if (found.length > 1) {
    throw new Error('More than one active ticket type found. Set STANDARD_TICKET_TYPE_ID.');
  }
  return found[0] || null;
}

async function countTicketsTaken(ticketTypeId: any): Promise<number> {
  const rows: any[] = await Order.aggregate([
    { $match: { ticketTypeId, status: PAID_STATUS } },
    { $group: { _id: null, taken: { $sum: { $ifNull: ['$seats', 0] } } } },
  ]);
  return rows[0]?.taken ?? 0;
}

async function verifyTurnstile(token: unknown, ip?: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token || typeof token !== 'string') return false;

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);

    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data: any = await response.json().catch(() => ({}));
    return !!data.success;
  } catch (err) {
    console.warn('[turnstile] verification error; allowing checkout', (err as Error)?.message || err);
    return true;
  }
}

async function loadTickets(order: any) {
  let participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
  if (participants.length === 0 && order?.status === PAID_STATUS) {
    try {
      await ensureParticipantForPaidOrder(order);
    } catch (err: any) {
      console.error('[loadTickets] ensure participant failed', { reference: order.reference, err: err?.message });
    }
    participants = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
  }
  const group: any = order.isGroup
    ? await Group.findOne({ orderId: order._id }).lean()
    : null;
  const detailState = orderDetailsState(order, participants, group);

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
          qrToken: groupTokenFor(order._id),
        }
      : null,
    ...detailState,
  };
}

function publicTicketEntries(bundle: any) {
  const safeBundle = {
    order: bundle.order,
    participants: bundle.participants,
    group: bundle.group
      ? {
          id: bundle.group.id,
          totalSeats: bundle.group.totalSeats,
          claimedSeats: bundle.group.claimedSeats,
          qrToken: bundle.group.qrToken,
        }
      : null,
    needsDetails: !!bundle.needsDetails,
    prefill: bundle.prefill,
  };

  const entries: any[] = [];
  if (bundle.group) {
    entries.push({
      id: bundle.group.id,
      kind: 'group',
      name: bundle.order.groupName || `${bundle.order.reference} Group`,
      reference: bundle.order.reference,
      identifier: `${bundle.group.totalSeats} paid participants`,
      note: 'One scan checks in the whole group',
      qrToken: bundle.group.qrToken,
      bundle: safeBundle,
    });
  }

  for (const participant of bundle.participants) {
    entries.push({
      id: participant.id,
      kind: 'individual',
      name: participant.name,
      reference: bundle.order.reference,
      identifier: participant.refCode,
      note: bundle.order.isGroup ? 'Group seat' : 'Individual ticket',
      qrToken: participant.qrToken,
      bundle: safeBundle,
    });
  }

  return entries;
}

function publicOrderSummary(bundle: any) {
  return {
    reference: bundle.order.reference,
    isGroup: bundle.order.isGroup,
    groupName: bundle.order.groupName,
    currency: bundle.order.currency,
    totalMinor: bundle.order.totalMinor,
    participantCount: bundle.participants.length,
    needsDetails: !!bundle.needsDetails,
    prefill: bundle.prefill,
  };
}


async function initPaystack(data: CheckoutData) {
  const callbackToken = signCheckout({
    ...data,
    providerRef: data.reference,
    checkoutUrl: '',
  });

  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: data.payer.email,
      amount: data.totalMinor,
      currency: data.currency,
      reference: data.reference,
      callback_url: `${frontendUrl()}/payment/status?ref=${encodeURIComponent(data.reference)}&access=${encodeURIComponent(accessTokenFor(data.reference))}&ck=${encodeURIComponent(callbackToken)}`,
      metadata: { orderId: data.reference, isGroup: data.isGroup },
    }),
  });
  const rawResponse = await response.text();
  let result: any = {};
  try {
    result = rawResponse ? JSON.parse(rawResponse) : {};
  } catch {
    result = { raw: rawResponse };
  }

  if (!response.ok || result.status !== true || !result.data?.authorization_url) {
    console.error('[Paystack init] failed', {
      reference: data.reference,
      currency: data.currency,
      amountMinor: data.totalMinor,
      keyMode: paystackKeyMode(),
      httpStatus: response.status,
      response: result,
    });
    throw new Error(`Paystack initialize failed: ${result.message || response.status}`);
  }
  return {
    provider: 'paystack' as const,
    providerRef: String(result.data.reference || data.reference),
    checkoutUrl: String(result.data.authorization_url),
  };
}

async function fetchPaystackTransaction(reference: string): Promise<any | null> {
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } }
  );
  const result: any = await response.json().catch(() => ({}));
  if (response.status === 404) return null;
  if (!response.ok || !result.status || !result.data) {
    throw new Error(`Paystack verify failed: ${result.message || response.status}`);
  }
  return result.data;
}

async function verifyPaystack(data: CheckoutData): Promise<'paid' | 'pending' | 'failed'> {
  const providerRef = data.providerRef || data.reference;
  const transaction = await fetchPaystackTransaction(providerRef);
  if (!transaction) return 'pending';

  if (transaction.status === 'success') {
    if (transaction.currency !== data.currency || Number(transaction.amount) !== Number(data.totalMinor)) {
      console.error('[verify] Paystack amount/currency mismatch', {
        reference: data.reference,
        paid: transaction.amount,
        expected: data.totalMinor,
      });
      return 'failed';
    }
    return 'paid';
  }
  if (transaction.status === 'failed' || transaction.status === 'reversed') return 'failed';
  return 'pending';
}


async function initFlutterwave(data: CheckoutData) {
  const callbackToken = signCheckout({
    ...data,
    providerRef: '',
    checkoutUrl: '',
  });

  const response = await fetch('https://api.flutterwave.com/v3/payments', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.FLW_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tx_ref: data.reference,
      amount: providerAmountForCheckout(data), // v3 uses decimal/major units
      currency: data.currency,
      redirect_url: `${frontendUrl()}/payment/status?ref=${encodeURIComponent(data.reference)}&access=${encodeURIComponent(accessTokenFor(data.reference))}&ck=${encodeURIComponent(callbackToken)}`,
      customer: {
        email: data.payer.email,
        name: data.payer.name,
        phonenumber: data.payer.phoneE164,
      },
      customizations: {
        title: 'HGC Ticket',
        description: data.isGroup ? `Group ticket (${data.seats} seats)` : 'Individual ticket',
      },
      meta: {
        orderId: data.reference,
        isGroup: data.isGroup,
      },
    }),
  });

  const result: any = await response.json().catch(() => ({}));
  if (!response.ok || result.status !== 'success' || !result.data?.link) {
    throw new Error(`Flutterwave initialize failed: ${result.message || response.status}`);
  }

  return {
    provider: 'flutterwave' as const,
    providerRef: data.reference, // v3 uses tx_ref for verification
    checkoutUrl: String(result.data.link),
  };
}

async function fetchFlutterwaveTransaction(reference: string): Promise<any | null> {
  const response = await fetch(
    `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` } }
  );
  const result: any = await response.json().catch(() => ({}));
  if (response.status === 404) return null;
  if (!response.ok || result.status !== 'success' || !result.data) {
    throw new Error(`Flutterwave verify failed: ${result.message || response.status}`);
  }
  return result.data;
}

async function verifyFlutterwave(data: CheckoutData): Promise<'paid' | 'pending' | 'failed'> {
  // v3 verification uses tx_ref (or transaction_id from redirect)
  const txRef = data.providerRef || data.reference;
  const tx = await fetchFlutterwaveTransaction(txRef);
  if (!tx) return 'pending';

  if (tx.status === 'successful') {
    // v3 amount is in major/decimal units for 2-decimal currencies, whole for zero-decimal.
    const paidAmount = Number(tx.amount);

    if (tx.currency !== data.currency || !amountsMatchCurrency(data.currency, paidAmount, data.totalMinor)) {
      console.error('[verify] Flutterwave amount/currency mismatch', {
        reference: data.reference,
        paid: paidAmount,
        expectedMinor: data.totalMinor,
        currency: data.currency,
      });
      return 'failed';
    }
    return 'paid';
  }
  if (tx.status === 'failed') return 'failed';
  return 'pending';
}


async function resolveTicketTypeId(raw: unknown): Promise<mongoose.Types.ObjectId | null> {
  if (raw && mongoose.isValidObjectId(String(raw))) return new mongoose.Types.ObjectId(String(raw));
  const active: any = await TicketType.findOne({ isActive: true }).sort({ createdAt: 1 }).select('_id').lean();
  if (active?._id) return active._id;
  const anyType: any = await TicketType.findOne({}).sort({ createdAt: 1 }).select('_id').lean();
  return anyType?._id || null;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function hasRealName(value: unknown): boolean {
  const name = cleanText(value, 255);
  return !!name && name !== 'Anonymous (recovered)';
}

function hasRealPhone(value: unknown): boolean {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10;
}

function isPlaceholderParticipant(participant: any): boolean {
  return !hasRealName(participant?.name) || !hasRealPhone(participant?.phoneE164);
}

function orderDetailsState(order: any, participants: any[], group: any) {
  const firstParticipant = participants[0] || null;
  const country = cleanText(order?.country, 64);
  const missingParticipant =
    participants.length === 0 ||
    participants.some(
      (participant) => isPlaceholderParticipant(participant) || (!!order?.isGroup && !participant.groupId)
    );
  const missingPayer =
    !hasRealName(order?.payerName) ||
    !hasRealPhone(order?.payerPhoneE164) ||
    !country ||
    country === 'Unknown' ||
    (!order?.state && country === 'Nigeria');
  const missingGroup =
    !!order?.isGroup &&
    (!group ||
      !cleanText(group.chapterZoneName, 255) ||
      !hasRealName(group.leaderName) ||
      !hasRealPhone(group.leaderPhoneE164));
  const missingIndividual =
    !order?.isGroup && (!(GENDERS as readonly string[]).includes(order?.gender));

  return {
    needsDetails: missingParticipant || missingPayer || missingGroup || missingIndividual,
    prefill: {
      registrationType: order?.isGroup ? 'group' : 'individual',
      name: hasRealName(order?.payerName) ? order.payerName : '',
      phone: hasRealPhone(order?.payerPhoneE164) ? order.payerPhoneE164 : '',
      email: order?.payerEmail && !order.payerEmail.endsWith('@recovered.local') ? order.payerEmail : '',
      country: country && country !== 'Unknown' ? country : '',
      state: order?.state || '',
      chapterZone: firstParticipant?.chapterZone || group?.chapterZoneName || '',
      attendanceMode: attendanceModeOrFallback(order?.attendanceMode),
      gender: (GENDERS as readonly string[]).includes(order?.gender) ? order.gender : '',
      firstTime: !!order?.firstTime,
      isMinor: !!order?.isMinor,
      guardianName: firstParticipant?.guardianName || '',
      guardianPhone: firstParticipant?.guardianPhoneE164 || '',
      groupName: order?.groupName || group?.chapterZoneName || '',
      totalSeats: group?.totalSeats || order?.seats || (order?.isGroup ? 2 : 1),
      leaderName: group?.leaderName || (hasRealName(order?.payerName) ? order.payerName : ''),
      leaderPhone: group?.leaderPhoneE164 || (hasRealPhone(order?.payerPhoneE164) ? order.payerPhoneE164 : ''),
      leaderEmail: group?.leaderEmail || order?.payerEmail || '',
    },
  };
}

type PaidOrderDetails = {
  isGroup: boolean;
  name: string;
  phoneE164: string;
  email: string | null;
  country: string;
  state: string | null;
  chapterZone: string | null;
  attendanceMode: AttendanceMode;
  gender: Gender | null;
  firstTime: boolean;
  isMinor: boolean;
  guardianName: string | null;
  guardianPhoneE164: string | null;
  groupName: string | null;
  seats: number;
  leaderName: string;
  leaderPhoneE164: string;
  leaderEmail: string | null;
};

async function savePaidOrderDetails(order: any, details: PaidOrderDetails, needsReview: boolean) {
  const ticketTypeId = await resolveTicketTypeId(order.ticketTypeId);
  if (!ticketTypeId) throw new Error('No ticket type configured');

  const seats = details.isGroup ? Math.max(2, details.seats) : 1;
  const attendanceCounts = {
    physically: details.attendanceMode === 'physically' ? seats : 0,
    online: details.attendanceMode === 'online' ? seats : 0,
    not_sure: details.attendanceMode === 'not_sure' ? seats : 0,
  };

  await Order.updateOne(
    { _id: order._id },
    {
      $set: {
        payerName: details.name,
        payerPhoneE164: details.phoneE164,
        payerEmail: details.email,
        country: details.country,
        state: details.state,
        isGroup: details.isGroup,
        groupName: details.isGroup ? details.groupName : null,
        attendanceMode: details.attendanceMode,
        attendanceCounts,
        gender: details.isGroup ? null : details.gender,
        firstTime: details.isGroup ? false : details.firstTime,
        isMinor: details.isGroup ? false : details.isMinor,
        seats,
        ticketTypeId,
        needsReview,
      },
    }
  );

  let group: any = null;
  if (details.isGroup) {
    group = await Group.findOne({ orderId: order._id });
    const groupFields = {
      chapterZoneName: details.groupName || `${order.reference} Group`,
      leaderName: details.leaderName,
      leaderPhoneE164: details.leaderPhoneE164,
      leaderEmail: details.leaderEmail,
      country: details.country,
      state: details.state,
      totalSeats: seats,
      attendanceCounts,
    };

    if (group) {
      group.chapterZoneName = groupFields.chapterZoneName;
      group.leaderName = groupFields.leaderName;
      group.leaderPhoneE164 = groupFields.leaderPhoneE164;
      group.leaderEmail = groupFields.leaderEmail;
      group.country = groupFields.country;
      group.state = groupFields.state;
      group.totalSeats = groupFields.totalSeats;
      group.claimedSeats = Math.max(1, Number(group.claimedSeats) || 0);
      group.attendanceCounts = groupFields.attendanceCounts;
      await group.save();
    } else {
      group = await Group.create({
        orderId: order._id,
        ...groupFields,
        genderCounts: { male: 0, female: 0 },
        firstTimeCounts: { yes: 0, no: 0 },
        inviteeCount: 0,
        hasChildren: false,
        childCount: 0,
        claimedSeats: seats,
        managementToken: generateToken(32),
      });
    }
  }

  const existing: any = await Participant.findOne({ orderId: order._id, deletedAt: null });
  let participantId: mongoose.Types.ObjectId;
  const participantFields = {
    groupId: group ? group._id : null,
    ticketTypeId,
    name: details.name,
    phoneE164: details.phoneE164,
    email: details.email,
    country: details.country,
    state: details.state,
    chapterZone: details.isGroup ? details.groupName : details.chapterZone,
    attendanceMode: details.attendanceMode,
    gender: details.isGroup ? null : details.gender,
    firstTime: details.isGroup ? false : details.firstTime,
    isChild: details.isGroup ? false : details.isMinor,
    isMinor: details.isGroup ? false : details.isMinor,
    guardianName: details.isGroup ? null : details.guardianName,
    guardianPhoneE164: details.isGroup ? null : details.guardianPhoneE164,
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
    if (seatCount < seats) {
      const seatsToCreate = [];
      for (let index = seatCount; index < seats; index++) {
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

  return { participantId, group };
}

async function repairPaidOrderDetails(order: any, rawDetails: any) {
  const isGroup = !!order.isGroup;
  const name = cleanText(rawDetails?.name, 255);
  if (!hasRealName(name)) throw new Error('Full name is required');

  const phoneE164 = toE164(cleanText(rawDetails?.phone, 32));
  if (!phoneE164) {
    throw new Error('Phone number is invalid. Use a format like +234 801 234 5678 or 08012345678.');
  }

  const emailRaw = cleanText(rawDetails?.email, 255).toLowerCase();
  if (emailRaw && !EMAIL_RE.test(emailRaw)) throw new Error('Email address is invalid');
  const email = emailRaw || null;

  const country = cleanText(rawDetails?.country, 64) || cleanText(order.country, 64) || 'Nigeria';
  const state = cleanText(rawDetails?.state, 128) || null;
  if (!state && country === 'Nigeria') throw new Error('State is required for Nigerian residents');

  const attendanceMode = attendanceModeOrFallback(rawDetails?.attendanceMode);
  const gender = (GENDERS as readonly string[]).includes(rawDetails?.gender)
    ? (rawDetails.gender as Gender)
    : null;
  const firstTime = rawDetails?.firstTime === true;
  const isMinor = !isGroup && rawDetails?.isMinor === true;

  if (!isGroup && !gender) throw new Error('Please select Gender: Male or Female.');

  let guardianName: string | null = null;
  let guardianPhoneE164: string | null = null;
  if (isMinor) {
    guardianName = cleanText(rawDetails?.guardianName, 255) || null;
    guardianPhoneE164 = toE164(cleanText(rawDetails?.guardianPhone, 32));
    if (!guardianName || !guardianPhoneE164) {
      throw new Error('Guardian name and valid guardian phone are required for a minor');
    }
  }

  const existingGroup: any = isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;
  const groupName = isGroup
    ? cleanText(rawDetails?.groupName, 255) || order.groupName || existingGroup?.chapterZoneName || ''
    : null;
  if (isGroup && !groupName) throw new Error('Group/chapter/zone name is required');

  const seats = isGroup
    ? Math.max(2, Number(existingGroup?.totalSeats) || Number(order.seats) || 2)
    : 1;
  const leaderName = isGroup ? cleanText(rawDetails?.leaderName, 255) || name : name;
  const leaderPhoneE164 = isGroup
    ? toE164(cleanText(rawDetails?.leaderPhone, 32)) || phoneE164
    : phoneE164;
  const leaderEmail = isGroup
    ? cleanText(rawDetails?.leaderEmail, 255).toLowerCase() || email
    : email;

  const details: PaidOrderDetails = {
    isGroup,
    name,
    phoneE164,
    email,
    country,
    state,
    chapterZone: cleanText(rawDetails?.chapterZone, 255) || null,
    attendanceMode,
    gender,
    firstTime,
    isMinor,
    guardianName,
    guardianPhoneE164,
    groupName,
    seats,
    leaderName,
    leaderPhoneE164,
    leaderEmail,
  };

  await savePaidOrderDetails(order, details, false);
  return details;
}

async function syncPaidOrderDetails(order: any, data: CheckoutData | null | undefined) {
  if (!data) {
    await ensureParticipantForPaidOrder(order);
    return;
  }

  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
  const group: any = order.isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;
  const state = orderDetailsState(order, participants, group);
  if (!state.needsDetails) return;

  const incomingName = data.payer?.name;
  const incomingPhone = data.payer?.phoneE164;
  const incomingEmail =
    data.payer?.email && !String(data.payer.email).endsWith('@recovered.local') ? data.payer.email : null;
  const country =
    cleanText(data.country, 64) && data.country !== 'Unknown'
      ? data.country
      : cleanText(order.country, 64) && order.country !== 'Unknown'
        ? order.country
        : 'Nigeria';

  const details: PaidOrderDetails = {
    isGroup: !!order.isGroup,
    name: hasRealName(incomingName)
      ? cleanText(incomingName, 255)
      : hasRealName(order.payerName)
        ? order.payerName
        : 'Anonymous (recovered)',
    phoneE164: hasRealPhone(incomingPhone)
      ? toE164(incomingPhone) || order.payerPhoneE164 || '+0000000000'
      : hasRealPhone(order.payerPhoneE164)
        ? order.payerPhoneE164
        : '+0000000000',
    email: incomingEmail || order.payerEmail || null,
    country,
    state: data.state || order.state || null,
    chapterZone: data.chapterZone || participants[0]?.chapterZone || group?.chapterZoneName || null,
    attendanceMode: attendanceModeOrFallback(data.attendanceMode || order.attendanceMode),
    gender: data.gender || order.gender || null,
    firstTime: !!data.firstTime || !!order.firstTime,
    isMinor: !!data.isMinor || !!order.isMinor,
    guardianName: data.guardianName || participants[0]?.guardianName || null,
    guardianPhoneE164: data.guardianPhoneE164 || participants[0]?.guardianPhoneE164 || null,
    groupName: group?.chapterZoneName || order.groupName || data.group?.name || null,
    seats: Number(group?.totalSeats) || Number(order.seats) || (order.isGroup ? 2 : 1),
    leaderName:
      group?.leaderName ||
      (hasRealName(incomingName) ? cleanText(incomingName, 255) : order.payerName || 'Anonymous (recovered)'),
    leaderPhoneE164:
      group?.leaderPhoneE164 ||
      (hasRealPhone(incomingPhone) ? toE164(incomingPhone) || '+0000000000' : order.payerPhoneE164 || '+0000000000'),
    leaderEmail: group?.leaderEmail || incomingEmail || order.payerEmail || null,
  };

  const complete =
    hasRealName(details.name) &&
    hasRealPhone(details.phoneE164) &&
    country !== 'Unknown' &&
    (!order.isGroup || (!!details.groupName && hasRealPhone(details.leaderPhoneE164))) &&
    (order.isGroup || !!details.gender);

  await savePaidOrderDetails(order, details, !complete);
}

async function phoneCanAccessOrder(order: any, rawPhone: string): Promise<boolean> {
  if (phonesMatch(rawPhone, order.payerPhoneE164)) return true;
  const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null })
    .select('phoneE164 guardianPhoneE164')
    .lean();
  if (
    participants.some(
      (participant) =>
        phonesMatch(rawPhone, participant.phoneE164) || phonesMatch(rawPhone, participant.guardianPhoneE164)
    )
  ) {
    return true;
  }
  if (order.isGroup) {
    const group: any = await Group.findOne({ orderId: order._id }).select('leaderPhoneE164').lean();
    if (phonesMatch(rawPhone, group?.leaderPhoneE164)) return true;
  }
  return false;
}

async function ensureParticipantForPaidOrder(order: any, data?: CheckoutData | null): Promise<void> {
  if (!order?._id) return;
  if (data) {
    await syncPaidOrderDetails(order, data);
    return;
  }

  const existing = await Participant.findOne({ orderId: order._id, deletedAt: null }).select('_id').lean();
  if (existing) return;
  const participantId = new mongoose.Types.ObjectId();
  const rawQr = qrTokenFor(participantId);
  const ticketTypeId = await resolveTicketTypeId(order.ticketTypeId);
  if (!ticketTypeId) throw new Error('No ticket type configured');
  try {
    await Participant.create({
      _id: participantId,
      orderId: order._id,
      groupId: null,
      ticketTypeId,
      refCode: generateRefCode(),
      name: order.payerName || 'Anonymous (recovered)',
      phoneE164: order.payerPhoneE164 || '+0000000000',
      email: order.payerEmail || null,
      country: order.country || 'Unknown',
      state: order.state || null,
      chapterZone: null,
      attendanceMode: order.attendanceMode || 'not_sure',
      gender: order.gender || null,
      firstTime: !!order.firstTime,
      isChild: !!order.isMinor,
      isMinor: !!order.isMinor,
      guardianName: null,
      guardianPhoneE164: null,
      status: 'confirmed',
      qrTokenHash: hashQrToken(rawQr),
    });
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
  }
}

async function fulfillPaidOrder(data: CheckoutData, paymentMeta?: { providerChargeId?: string | null; rawPayload?: unknown; webhookEventId?: string | null }): Promise<any> {
  const existing: any = await Order.findOne({ reference: data.reference }).lean();
  if (existing?.status === PAID_STATUS) {
    await syncPaidOrderDetails(existing, data).catch((err) =>
      console.error('[fulfill] sync participant details failed', {
        reference: data.reference,
        err: err?.message,
      })
    );
    return existing;
  }

  const ticketTypeId = await resolveTicketTypeId(data.ticketTypeId);
  if (!ticketTypeId) throw new Error('No ticket type configured');

  const session = await mongoose.startSession();
  let order: any = null;

  try {
    await session.withTransaction(async () => {
      [order] = await Order.create(
        [{
          reference: data.reference,
          idempotencyKey: data.idempotencyKey,
          status: PAID_STATUS,
          disputed: false,
          currency: data.currency,
          totalMinor: data.totalMinor,
          feeMinor: 0,
          payerName: data.payer.name || 'Anonymous (recovered)',
          payerPhoneE164: data.payer.phoneE164 || '+0000000000',
          payerEmail: data.payer.email || null,
          country: data.country || 'Unknown',
          state: data.state || null,
          isGroup: !!data.isGroup,
          groupName: data.group?.name || null,
          attendanceMode: data.attendanceMode || 'not_sure',
          attendanceCounts: data.attendanceCounts || { physically: 0, online: 0, not_sure: data.seats || 1 },
          gender: data.gender || null,
          firstTime: !!data.firstTime,
          isMinor: !!data.isMinor,
          genderCounts: data.group?.genderCounts || { male: 0, female: 0 },
          firstTimeCounts: data.group?.firstTimeCounts || { yes: 0, no: 0 },
          inviteeCount: data.group?.inviteeCount || 0,
          hasChildren: !!data.group?.hasChildren,
          childCount: data.group?.childCount || 0,
          seats: data.seats || 1,
          ticketTypeId,
          paidAt: new Date(),
          expiresAt: new Date(data.expiresAt),
        }],
        { session }
      );

      await Payment.findOneAndUpdate(
        { provider: data.provider, providerRef: data.providerRef || data.reference },
        {
          $set: {
            orderId: order._id,
            provider: data.provider,
            providerRef: data.providerRef || data.reference,
            providerChargeId: paymentMeta?.providerChargeId || data.providerRef || data.reference,
            status: 'completed',
            currency: data.currency,
            amountMinor: data.totalMinor,
            rawPayload: paymentMeta?.rawPayload ?? null,
            webhookEventId: paymentMeta?.webhookEventId || null,
          },
        },
        { upsert: true, session }
      );

      if ((data as any)._recovered) {
        await Order.updateOne({ _id: order._id }, { $set: { recoveredFromProvider: true, needsReview: !!(data as any)._needsReview } }, { session }).catch(() => {});
      }

      let createdGroup: any = null;
      if (data.group) {
        [createdGroup] = await Group.create(
          [{
            orderId: order._id,
            chapterZoneName: data.group.name,
            leaderName: data.payer.name || 'Anonymous (recovered)',
            leaderPhoneE164: data.payer.phoneE164 || '+0000000000',
            leaderEmail: data.payer.email || null,
            country: data.country || 'Unknown',
            state: data.state || null,
            totalSeats: data.group.totalSeats,
            attendanceCounts: data.attendanceCounts || { physically: 0, online: 0, not_sure: data.group.totalSeats },
            genderCounts: data.group.genderCounts || { male: 0, female: 0 },
            firstTimeCounts: data.group.firstTimeCounts || { yes: 0, no: 0 },
            inviteeCount: data.group.inviteeCount || 0,
            hasChildren: !!data.group.hasChildren,
            childCount: data.group.childCount || 0,
            claimedSeats: data.group.totalSeats,
            managementToken: generateToken(32),
          }],
          { session }
        );
      }

      const participantId = new mongoose.Types.ObjectId();
      const rawQr = qrTokenFor(participantId);
      await Participant.create(
        [{
          _id: participantId,
          orderId: order._id,
          groupId: createdGroup ? createdGroup._id : null,
          ticketTypeId,
          refCode: generateRefCode(),
          name: data.payer.name || 'Anonymous (recovered)',
          phoneE164: data.payer.phoneE164 || '+0000000000',
          email: data.payer.email || null,
          country: data.country || 'Unknown',
          state: data.state || null,
          chapterZone: data.chapterZone || null,
          attendanceMode: data.attendanceMode || 'not_sure',
          gender: data.gender || null,
          firstTime: !!data.firstTime,
          isChild: !!data.isMinor,
          isMinor: !!data.isMinor,
          guardianName: data.guardianName || null,
          guardianPhoneE164: data.guardianPhoneE164 || null,
          status: 'confirmed',
          qrTokenHash: hashQrToken(rawQr),
        }],
        { session }
      );

      if (createdGroup) {
        const seats: any[] = [];
        for (let index = 0; index < data.group!.totalSeats; index++) {
          seats.push({
            groupId: createdGroup._id,
            inviteCode: generateToken(12),
            participantId: index === 0 ? participantId : null,
            isClaimed: index === 0,
            claimedAt: index === 0 ? new Date() : null,
          });
        }
        await GroupSeat.insertMany(seats, { session, ordered: true });
      }
    });

  } finally {
    session.endSession();
  }

  await PendingCheckout.updateOne(
    { reference: data.reference },
    { $set: { status: 'paid', providerRef: data.providerRef || data.reference, payload: { ...(data as any), _recovered: !!(data as any)._recovered, _needsReview: !!(data as any)._needsReview } } }
  ).catch(() => {});

  return Order.findOne({ reference: data.reference }).lean();
}


router.get('/register', async (_req: Request, res: Response) => {
  try {
    const ticketType = await getStandardTicketType();
    const pricesMinor: Record<string, number> = {};
    const currencyAvailable: Record<string, boolean> = {};
    const providerByCurrency: Record<string, PaymentProvider> = {};

    for (const currency of CURRENCIES as readonly string[]) {
      const price = ticketPriceMinor(ticketType, currency);
      const provider = providerForCurrency(currency);
      pricesMinor[currency] = price;
      providerByCurrency[currency] = provider;
      currencyAvailable[currency] = price > 0 && providerConfigured(provider);
    }

    const window = await eventWindow();
    const withinWindow = registrationOpenFor(window);
    const taken = ticketType ? await countTicketsTaken(ticketType._id) : 0;
    const remaining = Math.max(0, MAX_TICKETS - taken);
    const soldOut = !!ticketType && remaining === 0;
    const registrationOpen =
      !!ticketType && !soldOut && withinWindow && process.env.REGISTRATION_OPEN !== 'false';

    const payload: any = {
      pricesMinor,
      currencyAvailable,
      providerByCurrency,
      registrationOpen,
      ticketsRemaining: ticketType ? remaining : null,
      registrationEndsAt: window.registrationEndsAt
        ? new Date(window.registrationEndsAt).toISOString()
        : null,
      customAmountCutoffAt: window.customAmountCutoffAt
        ? new Date(window.customAmountCutoffAt).toISOString()
        : null,
    };

    if (!registrationOpen) {
      payload.closedReason = !ticketType
        ? 'no_active_ticket_type'
        : soldOut
          ? 'sold_out'
          : !withinWindow
            ? 'past_registration_deadline'
            : 'closed_by_REGISTRATION_OPEN_env';
    }

    res.set('Cache-Control', 'no-store');
    return res.json(payload);
  } catch (error) {
    console.error('[GET /register] error:', error);
    return res.status(500).json({ error: 'Registration configuration is unavailable.' });
  }
});

router.post('/checkout/initialize', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const rawKey = req.header('Idempotency-Key') || '';
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(rawKey)) {
      return res.status(400).json({ error: 'A valid Idempotency-Key header is required' });
    }
    const idempotencyKey = `chk_${rawKey}`;

    const resumeData = readCheckout(body.checkoutToken);
    if (resumeData && resumeData.idempotencyKey === idempotencyKey) {
      return res.json({
        reference: resumeData.reference,
        checkoutUrl: resumeData.checkoutUrl,
        checkoutToken: signCheckout(resumeData),
      });
    }

    const turnstileOk = await verifyTurnstile(body.turnstileToken, req.ip);
    if (!turnstileOk) {
      markViolation(req, 'checkout_turnstile_failed', 1);
      console.warn('[checkout] Turnstile verification failed; continuing checkout');
    }

    const { currency, payer, group } = body;
    const isGroup = !!body.isGroup;

    if (!currency || !(CURRENCIES as readonly string[]).includes(currency)) {
      return res.status(400).json({ error: `currency must be one of: ${CURRENCIES.join(', ')}` });
    }
    if (body.consent !== true) {
      return res.status(400).json({ error: 'Consent is required' });
    }

    const provider = providerForCurrency(currency);
    if (!providerConfigured(provider)) {
      return res.status(503).json({ error: `Checkout is unavailable for ${currency} right now.` });
    }
    if (!frontendUrl()) {
      console.error('[POST /checkout/initialize] FRONTEND_URL is not set');
      return res.status(503).json({ error: 'Checkout is unavailable right now.' });
    }

    const payerName = typeof payer?.name === 'string' ? payer.name.trim() : '';
    if (!payerName) return res.status(400).json({ error: 'Name is required' });

    const payerPhone = toE164(payer?.phoneE164 ?? payer?.phone);
    if (!payerPhone) {
      return res.status(400).json({
        error: 'Phone number is invalid. Use a format like +234 801 234 5678 or 08012345678.',
      });
    }

    const payerEmail = typeof payer?.email === 'string' && payer.email.trim()
      ? payer.email.trim().toLowerCase()
      : '';
    if (!EMAIL_RE.test(payerEmail)) {
      return res.status(400).json({ error: 'A valid email address is required for payment.' });
    }

    const country = typeof body.country === 'string' && body.country.trim() ? body.country.trim() : 'Nigeria';
    const state = typeof body.state === 'string' && body.state.trim() ? body.state.trim() : null;
    const firstTimeRegistration = isGroup ? Number(body.inviteeCount) > 0 : body.firstTime === true;
    if (!state && (country === 'Nigeria' || firstTimeRegistration)) {
      return res.status(400).json({
        error:
          country === 'Nigeria'
            ? 'State is required for Nigerian residents'
            : 'State or region of origin is required for first-time attendees',
      });
    }

    const attendanceMode = attendanceModeOrFallback(body.attendanceMode);

    if (!isGroup && !(GENDERS as readonly string[]).includes(body.gender)) {
      return res.status(400).json({ error: 'Please select Gender: Male or Female.' });
    }
    if (!isGroup && typeof body.firstTime !== 'boolean') {
      return res.status(400).json({ error: 'Please answer if this is your first time attending.' });
    }

    const isMinor = !isGroup && !!body.isMinor;
    let guardianName: string | null = null;
    let guardianPhoneE164: string | null = null;
    if (isMinor) {
      guardianName = typeof body.guardianName === 'string' ? body.guardianName.trim() : '';
      if (!guardianName) return res.status(400).json({ error: 'Guardian name is required for minors' });
      guardianPhoneE164 = toE164(body.guardianPhone);
      if (!guardianPhoneE164) return res.status(400).json({ error: 'Guardian phone is invalid' });
    }

    let seats = 1;
    let attendanceCounts: AttendanceCounts | null = null;
    let groupData: CheckoutData['group'] = null;

    if (isGroup) {
      const name = typeof group?.name === 'string' ? group.name.trim() : '';
      if (!name) return res.status(400).json({ error: 'Chapter / Zone name is required' });
      if (!Number.isInteger(group?.totalSeats) || group.totalSeats < 2 || group.totalSeats > 500) {
        return res.status(400).json({ error: 'Number of participants must be a whole number between 2 and 500' });
      }
      seats = group.totalSeats;

      const readCount = (value: unknown, label: string, max: number) => {
        const count = Number(value);
        if (!Number.isInteger(count) || count < 0 || count > max) {
          throw new Error(`${label} must be a whole number between 0 and ${max}`);
        }
        return count;
      };

      try {
        const physically = readCount(body.groupAttendance?.physically, 'Physical attendance', seats);
        const online = readCount(body.groupAttendance?.online, 'Online attendance', seats);
        const notSure = readCount(body.groupAttendance?.not_sure, 'Not sure attendance', seats);
        const male = readCount(body.genderCounts?.male, 'Male count', seats);
        const female = readCount(body.genderCounts?.female, 'Female count', seats);
        const inviteeCount = readCount(body.inviteeCount, 'New comers / invitees count', seats);
        const hasChildren = body.hasChildren === true;
        const childCount = hasChildren ? readCount(body.childCount, 'Children count', seats) : 0;

        const firstYes = inviteeCount;
        const firstNo = seats - inviteeCount;

        if (physically + online + notSure !== seats) {
          throw new Error(`Group attendance counts must add up to ${seats} participants.`);
        }
        if (male + female !== seats) {
          throw new Error(`Male and female counts must add up to ${seats} participants (children included).`);
        }
        if (hasChildren && childCount < 1) {
          throw new Error('Children count must be at least 1 when children are attending.');
        }

        attendanceCounts = { physically, online, not_sure: notSure };
        groupData = {
          name,
          totalSeats: seats,
          genderCounts: { male, female },
          firstTimeCounts: { yes: firstYes, no: firstNo },
          inviteeCount,
          hasChildren,
          childCount,
        };
      } catch (error: any) {
        return res.status(400).json({ error: error?.message || 'Invalid group counts' });
      }
    }

    const ticketType = await getStandardTicketType();
    const window = await eventWindow();
    if (
      !ticketType ||
      !registrationOpenFor(window) ||
      process.env.REGISTRATION_OPEN === 'false'
    ) {
      return res.status(403).json({ error: 'Online registration is closed.' });
    }
    const unitMinor = ticketPriceMinor(ticketType, currency);
    if (!Number.isInteger(unitMinor) || unitMinor <= 0) {
      return res.status(400).json({ error: `No price is set for ${currency}` });
    }
    const standardTotalMinor = unitMinor * seats;
    let totalMinor = standardTotalMinor;

    // Until Day 2 closes the standard fee is the floor. After that, any
    // positive amount is accepted (higher or lower than standard). Giving
    // above the standard fee is allowed throughout the registration window.
    if (body.customAmountMinor !== undefined) {
      const customAmountMinor = Number(body.customAmountMinor);
      const standardApplies =
        window.customAmountCutoffAt === null || Date.now() < window.customAmountCutoffAt;
      const minimumMinor = standardApplies ? standardTotalMinor : 1;
      if (!Number.isInteger(customAmountMinor) || customAmountMinor < minimumMinor) {
        return res.status(400).json({
          error: standardApplies
            ? 'Please pay at least the standard registration fee.'
            : 'Please enter a valid payment amount.',
        });
      }
      totalMinor = customAmountMinor;
    }

    const remaining = MAX_TICKETS - (await countTicketsTaken(ticketType._id));
    if (remaining <= 0) return res.status(409).json({ error: 'Tickets are sold out.' });
    if (seats > remaining) {
      return res.status(409).json({ error: `Only ${remaining} ticket${remaining === 1 ? '' : 's'} left.` });
    }

    const now = Date.now();
    const data: CheckoutData = {
      v: 1,
      reference: referenceFor(idempotencyKey),
      idempotencyKey,
      currency,
      totalMinor,
      provider,
      providerRef: '',
      checkoutUrl: '',
      createdAt: now,
      expiresAt: now + 1000 * 60 * 30,
      payer: { name: payerName, phoneE164: payerPhone, email: payerEmail },
      country,
      state,
      chapterZone: null,
      attendanceMode,
      attendanceCounts,
      gender: isGroup ? null : body.gender as Gender,
      firstTime: isGroup ? false : body.firstTime === true,
      isMinor,
      guardianName,
      guardianPhoneE164,
      isGroup,
      seats,
      group: groupData,
      ticketTypeId: String(ticketType._id),
    };

    try {
      const info = provider === 'paystack'
        ? await initPaystack(data)
        : await initFlutterwave(data);
      const complete: CheckoutData = { ...data, ...info };

      await PendingCheckout.findOneAndUpdate(
        { reference: complete.reference },
        {
          $set: {
            reference: complete.reference,
            idempotencyKey: complete.idempotencyKey,
            provider: complete.provider,
            providerRef: complete.providerRef || null,
            checkoutUrl: complete.checkoutUrl,
            currency: complete.currency,
            totalMinor: complete.totalMinor,
            status: 'pending',
            payload: complete,
            expiresAt: new Date(complete.expiresAt),
          },
        },
        { upsert: true, returnDocument: 'after' }
      );

      return res.status(201).json({
        reference: complete.reference,
        checkoutUrl: complete.checkoutUrl,
        checkoutToken: signCheckout(complete),
      });
    } catch (error) {
      console.error('[POST /checkout/initialize] provider error:', error);
      return res.status(502).json({ error: 'Could not start payment. Please try again.' });
    }
  } catch (error) {
    console.error('[POST /checkout/initialize] error:', error);
    return res.status(503).json({ error: 'Checkout is unavailable right now.' });
  }
});

router.post('/tickets/lookup', async (req: Request, res: Response) => {
  try {
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      return res.status(400).json({ error: 'Enter the phone number you registered with.' });
    }

    const exact = toE164(rawPhone);
    const last10 = digits.slice(-10);
    const payerMatch = phoneFieldMatch('payerPhoneE164', exact, last10);

    const payerOrders: any[] = await Order.find({
      status: PAID_STATUS,
      ...payerMatch,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const participantRows: any[] = await Participant.find({
      deletedAt: null,
      $or: [
        ...phoneFieldMatch('phoneE164', exact, last10).$or,
        ...phoneFieldMatch('guardianPhoneE164', exact, last10).$or,
      ],
    })
      .select('orderId')
      .limit(200)
      .lean();

    const leaderGroups: any[] = await Group.find(
      phoneFieldMatch('leaderPhoneE164', exact, last10)
    )
      .select('orderId')
      .limit(50)
      .lean();

    const orderIds = new Set<string>();
    payerOrders.forEach((order) => orderIds.add(String(order._id)));
    participantRows.forEach((row) => {
      if (row.orderId) orderIds.add(String(row.orderId));
    });
    leaderGroups.forEach((group) => {
      if (group.orderId) orderIds.add(String(group.orderId));
    });

    const objectIds = [...orderIds].filter((id) => mongoose.isValidObjectId(id));
    const extraOrders: any[] = objectIds.length
      ? await Order.find({ _id: { $in: objectIds }, status: PAID_STATUS })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean()
      : [];

    const ordersById = new Map<string, any>();
    [...extraOrders, ...payerOrders].forEach((order) => ordersById.set(String(order._id), order));

    const bundles = await Promise.all(
      [...ordersById.values()].slice(0, 50).map((order) => loadTickets(order))
    );

    const tickets: any[] = bundles.flatMap(publicTicketEntries);
    tickets.sort((a, b) => {
      if (a.reference !== b.reference) return b.reference.localeCompare(a.reference);
      if (a.kind !== b.kind) return a.kind === 'group' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });

    const orders = bundles.map(publicOrderSummary);

    return res.json({
      status: 'ok',
      phone: exact,
      count: tickets.length,
      needsAttention: orders.some((order) => order.needsDetails),
      orders,
      tickets,
    });
  } catch (error) {
    console.error('[POST /tickets/lookup] error:', error);
    return res.status(502).json({ error: 'Could not look up tickets right now. Please retry.' });
  }
});

router.post('/tickets/recover-details', async (req: Request, res: Response) => {
  try {
    const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const lookupPhone =
      typeof req.body?.lookupPhone === 'string' ? req.body.lookupPhone.trim() : rawPhone;
    if (!reference) return res.status(400).json({ error: 'Ticket reference is required.' });
    if (lookupPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Enter the phone number used to find this ticket.' });
    }

    const order: any = await Order.findOne({ reference }).lean();
    if (!order || order.status !== PAID_STATUS) {
      return res.status(404).json({ error: 'Paid ticket not found for this reference.' });
    }
    if (!(await phoneCanAccessOrder(order, lookupPhone))) {
      return res.status(403).json({
        error: 'That phone number does not match this ticket. Use the number the ticket was found with.',
      });
    }

    const participants: any[] = await Participant.find({ orderId: order._id, deletedAt: null }).lean();
    const group: any = order.isGroup ? await Group.findOne({ orderId: order._id }).lean() : null;
    if (!orderDetailsState(order, participants, group).needsDetails) {
      const bundle = await loadTickets(order);
      const entries = publicTicketEntries(bundle);
      return res.json({
        status: 'ok',
        updated: false,
        count: entries.length,
        orders: [publicOrderSummary(bundle)],
        tickets: entries,
      });
    }

    try {
      await repairPaidOrderDetails(order, req.body || {});
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Could not save these ticket details.' });
    }

    const updatedOrder: any = await Order.findById(order._id).lean();
    const bundle = await loadTickets(updatedOrder);
    const entries = publicTicketEntries(bundle);
    return res.json({
      status: 'ok',
      updated: true,
      count: entries.length,
      orders: [publicOrderSummary(bundle)],
      tickets: entries,
    });
  } catch (error) {
    console.error('[POST /tickets/recover-details] error:', error);
    return res.status(502).json({ error: 'Could not save these ticket details right now. Please retry.' });
  }
});

router.post('/checkout/verify', async (req: Request, res: Response) => {
  try {
    const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    if (!reference) return res.status(400).json({ error: 'reference is required' });

    let order: any = await Order.findOne({ reference }).lean();
    if (!order) {
      const payment: any = await Payment.findOne({ $or: [{ providerRef: reference }, { providerChargeId: reference }] }).select('orderId').lean();
      if (payment?.orderId) order = await Order.findById(payment.orderId).lean();
    }
    const tokenData = readCheckout(req.body?.checkoutToken);
    const access = typeof req.body?.access === 'string' ? req.body.access : '';
    if (order?.status === PAID_STATUS) {
      let allowed =
        (!!tokenData && tokenData.reference === reference) ||
        (!!access && (safeEqual(access, accessTokenFor(reference)) || safeEqual(access, accessTokenFor(order._id)))) ||
        phonesMatch(req.body?.phone, order.payerPhoneE164);

      // Recovery path: a real paid provider reference can retrieve its ticket.
      if (!allowed) {
        try {
          const paystackTx = await fetchPaystackTransaction(reference);
          if (paystackTx?.status === 'success' && String(paystackTx?.currency || '').toUpperCase() === order.currency && Number(paystackTx?.amount) === Number(order.totalMinor)) {
            allowed = true;
          } else {
            const flwTx = await fetchFlutterwaveTransaction(reference);
            const units = minorUnitsFor(order.currency);
            const flwAmountMinor = Number.isFinite(Number(flwTx?.amount)) ? Math.round(Number(flwTx.amount) * (units || 100)) : NaN;
            if (flwTx?.status === 'successful' && String(flwTx?.currency || '').toUpperCase() === order.currency && flwAmountMinor === Number(order.totalMinor)) {
              allowed = true;
            }
          }
        } catch {
          // ignore provider lookup failures; fall back to phone/access checks
        }
      }

      let syncData: CheckoutData | null =
        tokenData && tokenData.reference === reference ? tokenData : null;
      if (!syncData) {
        try { syncData = await loadCheckoutData(reference); } catch { /* ignore */ }
      }
      if (!syncData) {
        try { syncData = await recoverPaidCheckout(reference); } catch { /* ignore */ }
      }
      try {
        await ensureParticipantForPaidOrder(order, syncData);
      } catch (e: any) {
        console.error('[verify] sync participant failed', { reference, err: e?.message });
      }

      return res.json({
        status: 'paid',
        reference,
        tickets: allowed ? await loadTickets(order) : null,
      });
    }

    const data = (tokenData && tokenData.reference === reference)
      ? tokenData
      : await loadCheckoutData(reference);
    if (!data) {
      const recovered = await recoverPaidCheckout(reference);
      if (recovered) {
        const result = await verifyAndFulfill(reference, recovered, { providerChargeId: recovered.providerRef || reference, webhookEventId: `recovered:${reference}` });
        if (result.status === 'paid') {
          const allowed =
            (!!tokenData && tokenData.reference === reference) ||
            (!!access && (safeEqual(access, accessTokenFor(reference)) || safeEqual(access, accessTokenFor(result.order?._id || reference)))) ||
            phonesMatch(req.body?.phone, result.order?.payerPhoneE164) ||
            true; // provider-confirmed paid reference in this request (legacy recovery)
          return res.json({ status: 'paid', reference, tickets: allowed ? await loadTickets(result.order) : null });
        }
      }
      return res.status(404).json({
        error: 'This payment session was not found. If you completed payment, contact support with your reference.',
      });
    }

    // Flutterwave v3 redirects back with ?status=...&tx_ref=...&transaction_id=...
    const providerRef = typeof req.body?.providerRef === 'string'
      ? req.body.providerRef.trim()
      : (typeof req.body?.transaction_id === 'string'
          ? req.body.transaction_id.trim()
          : '');
    if (providerRef && !data.providerRef) data.providerRef = providerRef;

    const result = await verifyAndFulfill(reference, data, { providerChargeId: providerRef || data.providerRef || null });
    if (result.status !== 'paid') return res.json({ status: result.status, reference });

    return res.json({ status: 'paid', reference, tickets: await loadTickets(result.order) });
  } catch (error) {
    console.error('[POST /checkout/verify] error:', error);
    return res.status(502).json({ error: 'Could not confirm payment yet. Please retry.' });
  }
});


router.post('/webhooks/flutterwave', async (req: Request, res: Response) => {
  try {
    const secretHash = process.env.FLW_SECRET_HASH;
    const signature = req.get('verif-hash');

    if (!secretHash || !signature || !safeEqual(signature, secretHash)) {
      console.warn('[webhook/flutterwave] Invalid signature');
      return res.status(401).end();
    }

    const payload = req.body || {};
    const event = payload.event; // e.g., 'charge.completed'
    const data = payload.data;

    // Acknowledge immediately per Flutterwave's 60-second timeout
    res.status(200).end();

    if (event !== 'charge.completed' || !data) return;

    const txRef = typeof data.tx_ref === 'string' ? data.tx_ref.trim() : '';
    const flwStatus = data.status;
    const txId = data.id;

    if (flwStatus !== 'successful' || !txRef) return;

    const existing: any = await Order.findOne({ reference: txRef }).lean();
    const checkout = await loadCheckoutData(txRef).catch(() => null);
    if (existing?.status === PAID_STATUS) {
      if (checkout) {
        await syncPaidOrderDetails(existing, checkout).catch((err) =>
          console.error('[webhook/flutterwave] sync existing details failed', {
            txRef,
            err: err?.message,
          })
        );
      }
      return;
    }
    if (!checkout) {
      console.warn('[webhook/flutterwave] pending checkout not found', { txRef });
      return;
    }

    // Verify with Flutterwave API before fulfillment (never trust webhook payload alone).
    const verified = await verifyFlutterwave({ ...checkout, providerRef: txRef });
    if (verified !== 'paid') {
      console.warn('[webhook/flutterwave] verification not paid', { txRef, verified });
      return;
    }

    await verifyAndFulfill(txRef, { ...checkout, providerRef: txRef }, {
      providerChargeId: txId ? String(txId) : null,
      rawPayload: payload,
      webhookEventId: txId ? String(txId) : txRef,
    });
    console.log('[webhook/flutterwave] fulfilled', { txRef });
  } catch (error) {
    console.error('[POST /webhooks/flutterwave] error:', error);
  }
});

router.post('/webhooks/paystack', async (req: Request, res: Response) => {
  try {
    if (!verifyPaystackWebhookSignature(req)) {
      console.warn('[webhook/paystack] Invalid signature');
      return res.status(401).end();
    }

    const payload = req.body || {};
    res.status(200).end();

    if (payload.event !== 'charge.success') return;
    const data = payload.data || {};
    const reference = typeof data.reference === 'string' ? data.reference.trim() : '';
    if (!reference || data.status !== 'success') return;

    const existing: any = await Order.findOne({ reference }).lean();
    const checkout = await loadCheckoutData(reference).catch(() => null);
    if (existing?.status === PAID_STATUS) {
      if (checkout) {
        await syncPaidOrderDetails(existing, checkout).catch((err) =>
          console.error('[webhook/paystack] sync existing details failed', {
            reference,
            err: err?.message,
          })
        );
      }
      return;
    }
    if (!checkout) {
      console.warn('[webhook/paystack] pending checkout not found', { reference });
      return;
    }

    const verified = await verifyPaystack({ ...checkout, providerRef: reference });
    if (verified !== 'paid') {
      console.warn('[webhook/paystack] verification not paid', { reference, verified });
      return;
    }

    await verifyAndFulfill(reference, { ...checkout, providerRef: reference }, {
      providerChargeId: String(data.id || reference),
      rawPayload: payload,
      webhookEventId: String(payload.id || data.id || reference),
    });
    console.log('[webhook/paystack] fulfilled', { reference });
  } catch (error) {
    console.error('[POST /webhooks/paystack] error:', error);
  }
});

export default router;
