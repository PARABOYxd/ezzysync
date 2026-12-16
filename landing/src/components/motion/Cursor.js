"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Custom cursor: a dot that grows over links and shows a label over
 * anything with data-cursor="View". It exists only for a real mouse:
 *   - it is not rendered at all unless (hover: hover) and (pointer: fine)
 *     matches (re-checked if that changes, e.g. a tablet gets a mouse)
 *   - it stays invisible until the first mouse move, so it never sits
 *     static at a default position
 *   - touch/pen input, leaving the window or switching tabs hides it again
 */
// A real mouse on a screen wide enough for it; never touch or narrow screens.
const FINE_POINTER = "(hover: hover) and (pointer: fine) and (min-width: 768px)";

export default function Cursor() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(FINE_POINTER);
    const sync = () => setEnabled(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return enabled ? <CursorDot /> : null;
}

function CursorDot() {
  const ref = useRef(null);
  const [label, setLabel] = useState("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ease = reduced ? 1 : 0.2;
    let x = 0, y = 0, tx = 0, ty = 0, frame = 0, seen = false;

    const tick = () => {
      x += (tx - x) * ease;
      y += (ty - y) * ease;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.1 ? requestAnimationFrame(tick) : 0;
    };
    const hide = () => el.classList.remove("is-active");

    const onMove = (e) => {
      if (e.pointerType !== "mouse") return hide();
      tx = e.clientX;
      ty = e.clientY;
      if (!seen) {
        // First move: jump straight there instead of gliding from 0,0.
        x = tx;
        y = ty;
        seen = true;
      }
      el.classList.add("is-active");
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const onOver = (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const labelled = t.closest("[data-cursor]");
      const link = t.closest("a, button, summary, [role='button'], select, label");
      const dark = t.closest("[data-theme='dark']");
      setLabel(labelled ? labelled.getAttribute("data-cursor") : "");
      el.classList.toggle("has-label", Boolean(labelled));
      el.classList.toggle("is-link", Boolean(link) && !labelled);
      el.classList.toggle("on-dark", Boolean(dark));
    };
    const onTouch = () => hide();
    const onDown = (e) => e.pointerType !== "mouse" && hide();
    const onVisibility = () => document.hidden && hide();

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("blur", hide);
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("blur", hide);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("visibilitychange", onVisibility);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);

  return (
    <div ref={ref} className="cursor" aria-hidden="true">
      <span className="cursor-label">{label}</span>
    </div>
  );
}
