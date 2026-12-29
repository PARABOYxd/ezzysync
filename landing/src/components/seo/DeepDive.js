import React from "react";
import Link from "next/link";

/*
 * Long-form blocks shared by the solution, feature, compare, solutions-index
 * and contact pages: plain prose with inline links, and a worked example
 * whose GST, total, per-person price and balance are computed here, so the
 * maths on the page can never disagree with itself.
 */

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const rupees = (n) => inr.format(Math.round(n));

/** GST on tour-operator packages (SAC 998555), as used across the site. */
export const PACKAGE_GST_RATE = 0.05;

/** Renders "text with [a link](/path)" as text with a Next.js <Link>. */
export function RichText({ text, linkClassName = "text-ink-900 link-line" }) {
  const parts = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <Link key={m.index} href={m[2]} className={linkClassName}>
        {m[1]}
      </Link>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Strips [link](/path) markup, for JSON-LD and other plain-text uses. */
export const plainText = (text) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

/** A titled block of paragraphs. */
export function ProseSection({ label, title, paragraphs, className = "section-y", id }) {
  return (
    <section id={id} className={className}>
      <div className="wrap grid-12 gap-y-8">
        {label && <p className="col-span-12 lg:col-span-3 t-label text-ink-600 pt-3">{label}</p>}
        <div className="col-span-12 lg:col-span-9">
          <h2 className="t-h2 text-ink-900 max-w-[22ch]">{title}</h2>
          <div className="mt-8 space-y-5 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">
            {paragraphs.map((p) => (
              <p key={p.slice(0, 40)}>
                <RichText text={p} />
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * A worked example: one real-shaped inquiry, priced.
 *   { title, brief, baseLabel, base, pax?, advance?, advanceLabel?, balanceLabel?, steps: [], note? }
 * For examples that aren't a priced package, pass `rows: [[label, value]]`
 * instead of `base`; the last row is shown as the result.
 */
export function WorkedExample({ example, label = "Worked example", className = "section-y border-t border-line" }) {
  if (example.rows) return <FiguresExample example={example} label={label} className={className} />;
  const { title, brief, baseLabel, base, pax, advance, advanceLabel = "Advance received", balanceLabel = "Balance due", steps, note } = example;
  const gst = Math.round(base * PACKAGE_GST_RATE);
  const total = base + gst;
  const rows = [
    [baseLabel, rupees(base)],
    ["GST 5% (SAC 998555)", rupees(gst)],
  ];

  return (
    <section className={className}>
      <div className="wrap grid-12 gap-y-10">
        <p className="col-span-12 lg:col-span-3 t-label text-ink-600 pt-3">{label}</p>
        <div className="col-span-12 lg:col-span-9">
          <h2 className="t-h2 text-ink-900 max-w-[22ch]">{title}</h2>
          <p className="mt-6 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">
            <RichText text={brief} />
          </p>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 items-start">
            <dl className="rounded-2xl border border-line bg-white p-6 text-[16px] tabular-nums">
              {rows.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2">
                  <dt className="text-ink-600">{k}</dt>
                  <dd className="text-ink-900">{v}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 pt-3 mt-2 border-t border-line">
                <dt className="font-medium text-ink-900">Quote total</dt>
                <dd className="font-medium text-ink-900">{rupees(total)}</dd>
              </div>
              {pax > 1 && (
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-ink-600">Per person ({pax} pax)</dt>
                  <dd className="text-ink-900">{rupees(total / pax)}</dd>
                </div>
              )}
              {advance > 0 && (
                <>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-ink-600">{advanceLabel}</dt>
                    <dd className="text-ink-900">{rupees(advance)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-ink-600">{balanceLabel}</dt>
                    <dd className="text-ink-900">{rupees(total - advance)}</dd>
                  </div>
                </>
              )}
            </dl>

            <ol className="border-t border-line">
              {steps.map((s, i) => (
                <li key={s.slice(0, 40)} className="flex gap-4 py-4 border-b border-line text-[16px] leading-relaxed text-ink-900">
                  <span className="t-label text-ink-600 pt-1 w-6 shrink-0 tabular-nums">0{i + 1}</span>
                  <span>
                    <RichText text={s} />
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <p className="mt-6 text-[15px] leading-relaxed text-ink-600 max-w-[68ch]">
            {note && <RichText text={`${note} `} />}
            GST is shown here to explain the price. EzzySync doesn&apos;t calculate it: you enter the final price per person, tax included.
          </p>
        </div>
      </div>
    </section>
  );
}

/** Worked example with ready figures (time, credits, rooms) instead of a priced package. */
function FiguresExample({ example, label, className }) {
  const { title, brief, rows, steps, note } = example;
  const last = rows.length - 1;
  return (
    <section className={className}>
      <div className="wrap grid-12 gap-y-10">
        <p className="col-span-12 lg:col-span-3 t-label text-ink-600 pt-3">{label}</p>
        <div className="col-span-12 lg:col-span-9">
          <h2 className="t-h2 text-ink-900 max-w-[22ch]">{title}</h2>
          <p className="mt-6 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">
            <RichText text={brief} />
          </p>
          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 items-start">
            <dl className="rounded-2xl border border-line bg-white p-6 text-[16px] tabular-nums">
              {rows.map(([k, v], i) => (
                <div key={k} className={`flex justify-between gap-4 ${i === last ? "pt-3 mt-2 border-t border-line font-medium" : "py-2"}`}>
                  <dt className={i === last ? "text-ink-900" : "text-ink-600"}>{k}</dt>
                  <dd className="text-ink-900 text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <ol className="border-t border-line">
              {steps.map((s, i) => (
                <li key={s.slice(0, 40)} className="flex gap-4 py-4 border-b border-line text-[16px] leading-relaxed text-ink-900">
                  <span className="t-label text-ink-600 pt-1 w-6 shrink-0 tabular-nums">0{i + 1}</span>
                  <span>
                    <RichText text={s} />
                  </span>
                </li>
              ))}
            </ol>
          </div>
          {note && (
            <p className="mt-6 text-[15px] leading-relaxed text-ink-600 max-w-[68ch]">
              <RichText text={note} />
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** A small facts table: { title, intro?, head: [], rows: [[]] }. The first cell of each row is its header. */
export function FactsTable({ table, label = "At a glance", className = "section-y border-t border-line" }) {
  const { title, intro, head, rows } = table;
  return (
    <section className={className}>
      <div className="wrap grid-12 gap-y-8">
        <p className="col-span-12 lg:col-span-3 t-label text-ink-600 pt-3">{label}</p>
        <div className="col-span-12 lg:col-span-9 min-w-0">
          <h2 className="t-h2 text-ink-900 max-w-[22ch]">{title}</h2>
          {intro && <p className="mt-6 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">{intro}</p>}
          <div className="mt-10 overflow-x-auto rounded-2xl border border-line bg-white" tabIndex={0} role="region" aria-label={title}>
            <table className={`w-full text-left text-[15px] ${head.length > 2 ? "min-w-[560px]" : ""}`}>
              <thead className="border-b border-line text-ink-900">
                <tr>
                  {head.map((h, i) => (
                    <th key={h || i} scope="col" className="p-4 font-medium">
                      {h || <span className="sr-only">Topic</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(([first, ...rest]) => (
                  <tr key={first}>
                    <th scope="row" className="p-4 font-medium text-ink-900 align-top">{first}</th>
                    {rest.map((cell, i) => (
                      <td key={i} className="p-4 text-ink-600 align-top">{cell || <span aria-hidden="true">–</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
