"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Download, Calendar, Clock, MapPin, X } from "lucide-react";
import { CONFERENCE_INFO, PROGRAMME_DAYS } from "@/data/conference";
import { Header } from "@/components/marketing/header";
import { Footer } from "@/components/marketing/footer";

export default function ProgrammePage() {
  const [activeDay, setActiveDay] = useState(PROGRAMME_DAYS[0].date);
  const [posterOpen, setPosterOpen] = useState(false);

  const selectedDay =
    PROGRAMME_DAYS.find((d) => d.date === activeDay) || PROGRAMME_DAYS[0];

  return (
    <div className="relative isolate min-h-screen bg-white pt-28 pb-20 sm:pt-36 sm:pb-28">
      <Header />

      <section className="relative overflow-hidden bg-[#0A101D] text-white py-16 sm:py-24">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-20 -top-20 h-96 w-96 rounded-full bg-[#0E7A6E]/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-20 -bottom-20 h-96 w-96 rounded-full bg-[#8EE3D6]/15 blur-3xl"
        />

        <div className="relative max-w-[1240px] mx-auto px-6 sm:px-8 text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-bold uppercase tracking-widest text-[#8EE3D6]">
            <Sparkles className="w-3.5 h-3.5" />
            Official Conference Timetable
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Conference Programme & Schedule
          </h1>
          <p className="text-gray-300 max-w-2xl mx-auto text-sm sm:text-base leading-relaxed">
            Theme: <strong className="text-white">&ldquo;{SITE_CONFIG.theme}&rdquo;</strong> · 8–11 December 2026 at Holiness Campground, Kwali, Abuja.
          </p>
        </div>

      <main className="py-12 sm:py-20 flex-1">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
          
          <section className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-10 shadow-xl shadow-slate-200/50">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-5 flex flex-col items-center">
                <div
                  onClick={() => setLightboxOpen(true)}
                  className="group relative w-full max-w-[380px] aspect-[1/1.4] rounded-2xl overflow-hidden border border-slate-200 shadow-md cursor-pointer hover:shadow-2xl transition-all duration-300"
                >
                  <Image
                    src="/images/conference_programme.jpeg"
                    alt="Official Conference Programme Timetable for IHGC 2026"
                    fill
                    className="object-contain bg-slate-900 group-hover:scale-[1.02] transition-transform duration-300"
                    priority
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white gap-2">
                    <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                      <Maximize2 className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-xs font-bold tracking-wider uppercase">Click to Enlarge</span>
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-3 text-center">
                  Official Conference Timetable Poster · Click to view full resolution
                </p>
              </div>

              <div className="lg:col-span-7 space-y-6">
                <div>
                  <span className="text-xs font-bold uppercase tracking-widest text-[#0E7A6E]">
                    Complete 4-Day Guide
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                    Official Conference Timetable
                  </h2>
                  <p className="text-slate-600 text-sm sm:text-base leading-relaxed mt-3">
                    The International Holiness General Conference 2026 schedule features morning warfare prayers, expository bible teachings, practical book reviews, and evening revival messages led by Pastor Paul Rika and anointed guest ministers.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-[#0E7A6E] shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Daily Schedule</h4>
                      <p className="text-xs text-slate-600 mt-0.5">Sessions run from 6:45 AM Warfare to 9:00 PM Revival.</p>
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                    <MapPin className="w-5 h-5 text-[#0E7A6E] shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Venue</h4>
                      <p className="text-xs text-slate-600 mt-0.5">Holiness Campground, behind FGC, Kwali, Abuja.</p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href="/images/conference_programme.jpeg"
                    download="IHGC-2026-Programme-Schedule.jpeg"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0A101D] text-white text-sm font-bold shadow-md hover:bg-slate-800 transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#8EE3D6]" />
                    Download Timetable Image
                  </a>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-100 text-slate-800 text-sm font-bold border border-slate-200 hover:bg-slate-200 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4 text-slate-600" />
                    Preview Full Image
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="lg:col-span-7 relative min-h-[320px]">
            <Image
              src={CONFERENCE_INFO.assets.timetable}
              alt="IHGC 2026 Programme Schedule Poster"
              fill
              className="object-cover object-top"
            />
          </div>
        </div>

          <section className="space-y-8">
            <div className="text-center space-y-3">
              <span className="text-xs font-bold uppercase tracking-widest text-[#0E7A6E]">
                Session Breakdown
              </span>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                Daily Programme Schedule
              </h2>
              <p className="text-slate-600 max-w-xl mx-auto text-sm sm:text-base">
                Explore the daily order of events, warfare prayers, teachings, and revival meetings.
              </p>
            </div>

            <div className="flex items-center justify-start sm:justify-center overflow-x-auto gap-2.5 pb-2 scrollbar-none">
              {OFFICIAL_SCHEDULE.map((day) => {
                const isActive = activeDate === day.date;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setActiveDate(day.date)}
                    className={`px-5 py-3 rounded-2xl text-xs sm:text-sm font-bold shrink-0 transition-all ${
                      isActive
                        ? "bg-[#0A101D] text-white shadow-lg shadow-slate-900/15"
                        : "bg-white text-slate-700 border border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-left">
                      <div className="font-extrabold">{day.dayLabel}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

            <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-10 shadow-lg shadow-slate-200/40 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-6 border-b border-slate-100 gap-4">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#0E7A6E]">
                    {selectedDay.dayLabel}
                  </span>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">
                    {selectedDay.theme}
                  </h3>
                </div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 bg-slate-100 px-3.5 py-1.5 rounded-full border border-slate-200 w-fit">
                  <Calendar className="w-3.5 h-3.5 text-[#0E7A6E]" />
                  {selectedDay.sessions.length} Scheduled Sessions
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {selectedDay.sessions.map((session, index) => (
                  <article
                    key={index}
                    className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white hover:border-[#0E7A6E]/40 hover:shadow-md transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full border ${
                            session.badgeColor || "bg-slate-100 text-slate-700 border-slate-200"
                          }`}
                        >
                          {session.category}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {session.time}
                        </span>
                      </div>
                      <h4 className="text-base sm:text-lg font-bold text-slate-900">
                        {session.title}
                      </h4>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section className="bg-gradient-to-r from-[#0A101D] to-[#0E1B2D] text-white rounded-3xl p-8 sm:p-12 text-center space-y-5">
            <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Ready to Attend the International Holiness General Conference?
            </h3>
            <p className="text-gray-300 max-w-xl mx-auto text-sm sm:text-base leading-relaxed">
              Registration is open online for individuals and church groups worldwide. Register now to secure your pass and unique entry barcode.
            </p>
            <ul className="mt-4 divide-y divide-[#f3f4f6]">
              {selectedDay.sessions.map((session) => (
                <li
                  key={`${selectedDay.date}-${session.time}`}
                  className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                >
                  <div className="min-w-0">
                    <span className="text-xs text-[#6b7280]">{session.category}</span>
                    <p className="text-sm font-medium text-[#111827] sm:text-base">
                      {session.title}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs text-[#0e7a6e] tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {session.time}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="card p-6 sm:p-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-card text-[#111827]">Ready to attend IHGC 2026?</h2>
            <p className="mt-1 text-sm text-[#4b5563]">
              Registration is open now — {CONFERENCE_INFO.feeSummary}.
            </p>
          </div>
          <Link href="/register" className="btn btn-primary shrink-0">
            Register Now
          </Link>
        </div>
      </div>

      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="IHGC 2026 Programme Poster"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          onClick={() => setPosterOpen(false)}
        >
          <div className="relative max-w-5xl w-full h-[90vh] flex flex-col bg-[#0A101D] rounded-2xl overflow-hidden border border-white/10">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40">
              <div className="text-white font-bold text-sm sm:text-base flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#8EE3D6]" />
                Official Conference Programme Timetable
              </div>
              <div className="flex items-center gap-3">
                <a
                  href="/images/conference_programme.jpeg"
                  download="IHGC-2026-Programme-Schedule.jpeg"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7A6E] text-white text-xs font-bold hover:bg-[#0B655B] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
                  aria-label="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="relative flex-1 overflow-auto p-4 flex items-center justify-center">
              <div className="relative w-full h-full min-h-[400px]">
                <Image
                  src="/images/conference_programme.jpeg"
                  alt="Official Conference Programme Timetable"
                  fill
                  className="object-contain"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
