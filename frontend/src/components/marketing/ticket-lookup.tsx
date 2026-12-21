"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Download,
  Loader2,
  QrCode,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import { RevealText } from "@/components/ui/reveal-text";
import {
  downloadGroupPdf,
  downloadTicketPdf,
  qrDataUrl,
  type GroupTicket,
  type Ticket,
  type TicketBundle,
  type TicketOrder,
} from "@/lib/tickets/ticket-pdf";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");

type LookupTicket = {
  id: string;
  kind: "individual" | "group";
  name: string;
  reference: string;
  identifier: string;
  note: string;
  qrToken: string;
  bundle: TicketBundle;
};

type LookupPrefill = {
  name?: string;
  phone?: string;
  email?: string;
  country?: string;
  state?: string;
  chapterZone?: string;
  attendanceMode?: "physically" | "online" | "not_sure";
  gender?: "male" | "female" | "";
  firstTime?: boolean;
  isMinor?: boolean;
  guardianName?: string;
  guardianPhone?: string;
  groupName?: string;
  totalSeats?: number;
  leaderName?: string;
  leaderPhone?: string;
  leaderEmail?: string;
};

type LookupOrder = {
  reference: string;
  isGroup: boolean;
  groupName: string | null;
  currency: string;
  totalMinor: number;
  participantCount: number;
  needsDetails: boolean;
  prefill?: LookupPrefill;
};

type LookupResponse = {
  tickets?: LookupTicket[];
  orders?: LookupOrder[];
};

