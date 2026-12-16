"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * Fades/slides a block into view once it enters the viewport.
 *
 * The server HTML is always fully visible. After hydration, a block that
 * starts below the fold is put in a pending (hidden) state, and the
 * IntersectionObserver reveals it. Blocks already on screen, browsers without
 * IntersectionObserver and reduced-motion visitors never get hidden.
 */
export default function ScrollReveal({ children, delay = 0, as: Tag = "div", className = "", ...rest }) {
  const ref = useRef(null);
  const [state, setState] = useState("idle"); // idle | pending | visible

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (node.getBoundingClientRect().top < window.innerHeight) return;

    // Entering the pending state on mount, from a measurement, is the point.
    setState("pending");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setState("visible");
          observer.disconnect();
        }
      },
      { threshold: 0, rootMargin: "0px 0px -10% 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref}
      className={`reveal ${state === "pending" ? "is-pending" : ""} ${className}`}
      style={{ "--reveal-delay": `${delay}ms` }}
      {...rest}
    >
      {children}
    </Tag>
  );
}
