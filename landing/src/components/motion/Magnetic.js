"use client";

import { useEffect, useRef } from "react";

/**
 * Pulls its child a little towards the pointer and springs back on leave.
 * Fine pointers only, off for reduced motion. Plain CSS transitions, so no
 * animation library ships with the buttons.
 */
export default function Magnetic({ children, strength = 0.3, className = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ok =
      window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!ok) return;

    let frame = 0;
    const onMove = (e) => {
      if (e.pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.transition = "transform 600ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = `translate(${(e.clientX - (r.left + r.width / 2)) * strength}px, ${(e.clientY - (r.top + r.height / 2)) * strength}px)`;
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(frame);
      el.style.transition = "transform 800ms cubic-bezier(0.34, 1.56, 0.64, 1)";
      el.style.transform = "";
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [strength]);

  return (
    <span ref={ref} className={`inline-flex ${className}`}>
      {children}
    </span>
  );
}
