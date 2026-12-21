"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import { getLandingPerformance } from "@/lib/landing-performance";

/**
 * Global motion layer mounted once in the root layout.
 *
 * - Publishes the device capability tier as html classes (perf-full/lite/static)
 *   so decorative CSS can opt out on constrained devices.
 * - Runs Lenis smooth scrolling with inertia, synced to anchor navigation.
 * - Everything degrades to native scroll/instant states under
 *   prefers-reduced-motion or the static tier.
 */
export function MotionRoot() {
  useEffect(() => {
    const root = document.documentElement;
    const perf = getLandingPerformance();
    root.dataset.landingPerf = perf.tier;
    root.classList.toggle("perf-full", perf.tier === "full");
    root.classList.toggle("perf-lite", perf.tier === "lite");
    root.classList.toggle("perf-static", perf.tier === "static");

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (perf.tier === "static" || reduce) return;

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
      wheelMultiplier: 1,
    });

    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // Route in-page anchor clicks through Lenis so hash navigation glides
    // instead of jumping.
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement | null)?.closest?.(
        'a[href^="#"]'
      );
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href === "#") return;
      const target = document.querySelector(href);
      if (!target) return;
      event.preventDefault();
      lenis.scrollTo(target as HTMLElement, { offset: -88, duration: 1.4 });
      window.history.replaceState(null, "", href);
    };
    document.addEventListener("click", onClick);

    // Expose for future scroll-driven work (e.g. GSAP ScrollTrigger sync).
    (window as unknown as { __ihgcLenis?: Lenis }).__ihgcLenis = lenis;

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onClick);
      delete (window as unknown as { __ihgcLenis?: Lenis }).__ihgcLenis;
      lenis.destroy();
    };
  }, []);

  return null;
}
