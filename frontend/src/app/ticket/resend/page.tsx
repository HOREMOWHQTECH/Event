"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/marketing/header";
import { Footer } from "@/components/marketing/footer";
import { Search, AlertCircle } from "lucide-react";
import { SITE_CONFIG } from "@/config/site";

export default function ResendTicketPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const ref = query.trim();
    if (!ref) {
      setError("Enter your payment reference.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/checkout/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference: ref }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not verify this reference.");

      if (data.status === "paid" && data.tickets) {
        try {
          localStorage.setItem(`ihgc_tickets_${ref}`, JSON.stringify(data.tickets));
          localStorage.setItem("ihgc_last_checkout", JSON.stringify({ reference: ref }));
        } catch {}
        router.push(`/payment/status?ref=${encodeURIComponent(ref)}`);
        return;
      }
      if (data.status === "paid") {
        // Saved/confirmed but ticket bundle not released in this response; status page will retry.
        router.push(`/payment/status?ref=${encodeURIComponent(ref)}`);
        return;
      }
      if (data.status === "pending") {
        throw new Error("Payment is still pending. If you were debited, try again shortly.");
      }
      throw new Error("Payment was not successful for this reference.");
    } catch (err: any) {
      setError(err?.message || "Failed to recover ticket.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F9FAFB]">
      <Header />

      <main className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="max-w-md w-full bg-white rounded-[24px] border border-gray-100 p-8 shadow-sm space-y-6">
          <div className="space-y-1 text-center">
            <h1 className="text-2xl font-bold text-[#111320]">
              Ticket Recovery
            </h1>
            <p className="text-xs text-[#6B7280]">
              Enter your payment/reference code to verify payment and get your QR ticket.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#111320]">
                Payment Reference
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="e.g. HGC-XXXXXX or Paystack reference"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-[8px] bg-[#F3F4F6] border border-transparent focus:border-gray-300 focus:bg-white text-sm focus:outline-none"
                />
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-3 pointer-events-none" />
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-[#0E1020] hover:bg-[#1A1D36] text-white font-bold text-xs tracking-wide transition-all shadow-sm cursor-pointer disabled:opacity-50"
            >
              {loading ? "Verifying Payment..." : "Verify & Get My QR"}
            </button>
          </form>

          <div className="pt-4 border-t border-gray-100 text-center text-xs text-gray-500">
            Still need help? Call or WhatsApp our helpline at{" "}
            <a href={SITE_CONFIG.contact.phoneTel} className="font-semibold text-black underline">
              {SITE_CONFIG.contact.phone}
            </a>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
