"use client";

import { useState } from "react";

type Ticket = { id: string; name: string; refCode: string; qrToken: string };
type Prefill = {
  registrationType?: "individual" | "group";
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
type Result = {
  status?: string;
  reference?: string;
  tickets?: { participants?: Ticket[]; group?: any; order?: any } | null;
  needsDetails?: boolean;
  prefill?: Prefill;
  error?: string;
};

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");

export function RecoverPaymentForm({ token }: { token: string }) {
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    setShowDetails(false);
    try {
      const res = await fetch(`${API_BASE}/api/admin/payments/recover`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reference: reference.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Recovery failed (${res.status})`);
      setResult(data);
      setShowDetails(!!data.needsDetails);
    } catch (err: any) {
      setError(err?.message || "Recovery failed");
    } finally {
      setLoading(false);
    }
  };

  const tickets = result?.tickets?.participants || [];
  const group = result?.tickets?.group;

  return (
    <div className="rounded-[20px] border border-gray-200 bg-white p-4 shadow-2xs sm:p-5">
      <h2 className="text-sm font-bold text-[#111320]">Recover Paid Reference</h2>
      <p className="mt-1 text-[11px] text-gray-500">
        Verify a Paystack/Flutterwave reference, save missing paid records to DB, and return QR ticket data.
      </p>
      <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="Payment reference (e.g. HGC-XXXXXX)"
          className="h-10 min-w-0 flex-1 rounded-lg border border-gray-200 px-3 text-xs outline-none focus:border-[#0E7A6E]"
        />
        <button
          type="submit"
          disabled={loading || !reference.trim()}
          className="h-10 rounded-lg bg-[#0E1020] px-4 text-xs font-semibold text-white disabled:opacity-50"
        >
          {loading ? "Verifying..." : "Verify & Recover"}
        </button>
      </form>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      {result && (
        <div className="mt-3 rounded-lg border border-gray-100 bg-gray-50 p-3 text-xs text-gray-700">
          <div>Status: <span className="font-semibold">{result.status || "unknown"}</span></div>
          <div>Reference: <span className="font-mono">{result.reference}</span></div>
          {group?.qrToken && <div className="mt-1">Group QR token: <span className="font-mono break-all">{group.qrToken}</span></div>}
          {tickets.length > 0 && (
            <div className="mt-2 space-y-1">
              {tickets.map((t) => (
                <div key={t.id} className="rounded border border-gray-200 bg-white p-2">
                  <div className="font-semibold">{t.name} <span className="font-mono text-[10px] text-gray-500">{t.refCode}</span></div>
                  <div className="break-all font-mono text-[10px] text-gray-500">{t.qrToken}</div>
                </div>
              ))}
            </div>
          )}
          {result.status === "paid" && !group?.qrToken && tickets.length === 0 && (
            <p className="mt-2 text-amber-700">Paid but no ticket payload returned (check reference ownership/access).</p>
          )}
        </div>
      )}

      {result?.status === "paid" && !showDetails && (
        <button
          type="button"
          onClick={() => setShowDetails(true)}
          className="mt-3 h-9 rounded-lg border border-[#0E7A6E] px-4 text-xs font-semibold text-[#0E7A6E]"
        >
          {result.needsDetails ? "Complete missing details" : "Edit registration details"}
        </button>
      )}

      {result?.status === "paid" && showDetails && (
        <RepairDetailsForm
          result={result}
          token={token}
          onCancel={() => setShowDetails(false)}
          onSaved={(data) => {
            setResult(data);
            setShowDetails(false);
          }}
        />
      )}
    </div>
  );
}

function RepairDetailsForm({
  result,
  token,
  onSaved,
  onCancel,
}: {
  result: Result;
  token: string;
  onSaved: (data: Result) => void;
  onCancel: () => void;
}) {
  const prefill = result.prefill || {};
  const [registrationType, setRegistrationType] = useState<"individual" | "group">(
    prefill.registrationType === "group" ? "group" : "individual"
  );
  const [name, setName] = useState(prefill.name || "");
  const [phone, setPhone] = useState(prefill.phone || "");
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
  const [totalSeats, setTotalSeats] = useState(String(prefill.totalSeats || 2));
  const [leaderName, setLeaderName] = useState(prefill.leaderName || "");
  const [leaderPhone, setLeaderPhone] = useState(prefill.leaderPhone || "");
  const [leaderEmail, setLeaderEmail] = useState(prefill.leaderEmail || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isGroup = registrationType === "group";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/payments/recover-details`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          reference: result.reference,
          details: {
            registrationType,
            name,
            phone,
            email,
            country,
            state: stateName,
            chapterZone,
            attendanceMode,
            gender: gender || null,
            firstTime,
            isMinor: isGroup ? false : isMinor,
            guardianName: isGroup || !isMinor ? null : guardianName,
            guardianPhone: isGroup || !isMinor ? null : guardianPhone,
            groupName: isGroup ? groupName : null,
            totalSeats: isGroup ? Number(totalSeats) : 1,
            leaderName: isGroup ? leaderName : null,
            leaderPhone: isGroup ? leaderPhone : null,
            leaderEmail: isGroup ? leaderEmail : null,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not save details (${res.status})`);
      onSaved(data);
    } catch (err: any) {
      setError(err?.message || "Could not save details");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-[#111320]">Complete registration details</h3>
        <button type="button" onClick={onCancel} className="text-[11px] font-semibold text-gray-500">
          Cancel
        </button>
      </div>
      <p className="mt-1 text-[11px] text-amber-800">
        This payment is confirmed. Fill in the details used for the ticket, then save to repair the records.
      </p>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-semibold text-gray-600">
          Registration type
          <select
            value={registrationType}
            onChange={(e) => setRegistrationType(e.target.value as "individual" | "group")}
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          >
            <option value="individual">Individual</option>
            <option value="group">Group</option>
          </select>
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Full name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Phone
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            placeholder="+234 801 234 5678"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Email (optional)
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Country
          <input
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            required
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          State
          <input
            value={stateName}
            onChange={(e) => setStateName(e.target.value)}
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
          />
        </label>
        <label className="text-[11px] font-semibold text-gray-600">
          Attendance mode
          <select
            value={attendanceMode}
            onChange={(e) => setAttendanceMode(e.target.value as "physically" | "online" | "not_sure")}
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
                onChange={(e) => setGender(e.target.value as "male" | "female" | "")}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              >
                <option value="">Not specified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Chapter / zone (optional)
              <input
                value={chapterZone}
                onChange={(e) => setChapterZone(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
              <input type="checkbox" checked={firstTime} onChange={(e) => setFirstTime(e.target.checked)} />
              First time attending
            </label>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
              <input type="checkbox" checked={isMinor} onChange={(e) => setIsMinor(e.target.checked)} />
              Minor / child
            </label>
            {isMinor && (
              <>
                <label className="text-[11px] font-semibold text-gray-600">
                  Guardian name
                  <input
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    required
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
                  />
                </label>
                <label className="text-[11px] font-semibold text-gray-600">
                  Guardian phone
                  <input
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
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
                onChange={(e) => setGroupName(e.target.value)}
                required
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Total seats paid
              <input
                type="number"
                min={2}
                max={500}
                value={totalSeats}
                onChange={(e) => setTotalSeats(e.target.value)}
                required
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Group leader name
              <input
                value={leaderName}
                onChange={(e) => setLeaderName(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600">
              Group leader phone
              <input
                value={leaderPhone}
                onChange={(e) => setLeaderPhone(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
            <label className="text-[11px] font-semibold text-gray-600 sm:col-span-2">
              Group leader email (optional)
              <input
                type="email"
                value={leaderEmail}
                onChange={(e) => setLeaderEmail(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs outline-none focus:border-[#0E7A6E]"
              />
            </label>
          </>
        )}
      </div>

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="mt-3 h-9 rounded-lg bg-[#0E1020] px-4 text-xs font-semibold text-white disabled:opacity-50"
      >
        {saving ? "Saving..." : "Save and generate ticket"}
      </button>
    </form>
  );
}
