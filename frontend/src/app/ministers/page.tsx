import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { MINISTERS, CONFERENCE_INFO } from "@/data/conference";
import { Header } from "@/components/marketing/header";
import { Footer } from "@/components/marketing/footer";

export const metadata: Metadata = {
  title: "Featured Ministers | IHGC 2026",
  description:
    "Meet Pastor Paul Rika and Evang. Linda Paul Rika, the featured ministers of International Holiness General Conference 2026.",
};

export default function MinistersPage() {
  return (
    <div className="relative isolate min-h-screen bg-white pt-28 pb-20 sm:pt-36 sm:pb-28">
      <Header />
      <div aria-hidden="true" className="bg-ticks pointer-events-none absolute inset-x-0 top-0 h-[420px] -z-10" />
      <div
        aria-hidden="true"
        className="glow absolute -top-[340px] left-1/2 -z-10 h-[720px] w-[1400px] -translate-x-1/2 [--glow-strength:0.22]"
      />

      <section className="bg-[#0E1020] text-white py-16 sm:py-20 text-center space-y-4">
        <div className="max-w-[1240px] mx-auto px-6 sm:px-8">
          <span className="text-xs font-bold uppercase tracking-widest text-[#8EE3D6]">
            Servants of God
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight mt-1">
            Featured Ministers
          </h1>
          <p className="text-gray-300 max-w-xl mx-auto text-sm sm:text-base">
            Pastor Paul Rika and Evang. Linda Paul Rika are the featured ministers named for IHGC 2026.
          </p>
        </div>

      <section className="py-16 sm:py-24 bg-[#FAFAFA] flex-1">
        <div className="max-w-[1000px] mx-auto px-6 sm:px-8 space-y-10">
          {SITE_CONFIG.ministersInitial.map((minister) => (
            <MinisterCard
              key={minister.id}
              name={minister.name}
              bio={minister.bio}
              image={minister.listingImage || undefined}
              socials={{
                youtube: SITE_CONFIG.socials.youtube,
                facebook: SITE_CONFIG.socials.facebook,
                x: SITE_CONFIG.socials.x,
              }}
            />
          ))}
        </div>

        <div className="card p-6 sm:p-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-card text-[#111827]">Join us at Holiness Campground, Kwali</h2>
            <p className="mt-1 text-sm text-[#4b5563]">
              {CONFERENCE_INFO.dates} · {CONFERENCE_INFO.openingDate}
            </p>
          </div>
          <Link href="/register" className="btn btn-primary shrink-0">
            Register Now
          </Link>
        </div>
      </div>
      <Footer />
    </div>
  );
}
