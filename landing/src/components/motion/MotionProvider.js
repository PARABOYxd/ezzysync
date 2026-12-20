"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/*
 * Site-wide motion. Everything is declared in markup with data attributes,
 * so server components stay server components:
 *
 *   data-split            heading lines slide up out of a mask (SplitText)
 *   data-reveal="media"   clip-path opens from inset, inner [data-zoom] scales down
 *   data-reveal="fade"    fades/lifts in once
 *   data-stagger          direct children fade/lift in one after another
 *   data-parallax="-12"   moves by that many % of its height while scrolling (>=768px)
 *
 * Rules that keep content from ever getting stuck hidden:
 *   1. Nothing is hidden before this runs, so the page is complete without JS.
 *   2. Only elements that start BELOW the fold are animated. Anything already
 *      on screen (or a tall crawler viewport) renders in its final state.
 *   3. A sweep on every scroll-end and refresh finishes any reveal whose
 *      element is on screen but whose trigger did not fire.
 *   4. None of it runs when the visitor prefers reduced motion.
 *
 * GSAP, SplitText and Lenis are loaded with import() after hydration, so they
 * stay out of the critical JavaScript for every page.
 */

let motionLib = null;

async function loadMotion() {
  if (motionLib) return motionLib;
  const [{ gsap }, { ScrollTrigger }, { SplitText }, { CustomEase }] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/SplitText"),
    import("gsap/CustomEase"),
  ]);
  gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
  CustomEase.create("studio", "0.22, 1, 0.36, 1");
  ScrollTrigger.config({ ignoreMobileResize: true });
  motionLib = { gsap, ScrollTrigger, SplitText };
  return motionLib;
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True when the element starts entirely below the visible viewport. */
function belowFold(el) {
  return el.getBoundingClientRect().top >= window.innerHeight;
}

function setupReveals({ gsap, ScrollTrigger, SplitText }, root, pending) {
  const start = "top 94%";
  const track = (tween, el) => {
    pending.push({ tween, el });
    return tween;
  };

  if (window.innerWidth >= 768) {
    gsap.utils.toArray("[data-split]", root).forEach((el) => {
      SplitText.create(el, {
        type: "lines",
        mask: "lines",
        linesClass: "split-line",
        autoSplit: true,
        onSplit(self) {
          if (!belowFold(el)) return undefined;
          return track(
            gsap.from(self.lines, {
              yPercent: 110,
              duration: 0.55,
              ease: "studio",
              stagger: 0.05,
              scrollTrigger: { trigger: el, start, once: true },
            }),
            el
          );
        },
      });
    });
  }

  gsap.utils.toArray('[data-reveal="media"]', root).forEach((el) => {
    if (!belowFold(el)) return;
    track(
      gsap.fromTo(
        el,
        { opacity: 0.85, y: 16 },
        {
          opacity: 1,
          y: 0,
          duration: 0.5,
          ease: "studio",
          clearProps: "opacity,transform",
          scrollTrigger: { trigger: el, start: "top 92%", once: true },
        }
      ),
      el
    );
  });

  gsap.utils.toArray('[data-reveal="fade"]', root).forEach((el) => {
    if (!belowFold(el)) return;
    track(
      gsap.from(el, {
        y: 16,
        opacity: 0,
        duration: 0.45,
        ease: "studio",
        clearProps: "opacity,transform",
        scrollTrigger: { trigger: el, start, once: true },
      }),
      el
    );
  });

  gsap.utils.toArray("[data-stagger]", root).forEach((el) => {
    if (!belowFold(el)) return;
    track(
      gsap.from(el.children, {
        y: 14,
        opacity: 0,
        duration: 0.45,
        ease: "studio",
        stagger: 0.04,
        clearProps: "opacity,transform",
        scrollTrigger: { trigger: el, start, once: true },
      }),
      el
    );
  });

  // Safety net: finish any reveal that is on screen but never started.
  const sweep = () => {
    for (let i = pending.length - 1; i >= 0; i--) {
      const { tween, el } = pending[i];
      if (tween.progress() === 1) {
        pending.splice(i, 1);
      } else if (!tween.isActive() && el.getBoundingClientRect().top < window.innerHeight) {
        tween.scrollTrigger?.kill();
        tween.progress(1);
        pending.splice(i, 1);
      }
    }
  };
  const finishAll = () => pending.splice(0).forEach(({ tween }) => tween.progress(1));
  ScrollTrigger.addEventListener("scrollEnd", sweep);
  ScrollTrigger.addEventListener("refresh", sweep);
  window.addEventListener("beforeprint", finishAll);
  return () => {
    ScrollTrigger.removeEventListener("scrollEnd", sweep);
    ScrollTrigger.removeEventListener("refresh", sweep);
    window.removeEventListener("beforeprint", finishAll);
  };
}

export default function MotionProvider({ children }) {
  const pathname = usePathname();
  const prevPathRef = useRef(pathname);

  // Native hardware-accelerated scrolling (no Lenis scroll hijacking).
  // Reveals, rebuilt for each page.
  useEffect(() => {
    if (prefersReducedMotion()) return;
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      if (!window.location.hash) {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    }
    let cancelled = false;
    let ctx = null;
    let teardown = () => {};
    loadMotion().then((lib) => {
      if (cancelled) return;
      const pending = [];
      ctx = lib.gsap.context(() => {
        teardown = setupReveals(lib, document.body, pending);
      });
      document.fonts?.ready.then(() => !cancelled && lib.ScrollTrigger.refresh());
    });
    return () => {
      cancelled = true;
      teardown();
      ctx?.revert();
    };
  }, [pathname]);

  return children;
}
