import type { Metadata } from "next";
import { FaqAccordion } from "@/components/marketing/faq-accordion";
import { Header } from "@/components/marketing/header";
import { Footer } from "@/components/marketing/footer";

export const metadata: Metadata = {
  title: "FAQ | IHGC 2026",
  description:
    "Frequently asked questions about IHGC 2026 registration, fees, tickets, and Kwali Campground arrival.",
};

export default function FaqPage() {
  return (
    <div className="relative isolate min-h-screen bg-white pt-28 pb-20 sm:pt-36 sm:pb-28">
      <Header />

      <section className="bg-[#0E1020] text-white py-16 sm:py-20 text-center space-y-4">
        <div className="max-w-[1240px] mx-auto px-6 sm:px-8">
          <span className="text-xs font-bold uppercase tracking-widest text-[#8EE3D6]">
            Frequently Asked Questions
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight mt-1">
            Questions & Answers
          </h1>
          <p className="text-gray-300 max-w-xl mx-auto text-sm sm:text-base">
            Find confirmed information about registration, event dates, and tickets.
          </p>
        </div>
      </section>

      <section className="py-16 sm:py-24 bg-[#FAFAFA] flex-1">
        <div className="max-w-[840px] mx-auto px-6 sm:px-8 space-y-4">
          {faqs.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div
                key={index}
                className="bg-white rounded-[16px] border border-gray-200/80 overflow-hidden shadow-2xs transition-all"
              >
                <button
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  className="w-full p-5 sm:p-6 text-left flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:bg-gray-50"
                  aria-expanded={isOpen}
                >
                  <span className="font-bold text-[#111320] text-sm sm:text-base leading-snug">
                    {faq.q}
                  </span>
                  <div
                    className={`w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 bg-[#EAF9F7] text-[#0E7A6E]" : "text-gray-500"
                    }`}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </button>

                {isOpen && (
                  <div className="px-5 sm:px-6 pb-6 pt-1 text-sm text-[#6B7280] leading-relaxed border-t border-gray-100">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}

          <div className="bg-[#EAF9F7] rounded-[20px] p-6 sm:p-8 border border-[#CDEFEA] text-center space-y-3 mt-10">
            <h3 className="text-base font-bold text-[#0E1020]">
              Still have a question not answered here?
            </h3>
            <p className="text-xs sm:text-sm text-[#0E7A6E]">
              Our conference registration helpline is available via phone and WhatsApp.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <a
                href={SITE_CONFIG.contact.phoneTel}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0E1020] text-white font-semibold text-xs hover:bg-[#1A1D36] transition-colors"
              >
                <Phone className="w-3.5 h-3.5 text-[#8EE3D6]" />
                <span>Call {SITE_CONFIG.contact.phone}</span>
              </a>
              <a
                href={SITE_CONFIG.contact.whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#8EE3D6] text-[#0E1020] font-semibold text-xs hover:bg-[#7BD4C7] transition-colors"
              >
                <span>WhatsApp Helpline</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
