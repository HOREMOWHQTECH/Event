import { cookies } from "next/headers";
import { Search, Ticket } from "lucide-react";

export const dynamic = "force-dynamic";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");

type TicketLookupData = {
  order: {
    id: string;
    reference: string;
    status: string;
    isGroup: boolean;
    totalMinor: number;
    currency: string;
  };
  participants: Array<{
    id: string;
    refCode: string;
    name: string;
    chapterZone?: string | null;
    status: string;
    qrToken: string;
  }>;
  group: {
    id: string;
    managementToken: string;
    totalSeats: number;
    claimedSeats: number;
    qrToken: string;
  } | null;
};

export default async function AdminTicketLookupPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  const params = await searchParams;
  const referenceParam = Array.isArray(params.reference) ? params.reference[0] : params.reference;
  const reference = (referenceParam || "").trim();

  let data: TicketLookupData | null = null;
  let error: string | null = null;

  if (reference) {
    const cookieStore = await cookies();
    const token = cookieStore.get("staff_token")?.value;

    if (!token) {
      error = "Your session has expired. Please log in again.";
    } else {
      try {
        const res = await fetch(
          `${API_BASE}/api/admin/tickets/${encodeURIComponent(reference)}`,
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const payload = await res.json().catch(() => ({}));

        if (res.status === 401 || res.status === 403) {
          error = "Your session has expired. Please log in again.";
        } else if (res.status === 404) {
          error = "No paid order or ticket was found for that reference.";
        } else if (!res.ok) {
          error = payload.error || `Lookup failed (${res.status}).`;
        } else {
          data = payload as TicketLookupData;
        }
      } catch (err) {
        console.error("[admin/tickets] Failed to fetch:", err);
        error = "Could not reach the ticket service. Try again.";
      }
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-[#111320] tracking-tight">Ticket Lookup</h1>
        <p className="text-xs text-gray-500 mt-0.5">
          Find a paid order by order reference, ticket reference, or payment provider reference.
        </p>
      </div>

      <form
        method="get"
        className="rounded-[20px] border border-gray-200 bg-white p-4 shadow-2xs sm:p-5"
      >
        <label htmlFor="reference" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-500">
          Reference
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              id="reference"
              name="reference"
              defaultValue={reference}
              autoComplete="off"
              autoCapitalize="characters"
              placeholder="HGC-XXXXXX"
              className="h-11 w-full rounded-xl border border-gray-200 bg-white pl-9 pr-3 text-sm font-medium text-[#111320] outline-none transition focus:border-[#0E7A6E] focus:ring-2 focus:ring-[#0E7A6E]/20"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#0E7A6E] px-5 text-sm font-bold text-white transition hover:bg-[#0B655B] active:scale-[0.99]"
          >
            <Ticket className="h-4 w-4" />
            Look up
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-[20px] border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-4">
          <div className="rounded-[20px] border border-gray-200 bg-white p-5 shadow-2xs">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  {data.order.isGroup ? "Group order" : "Individual order"}
                </div>
                <div className="mt-1 font-mono text-xl font-black text-[#0E1020]">
                  {data.order.reference}
                </div>
                <div className="mt-1 text-xs text-gray-500">
                  {data.participants.length} ticket{data.participants.length === 1 ? "" : "s"}
                  {data.group ? ` of ${data.group.totalSeats} group seats` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                  {data.order.status}
                </span>
                <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-bold text-gray-600">
                  {data.order.currency} {(data.order.totalMinor / 100).toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-[20px] border border-gray-200 bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-600">
                <thead className="border-b border-gray-100 bg-gray-50 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-5 py-3.5">Ticket Ref</th>
                    <th className="px-5 py-3.5">Name</th>
                    <th className="px-5 py-3.5">Chapter / Zone</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5">QR Token</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.participants.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-10 text-center text-gray-400">
                        Paid order has no participant records yet. Use Payments recovery to repair it.
                      </td>
                    </tr>
                  ) : (
                    data.participants.map((participant) => (
                      <tr key={participant.id} className="align-top hover:bg-gray-50/80">
                        <td className="px-5 py-3.5 font-mono font-bold text-[#0E7A6E]">
                          {participant.refCode}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-[#111320]">
                          {participant.name}
                        </td>
                        <td className="px-5 py-3.5 text-gray-500">
                          {participant.chapterZone || "—"}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              participant.status === "checked_in"
                                ? "bg-blue-50 text-blue-700"
                                : participant.status === "confirmed"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-gray-100 text-gray-600"
                            }`}
                          >
                            {participant.status}
                          </span>
                        </td>
                        <td className="max-w-[280px] px-5 py-3.5">
                          <code className="block break-all font-mono text-[10px] leading-relaxed text-gray-500">
                            {participant.qrToken}
                          </code>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {data.group && (
            <div className="rounded-[20px] border border-gray-200 bg-white p-5 shadow-2xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Group QR
              </div>
              <div className="mt-1 text-xs text-gray-500">
                {data.group.claimedSeats} of {data.group.totalSeats} seats claimed
              </div>
              <code className="mt-3 block break-all rounded-xl bg-gray-50 px-3 py-2 font-mono text-[10px] leading-relaxed text-gray-600">
                {data.group.qrToken}
              </code>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
