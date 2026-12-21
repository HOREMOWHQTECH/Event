"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, X, ArrowRight } from "lucide-react";
import { CONFERENCE_INFO } from "@/data/conference";

const PRIMARY_LINKS = [
  { label: "Home", href: "/" },
  { label: "About", href: "/about" },
  { label: "IHC26", href: "/conference" },
  { label: "Programme", href: "/programme" },
  { label: "Ministers", href: "/ministers" },
  { label: "Find My Tickets", href: "/find-my-tickets" },
];

const MORE_LINKS = [
  { label: "Camp Information", href: "/camp-info" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
];

const ALL_LINKS = [
  { label: "Home", href: "/" },
  { label: "About", href: "/about" },
  { label: "IHC26", href: "/conference" },
  { label: "Programme", href: "/programme" },
  { label: "Ministers", href: "/ministers" },
  { label: "Camp Information", href: "/camp-info" },
  { label: "Find My Tickets", href: "/find-my-tickets" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
];

export function Header() {
  const pathname = usePathname();
  const isRegisterPage = pathname?.startsWith("/register") ?? false;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSocialBar, setShowSocialBar] = useState(true);
  const lastScrollY = useRef(0);

  const navLinks = [
    { label: "Home", href: "/" },
    { label: "About", href: "/about" },
    { label: "IHGC 2026", href: "/conference" },
    { label: "Programme", href: "/programme" },
    { label: "Ministers", href: "/ministers" },
    { label: "Camp Info", href: "/camp-info" },
    { label: "Find My Tickets", href: "/find-my-tickets" },
    { label: "Recover Ticket", href: "/ticket/resend" },
    { label: "FAQ", href: "/faq" },
    { label: "Contact", href: "/contact" },
  ];

  // Hide the social bar on scroll-down, show it on scroll-up. Reading scroll
  // in a rAF and keeping the previous value in a ref means no React render (and
  // no listener churn) on every scroll event.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const isMoreActive = MORE_LINKS.some((item) => item.href === pathname);

  return (
    <>
      <header className="sticky top-0 z-50 w-full bg-white border-b border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] h-15">
        <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-6 grid grid-cols-[auto_1fr_auto] items-center gap-4">
          
          <div className="flex items-center">
            <Link
              href="/"
              aria-label="HOREMOW International Holiness General Conference 2026 Home"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap"
            >
              <Image
                src={SITE_CONFIG.logo.src}
                alt={SITE_CONFIG.logo.alt}
                width={SITE_CONFIG.logo.width}
                height={SITE_CONFIG.logo.height}
                className="h-8 sm:h-9 w-auto object-contain"
                style={{ width: "auto" }}
                priority
              />
              <span className="font-heading text-[15px] sm:text-base font-semibold leading-none tracking-tight text-[#0E1020]">
                HOREMOW · IHGC 2026
              </span>
            </Link>
          </div>

          <nav aria-label="Main navigation" className="hidden lg:flex items-center justify-center gap-3 xl:gap-5">
            {navLinks.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative whitespace-nowrap text-[11px] xl:text-xs font-semibold transition-colors ${
                    active ? "text-[#0E1020]" : "text-gray-600 hover:text-[#0E1020]"
                  }`}
                >
                  {link.label}
                  {active && (
                    <span className="absolute -bottom-1.5 left-0 right-0 h-0.5 rounded-full bg-[#8EE3D6]" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="-mr-1 flex shrink-0 items-center justify-self-end gap-2 sm:mr-0 sm:gap-3">
            <a
              href={SITE_CONFIG.contact.phoneTel}
              aria-label={`Call ${SITE_CONFIG.contact.phone}`}
              className="w-9 h-9 rounded-full bg-gray-100 hover:bg-[#CDEFEA] hover:text-[#0E1020] text-gray-600 flex items-center justify-center transition-colors"
              title={SITE_CONFIG.contact.phone}
            >
              <Phone className="w-4 h-4" strokeWidth={1.5} />
            </a>

            <Link
              href="/register"
              className="hidden md:inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-[#8EE3D6] text-[#0E1020] font-semibold text-xs tracking-wide hover:bg-[#7BD4C7] transition-colors ml-1"
            >
              Register Now
            </Link>

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

        {mobileMenuOpen && (
          <div data-lenis-prevent className="md:hidden fixed inset-x-0 top-15 bottom-0 bg-white z-40 p-6 flex flex-col justify-between overflow-y-auto animate-in slide-in-from-top-2 duration-200">
            <nav className="flex flex-col space-y-4">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center justify-between rounded-xl px-4 py-3.5 text-[16px] transition-colors ${
                    active
                      ? "bg-[#eaf5f3] text-[#0e7a6e] font-medium"
                      : "text-[#1f2937] hover:bg-[#f3f4f6]"
                  }`}
                >
                  <span>{link.label}</span>
                  <ArrowRight className="h-4 w-4 text-[#9ca3af]" />
                </Link>
              );
            })}

            <div className="mt-4 border-t border-[#e5e7eb] pt-4 grid gap-2.5">
              <Link
                href="/register"
                onClick={() => setMobileOpen(false)}
                className="btn btn-primary w-full"
              >
                Register Now
              </Link>
              <Link
                href="/find-my-tickets"
                onClick={() => setMobileOpen(false)}
                className="btn btn-outline w-full"
              >
                Find My Tickets
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Social bar: hidden on /register, while the drawer is open, and over the hero. */}
      {!isRegisterPage && !mobileMenuOpen && (
      <div
        className={`lg:hidden fixed bottom-2 left-1/2 -translate-x-1/2 z-50 transition-transform duration-300 ${
          showSocialBar ? "translate-y-0 opacity-100" : "translate-y-24 opacity-0"
        }`}
      >
        <div className="flex items-center gap-2 rounded-full bg-white/90 backdrop-blur-md px-3 py-2 shadow-[0_8px_30px_rgb(0,0,0,0.12)] border border-gray-100">
          {socials.map((social) => (
            <a
              key={social.label}
              href={social.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={social.label}
              className="w-9 h-9 rounded-full bg-gray-50 hover:bg-[#CDEFEA] hover:text-[#0E1020] text-gray-600 flex items-center justify-center transition-colors"
            >
              {social.icon}
            </a>
          ))}
          <div className="w-px h-6 bg-gray-200 mx-1" />
          <button
            onClick={handleShare}
            aria-label="Share"
            className="w-9 h-9 rounded-full bg-gray-50 hover:bg-[#CDEFEA] hover:text-[#0E1020] text-gray-600 flex items-center justify-center transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}
    </header>
  );
}
