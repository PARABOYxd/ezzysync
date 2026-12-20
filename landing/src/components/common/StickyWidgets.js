"use client";

import React, { useEffect, useState } from "react";
import WhatsAppIcon from "./WhatsAppIcon";
import { waLink, WA_DEMO_TEXT } from "@/lib/contact";
import { getTrialUrl } from "@/lib/crmUrl";

/**
 * Floating WhatsApp button (md and up) and a slim bottom CTA bar (below md).
 *
 * - Both appear only once the hero's own CTAs have left the viewport.
 * - The phone bar hides while scrolling down and returns on scroll up.
 * - Both step aside where the same actions or many links are already on
 *   screen: the demo form, the final CTA and the footer (plus the FAQ for
 *   the desktop button, so it never covers the accordion toggles).
 * - Movement is a translateY transition, switched off for reduced motion.
 */
const PHONE_BLOCKERS = ["#demo", "#final-cta", "footer"];
const DESKTOP_BLOCKERS = ["#faq", ...PHONE_BLOCKERS];
const SCROLL_DELTA = 8; // px of travel before the direction counts

export default function StickyWidgets({ crmUrl }) {
  const trialUrl = getTrialUrl(crmUrl);
  const [pastHero, setPastHero] = useState(false);
  const [scrollingDown, setScrollingDown] = useState(false);
  const [inView, setInView] = useState(() => new Set());

  useEffect(() => {
    const io = typeof IntersectionObserver !== "undefined";

    // 1. Past the hero: its CTA row has scrolled out above the viewport.
    const heroCta = document.querySelector("[data-hero-cta]");
    let heroObserver;
    let onHeroScroll;
    if (heroCta && io) {
      heroObserver = new IntersectionObserver(([e]) => {
        setPastHero(!e.isIntersecting && e.boundingClientRect.top < 0);
      });
      heroObserver.observe(heroCta);
    } else {
      onHeroScroll = () => setPastHero(window.scrollY > 560);
      onHeroScroll();
      window.addEventListener("scroll", onHeroScroll, { passive: true });
    }

    // 2. Scroll direction, ignoring tiny jitters and iOS bounce at the edges.
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const dy = y - lastY;
      if (Math.abs(dy) < SCROLL_DELTA) return;
      setScrollingDown(dy > 0);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    // 3. Sections the widgets must stay out of.
    const blockers = DESKTOP_BLOCKERS.map((s) => document.querySelector(s)).filter(Boolean);
    let blockObserver;
    if (blockers.length && io) {
      blockObserver = new IntersectionObserver((entries) => {
        setInView((prev) => {
          const next = new Set(prev);
          entries.forEach((e) => {
            const key = blockers.indexOf(e.target);
            e.isIntersecting ? next.add(DESKTOP_BLOCKERS[key]) : next.delete(DESKTOP_BLOCKERS[key]);
          });
          return next;
        });
      });
      blockers.forEach((el) => blockObserver.observe(el));
    }

    return () => {
      heroObserver?.disconnect();
      blockObserver?.disconnect();
      if (onHeroScroll) window.removeEventListener("scroll", onHeroScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const desktopShown = pastHero && !DESKTOP_BLOCKERS.some((s) => inView.has(s));
  const phoneShown = pastHero && !scrollingDown && !PHONE_BLOCKERS.some((s) => inView.has(s));

  return (
    <>
      <a
        href={waLink(WA_DEMO_TEXT)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Book a WhatsApp demo"
        tabIndex={desktopShown ? 0 : -1}
        aria-hidden={!desktopShown}
        className={`hidden md:flex fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-[max(1.5rem,env(safe-area-inset-right))] z-50 w-14 h-14 rounded-full bg-[#25D366] hover:bg-ink-900 text-white items-center justify-center transition-[background-color,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          desktopShown ? "" : "translate-y-[calc(100%+3rem)] pointer-events-none"
        }`}
      >
        <WhatsAppIcon className="w-7 h-7" />
      </a>

      {/* ~56px tall plus the safe area: 44px buttons with 6px above and below. */}
      <div
        data-sticky-cta
        aria-hidden={!phoneShown}
        className={`md:hidden fixed inset-x-0 bottom-0 z-50 flex items-center gap-2.5 bg-paper/95 backdrop-blur border-t border-line shadow-[0_-4px_20px_rgba(0,0,0,0.06)] py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          phoneShown ? "" : "translate-y-full pointer-events-none"
        }`}
      >
        <a
          href={trialUrl}
          tabIndex={phoneShown ? 0 : -1}
          className="flex-1 h-11 rounded-full bg-ink-900 text-paper font-medium text-[15px] whitespace-nowrap flex items-center justify-center"
        >
          Start free trial
        </a>
        <a
          href={waLink(WA_DEMO_TEXT)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Book a WhatsApp demo"
          tabIndex={phoneShown ? 0 : -1}
          className="shrink-0 w-11 h-11 rounded-full bg-[#25D366] text-white flex items-center justify-center"
        >
          <WhatsAppIcon className="w-5 h-5" />
        </a>
      </div>
    </>
  );
}
