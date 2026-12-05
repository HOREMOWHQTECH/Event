"use client";

import { useState } from "react";

type Ticket = { id: string; name: string; refCode: string; qrToken: string };
type Result = { status?: string; reference?: string; tickets?: { participants?: Ticket[]; group?: any; order?: any } | null; error?: string };

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");

export function RecoverPaymentForm({ token }: { token: string }) {
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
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
    </div>
  );
}