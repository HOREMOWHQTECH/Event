import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { Download, Calendar, MapPin, Ticket, ArrowRight } from "lucide-react";
import { CONFERENCE_INFO } from "@/data/conference";
import { Header } from "@/components/marketing/header";
import { Footer } from "@/components/marketing/footer";

export const metadata: Metadata = {
  title: "IHC26 Conference Overview | IHGC 2026",
  description:
    "Conference facts for International Holiness General Conference 2026: dates, venue, theme, registration fee, and official flyer.",
};

export default function ConferencePage() {
  return (
    <div className="relative isolate min-h-screen bg-white pt-28 pb-20 sm:pt-36 sm:pb-28">
      <Header />
      <div aria-hidden="true" className="bg-ticks pointer-events-none absolute inset-x-0 top-0 h-[420px] -z-10" />
      <div
        aria-hidden="true"
        className="glow absolute -top-[340px] left-1/2 -z-10 h-[720px] w-[1400px] -translate-x-1/2 [--glow-strength:0.22]"
      />

      <section className="bg-[#0E1020] text-white py-16 sm:py-20 relative overflow-hidden">
        <div className="max-w-[1240px] mx-auto px-6 sm:px-8 text-center space-y-4">
          <span className="text-xs font-bold uppercase tracking-widest text-[#8EE3D6]">
            Conference Facts
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            International Holiness General Conference 2026
          </h1>
          <p className="text-lg text-gray-300 max-w-2xl mx-auto">
            Theme: <strong className="text-[#8EE3D6]">&ldquo;{SITE_CONFIG.theme}&rdquo;</strong>
          </p>
        </div>
      </section>

      <section className="py-16 sm:py-24 bg-white">
        <div className="max-w-[1000px] mx-auto px-6 sm:px-8 space-y-16">
          
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="bg-[#F8FAFC] rounded-[18px] p-6 border border-gray-100 flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#EAF9F7] text-[#0E7A6E] flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-gray-500 font-semibold uppercase tracking-wider">Dates</div>
                <div className="text-base font-bold text-[#111320] mt-0.5">8 – 11 Dec 2026</div>
                <div className="text-xs text-gray-500">Opening: Tuesday at 4:00 PM WAT</div>
              </div>
            </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="card bg-white p-6 sm:p-8 space-y-3">
            <Calendar className="h-5 w-5 text-[#0e7a6e]" />
            <h2 className="text-lg font-medium text-[#111827]">Dates &amp; Opening</h2>
            <p className="text-base text-[#0e7a6e] font-medium">{CONFERENCE_INFO.dates}</p>
            <p className="text-sm text-[#4b5563]">Opening: {CONFERENCE_INFO.openingDate}</p>
          </div>

          <div className="bg-[#F8FAFC] rounded-[24px] border border-gray-100 overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2">
              <Parallax speed={0.15} className="relative aspect-[3/4] lg:aspect-auto lg:min-h-[560px] bg-[#0E1020]">
                <Image
                  src="/images/conference_flyer.png"
                  alt="Official flyer for the International Holiness General Conference 2026 — Man and Satan in Contention Against the Holy God, 8–11 December 2026, Holiness Campground, Kwali, Abuja"
                  fill
                  className="object-contain"
                  quality={95}
                  sizes="(max-width: 1024px) 100vw, 50vw"
                />
              </Parallax>
              <div className="p-8 sm:p-12 flex flex-col justify-center space-y-6">
                <span className="text-xs font-bold uppercase tracking-widest text-[#0E7A6E]">
                  Official Flyer
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#111320] tracking-tight">
                  International Holiness General Conference 2026
                </h2>
                <p className="text-sm text-[#6B7280] leading-relaxed">
                  &ldquo;{SITE_CONFIG.theme}&rdquo; — 8 to 11 December 2026 at Holiness Campground, behind FGC, Kwali, Abuja.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href="/images/conference_flyer.png"
                    download="IHGC-2026-Flyer.png"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0E1020] text-white font-bold text-sm hover:bg-[#1A1D36] transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#8EE3D6]" />
                    Download Flyer
                  </a>
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-[#0E1020] text-[#0E1020] font-bold text-sm hover:bg-[#0E1020] hover:text-white transition-colors"
                  >
                    Register Now
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <div className="card bg-white p-6 sm:p-8 space-y-3">
            <Ticket className="h-5 w-5 text-[#0e7a6e]" />
            <h2 className="text-lg font-medium text-[#111827]">Registration</h2>
            <p className="text-base text-[#0e7a6e] font-medium">₦5,000 / $20 / €20 / £20</p>
            <p className="text-sm text-[#4b5563]">Flat rate for every participant</p>
          </div>
        </div>

          <div className="bg-[#F8FAFC] rounded-[24px] border border-gray-100 overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2">
              <div className="relative aspect-[3/4] lg:aspect-auto lg:min-h-[500px] bg-[#0E1020] p-4 flex items-center justify-center">
                <div className="relative w-full h-full max-h-[480px]">
                  <Image
                    src="/images/conference_programme.jpeg"
                    alt="Official Conference Programme Timetable for IHGC 2026"
                    fill
                    className="object-contain"
                    sizes="(max-width: 1024px) 100vw, 50vw"
                  />
                </div>
              </div>
              <div className="p-8 sm:p-12 flex flex-col justify-center space-y-6">
                <span className="text-xs font-bold uppercase tracking-widest text-[#0E7A6E]">
                  Official Timetable
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#111320] tracking-tight">
                  Conference Programme & Daily Schedule
                </h2>
                <p className="text-sm text-[#6B7280] leading-relaxed">
                  The complete 4-day timetable includes Morning Warfare, Morning Message, Expository Teachings, Afternoon Varieties, Book Reviews, Prayer Sessions, and Revival Messages.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href="/images/conference_programme.jpeg"
                    download="IHGC-2026-Programme-Schedule.jpeg"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0E1020] text-white font-bold text-sm hover:bg-[#1A1D36] transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#8EE3D6]" />
                    Download Timetable Image
                  </a>
                  <Link
                    href="/programme"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-[#0E1020] text-[#0E1020] font-bold text-sm hover:bg-[#0E1020] hover:text-white transition-colors"
                  >
                    View Interactive Schedule
                  </Link>
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-center p-6 sm:p-10">
            <Image
              src={CONFERENCE_INFO.assets.flyer}
              alt="Official IHGC 2026 Conference Flyer"
              width={360}
              height={500}
              className="max-w-[360px] w-full rounded-2xl border border-[#d1d5db] shadow-lg"
            />
          </div>
        </div>

          <div className="bg-[#EAF9F7] border border-[#CDEFEA] rounded-[20px] p-6 sm:p-8 space-y-3">
            <h3 className="text-lg font-bold text-[#0E1020]">
              Important Planning Notice for Participants
            </p>
            <h2 className="h-card text-[#111827]">{CONFERENCE_INFO.lodgingNotice}</h2>
            <p className="text-sm text-[#4b5563]">
              {CONFERENCE_INFO.feeBreakdown} The organizers have not provided lodging or meal
              details.
            </p>
          </div>

          <div className="text-center pt-4">
            <Link
              href="/camp-info"
              className="link-arrow text-sm font-medium text-[#111827]"
            >
              <span>Read Camp Info &amp; Lodging Advisory</span>
              <ArrowRight className="h-4 w-4 text-[#0e7a6e]" />
            </Link>
            <Link href="/programme" className="btn btn-outline !min-h-[44px]">
              View Programme
            </Link>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