function TicketResult({ entry }: { entry: LookupTicket }) {
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    qrDataUrl(entry.qrToken)
      .then((url) => {
        if (alive) setQr(url);
      })
      .catch(() => {
        if (alive) setError("Could not render this QR code.");
      });
    return () => {
      alive = false;
    };
  }, [entry.qrToken]);

  const downloadPdf = async () => {
    if (!qr) return;
    setBusy(true);
    setError(null);
    try {
      if (entry.kind === "group" && entry.bundle.group) {
        const group: GroupTicket = entry.bundle.group;
        const order: TicketOrder = entry.bundle.order;
        await downloadGroupPdf(group, order, qr);
        return;
      }

      const ticket: Ticket | undefined =
        entry.bundle.participants.find((participant) => participant.id === entry.id) ||
        entry.bundle.participants[0];
      if (!ticket) throw new Error("Missing ticket details");
      await downloadTicketPdf(ticket, qr);
    } catch {
      setError("Could not create the PDF. Try downloading the QR image instead.");
    } finally {
      setBusy(false);
    }
  };

  const isGroup = entry.kind === "group";
  const filename = isGroup
    ? `IHGC-2026-group-ticket-${entry.reference}.png`
    : `IHGC-2026-ticket-${entry.identifier}.png`;

  return (
    <article className="flex flex-col gap-4 border border-gray-200 bg-white p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="mx-auto flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white p-1.5 sm:mx-0">
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt={`QR code for ${entry.name}`} className="h-full w-full" />
        ) : (
          <QrCode className="h-7 w-7 animate-pulse text-gray-300" aria-hidden />
        )}
      </div>

      <div className="min-w-0 flex-1 text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
              isGroup ? "bg-[#EAF9F7] text-[#0E7A6E]" : "bg-[#EEF2FF] text-[#3730A3]"
            }`}
          >
            {isGroup ? <Users className="h-3 w-3" /> : <UserRound className="h-3 w-3" />}
            {isGroup ? "Group" : "Individual"}
          </span>
          <span className="font-mono text-[11px] font-semibold text-gray-500">{entry.reference}</span>
        </div>

        <h3 className="mt-2 truncate text-sm font-extrabold text-[#111320] sm:text-base">
          {entry.name}
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">
          <span className="font-semibold text-[#0E7A6E]">{entry.identifier}</span> · {entry.note}
        </p>

        <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
          {qr && (
            <a
              href={qr}
              download={filename}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 py-2 text-[11px] font-semibold text-[#0E1020] transition-colors hover:border-[#0E7A6E] hover:bg-[#F5FBFA]"
            >
              <Download className="h-3.5 w-3.5" />
              Download QR
            </a>
          )}
          <button
            type="button"
            onClick={downloadPdf}
            disabled={!qr || busy}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0E1020] px-3.5 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-[#1A1D36] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {busy ? "Preparing…" : "Download Ticket PDF"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-2 text-[11px] text-red-600">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}

function RepairOrderDetails({
  order,
  phone,
  onSaved,
}: {
  order: LookupOrder;
  phone: string;
  onSaved: (reference: string, data: LookupResponse) => void;
}) {
  const prefill = order.prefill || {};
  const isGroup = order.isGroup;
  const [name, setName] = useState(prefill.name || "");
  const [contactPhone, setContactPhone] = useState(prefill.phone || phone);
  const [email, setEmail] = useState(prefill.email || "");
  const [country, setCountry] = useState(prefill.country || "Nigeria");
  const [stateName, setStateName] = useState(prefill.state || "");
  const [chapterZone, setChapterZone] = useState(prefill.chapterZone || "");
  const [attendanceMode, setAttendanceMode] = useState<"physically" | "online" | "not_sure">(
    prefill.attendanceMode || "not_sure"
  );
  const [gender, setGender] = useState<"male" | "female" | "">(prefill.gender || "");
  const [firstTime, setFirstTime] = useState(!!prefill.firstTime);
  const [isMinor, setIsMinor] = useState(!!prefill.isMinor);
  const [guardianName, setGuardianName] = useState(prefill.guardianName || "");
  const [guardianPhone, setGuardianPhone] = useState(prefill.guardianPhone || "");
  const [groupName, setGroupName] = useState(prefill.groupName || "");
  const [leaderName, setLeaderName] = useState(prefill.leaderName || "");
  const [leaderPhone, setLeaderPhone] = useState(prefill.leaderPhone || "");
  const [leaderEmail, setLeaderEmail] = useState(prefill.leaderEmail || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}/api/tickets/recover-details`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reference: order.reference,
          lookupPhone: phone,
          phone: contactPhone,
          name,
          email,
          country,
          state: stateName,
          chapterZone,
          attendanceMode,
          gender: isGroup ? null : gender || null,
          firstTime,
          isMinor: isGroup ? false : isMinor,
          guardianName: isGroup || !isMinor ? null : guardianName,
          guardianPhone: isGroup || !isMinor ? null : guardianPhone,
          groupName: isGroup ? groupName : null,
          leaderName: isGroup ? leaderName : null,
          leaderPhone: isGroup ? leaderPhone : null,
          leaderEmail: isGroup ? leaderEmail : null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not save these details.");
      onSaved(order.reference, data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save these details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#92400E]">Complete your ticket details</p>
          <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
            Payment is confirmed for <span className="font-mono font-semibold">{order.reference}</span>. Add the
            missing details below so the QR code and attendance records are accurate.
          </p>
        </div>
        {isGroup && (
          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#0E7A6E]">
            {prefill.totalSeats || order.participantCount} paid seats
          </span>
        )}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-semibold text-gray-600">
          Full name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            autoComplete="name"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Phone
          <input
            type="tel"
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
            required
            autoComplete="tel"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Email (optional)
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Country
          <input
            value={country}
            onChange={(event) => setCountry(event.target.value)}
            required
            autoComplete="country-name"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          State {country.trim().toLowerCase() === "nigeria" ? "" : "(optional)"}
          <input
            value={stateName}
            onChange={(event) => setStateName(event.target.value)}
            required={country.trim().toLowerCase() === "nigeria"}
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Attendance
          <select
            value={attendanceMode}
            onChange={(event) =>
              setAttendanceMode(event.target.value as "physically" | "online" | "not_sure")
            }
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          >
            <option value="physically">Physical</option>
            <option value="online">Online</option>
            <option value="not_sure">Not sure</option>
          </select>
        </label>

        {!isGroup && (
          <>
            <label className="text-[11px] font-semibold text-gray-600">
              Gender
              <select
                value={gender}
                onChange={(event) => setGender(event.target.value as "male" | "female" | "")}
                required
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              >
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Chapter / zone (optional)
              <input
                value={chapterZone}
                onChange={(event) => setChapterZone(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
              <input type="checkbox" checked={firstTime} onChange={(event) => setFirstTime(event.target.checked)} />
              First time attending
            </label>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
              <input type="checkbox" checked={isMinor} onChange={(event) => setIsMinor(event.target.checked)} />
              Minor / child
            </label>
            {isMinor && (
              <>
                <label className="text-[11px] font-semibold text-gray-600">
                  Guardian name
                  <input
                    value={guardianName}
                    onChange={(event) => setGuardianName(event.target.value)}
                    required
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
                  />
                </label>
                <label className="text-[11px] font-semibold text-gray-600">
                  Guardian phone
                  <input
                    type="tel"
                    value={guardianPhone}
                    onChange={(event) => setGuardianPhone(event.target.value)}
                    required
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
                  />
                </label>
              </>
            )}
          </>
        )}

        {isGroup && (
          <>
            <label className="text-[11px] font-semibold text-gray-600">
              Group / chapter / zone name
              <input
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
                required
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Group leader name
              <input
                value={leaderName}
                onChange={(event) => setLeaderName(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Group leader phone
              <input
                type="tel"
                value={leaderPhone}
                onChange={(event) => setLeaderPhone(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Group leader email (optional)
              <input
                type="email"
                value={leaderEmail}
                onChange={(event) => setLeaderEmail(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={saving}
        className="mt-3 inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#0E1020] px-4 text-xs font-semibold text-white disabled:opacity-50"
      >
        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {saving ? "Saving..." : "Save details"}
      </button>
    </form>
  );
}

/** Ticket-desk widget: list every paid QR tied to a phone number. */
export function TicketLookup() {
  const [phone, setPhone] = useState("+234 ");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<LookupTicket[] | null>(null);
  const [orders, setOrders] = useState<LookupOrder[]>([]);
  const [searchedPhone, setSearchedPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setResults(null);
    setOrders([]);
    setSearchedPhone(phone.trim());

    try {
      const response = await fetch(`${API_BASE}/api/tickets/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data: LookupResponse = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { error?: string }).error || "Could not look up tickets right now.");
      setResults(Array.isArray(data.tickets) ? data.tickets : []);
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not look up tickets right now.");
    } finally {
      setLoading(false);
    }
  };

  const applyRepair = (reference: string, data: LookupResponse) => {
    const repairedOrder = Array.isArray(data.orders) ? data.orders[0] : undefined;
    const repairedTickets = Array.isArray(data.tickets) ? data.tickets : [];
    setOrders((previous) =>
      previous.map((order) =>
        order.reference === reference && repairedOrder ? repairedOrder : order
      )
    );
    setResults((previous) => [
      ...(previous || []).filter((ticket) => ticket.reference !== reference),
      ...repairedTickets,
    ]);
  };

  const needsDetails = orders.filter((order) => order.needsDetails);

  return (
    <section data-scene="sea" data-enter className="cv-auto relative overflow-hidden py-12 lg:py-16">
      <div className="px-[3px] sm:px-8 lg:px-8 xl:px-10">
        <div className="landing-card mx-auto max-w-3xl px-6 py-8 sm:px-10 sm:py-10">
          <div className="text-center">
            <span aria-hidden className="mx-auto mb-5 block h-px w-12 bg-[#0E7A6E]" />
            <RevealText
              as="h2"
              text="Find My Tickets"
              className="text-3xl font-bold leading-[1.1] tracking-tight text-[#0E1020] sm:text-4xl lg:text-[40px]"
              speed={14}
            />
            <RevealText
              as="p"
              text="Enter the phone number you registered with to download every QR code tied to it — individual tickets and group passes alike."
              className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#4B5563] lg:text-base"
              speed={9}
            />
          </div>

          <form onSubmit={submit} className="mt-7 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+234 801 234 5678"
                aria-label="Registered phone number"
                className="w-full rounded-full border border-gray-200 bg-[#F9FAFB] py-3 pl-10 pr-4 text-sm text-[#111320] outline-none transition-colors placeholder:text-gray-400 focus:border-[#1FA396] focus:bg-white focus:ring-2 focus:ring-[#8EE3D6]/40"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !phone.trim()}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0E1020] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1A1D36] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
              {loading ? "Searching…" : "Find My QR Codes"}
            </button>
          </form>

          {error && (
            <p role="alert" className="mt-4 flex items-center justify-center gap-1.5 text-xs text-red-600">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </p>
          )}

          {results !== null && (
            <div className="mt-7">
              <p className="text-center text-xs font-semibold text-gray-500">
                {results.length > 0
                  ? `${results.length} QR code${results.length === 1 ? "" : "s"} found for ${searchedPhone}`
                  : needsDetails.length > 0
                    ? `Paid registration found for ${searchedPhone}. Complete the details below to get the QR code.`
                    : `No paid tickets found for ${searchedPhone}.`}
              </p>

              {needsDetails.length > 0 && (
                <div className="mt-4 space-y-3">
                  {needsDetails.map((order) => (
                    <RepairOrderDetails
                      key={order.reference}
                      order={order}
                      phone={searchedPhone}
                      onSaved={applyRepair}
                    />
                  ))}
                </div>
              )}

              {results.length > 0 && (
                <div className="mt-4 space-y-3">
                  {results.map((entry) => (
                    <TicketResult key={`${entry.kind}-${entry.id}`} entry={entry} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
