"use client";

import { useEffect, useState } from "react";

const slugify = (t) =>
  t.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60);

/**
 * "On this page" list for long posts. Reads the h2s inside `#article-body`,
 * gives each a stable id (so sections are linkable) and lists them. Shows
 * only when a post has at least `min` sections; renders nothing otherwise.
 * Works for both markdown and hand-built JSX posts.
 */
export default function ArticleToc({ min = 3 }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    const body = document.getElementById("article-body");
    if (!body) return;
    const seen = new Set();
    const found = [...body.querySelectorAll("h2")].map((h) => {
      let id = h.id || slugify(h.textContent || "");
      while (seen.has(id)) id += "-2";
      seen.add(id);
      h.id = id;
      h.style.scrollMarginTop = "96px";
      return { id, text: h.textContent };
    });
    // The list depends on the rendered post, so it is read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (found.length >= min) setItems(found);
  }, [min]);

  if (items.length === 0) return null;

  return (
    <nav aria-label="On this page" className="mt-8 rounded-[var(--radius-card)] border border-line bg-paper-100 p-5 sm:p-6">
      <p className="t-label text-ink-600">On this page</p>
      <ol className="mt-3 text-[16px] text-ink-900">
        {items.map((it, i) => (
          <li key={it.id}>
            <a href={`#${it.id}`} className="flex gap-3 items-baseline min-h-11 py-2">
              <span className="text-[14px] text-ink-600 tabular-nums w-6 shrink-0">{String(i + 1).padStart(2, "0")}</span>
              <span className="link-line">{it.text}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
