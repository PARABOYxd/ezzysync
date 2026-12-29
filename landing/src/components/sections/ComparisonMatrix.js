import React from "react";
import Link from "next/link";
import { Check, X, Minus, PenLine, ArrowUpRight } from "lucide-react";
import SectionHeading from "../common/SectionHeading";

// yes = built in, partial = possible with add-ons/workarounds,
// manual = you do it by hand (Excel + WhatsApp), no = not really
const rows = [
  { name: "Day-wise itinerary builder", ezzysync: "yes", manual: "no", generic: "no" },
  { name: "Shared WhatsApp inbox for the team", ezzysync: "yes", manual: "no", generic: "partial" },
  { name: "Trip quotes with pickup-wise prices", ezzysync: "yes", manual: "manual", generic: "partial" },
  { name: "Advance & balance tracking per trip", ezzysync: "yes", manual: "manual", generic: "partial" },
  { name: "Hotel vouchers & driver duty slips", ezzysync: "yes", manual: "no", generic: "no" },
];

const columns = [
  { key: "ezzysync", label: "EzzySync" },
  { key: "manual", label: "Excel + WhatsApp" },
  { key: "generic", label: "Generic CRM" },
];

const statusLabel = { yes: "Built in", partial: "Partly", manual: "Manual", no: "Not available" };
const ICON = { yes: Check, partial: Minus, manual: PenLine, no: X };

function Mark({ value, strong }) {
  const Icon = ICON[value];
  return (
    <span className={`inline-flex items-center gap-2 ${value === "yes" ? (strong ? "text-ink-900" : "text-ink-700") : "text-ink-600"}`}>
      <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
      <span className="sr-only">{statusLabel[value]}</span>
    </span>
  );
}

export default function ComparisonMatrix() {
  return (
    <section id="compare" className="section-y scroll-mt-20">
      <div className="wrap">
        <SectionHeading
          index="05"
          label="Compared"
          title="Why not just Excel or a generic CRM?"
          intro="Generic CRMs were built for software and real estate sales. Travel needs itineraries, quotes and vouchers."
        />

        {/* Phones: one card per capability, all three options readable without scrolling sideways */}
        <p className="md:hidden mt-10 text-[12px] uppercase tracking-wider text-ink-600">Swipe to compare →</p>
        <ul className="md:hidden mt-3 flex overflow-x-auto snap-x snap-mandatory gap-3.5 -mx-[var(--gutter)] px-[var(--gutter)] scroll-px-[var(--gutter)] pb-2 no-scrollbar">
          {rows.map((row) => (
            <li key={row.name} className="w-[84vw] sm:w-[60vw] shrink-0 snap-center rounded-[var(--radius-card)] border border-line bg-paper-100 p-5">
              <p className="text-[17px] font-medium text-ink-900">{row.name}</p>
              <dl className="mt-4 divide-y divide-line">
                {columns.map((c) => (
                  <div
                    key={c.key}
                    className={`flex items-center justify-between gap-3 py-3 text-[14px] min-[360px]:text-[15px] ${c.key === "ezzysync" ? "-mx-2 px-2 rounded-[var(--radius-chip)] bg-accent/15" : ""}`}
                  >
                    <dt className={c.key === "ezzysync" ? "font-medium text-ink-900" : "text-ink-700"}>{c.label}</dt>
                    <dd className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 ${row[c.key] === "yes" ? "text-ink-900" : "text-ink-600"}`}>
                      {React.createElement(ICON[row[c.key]], { className: "w-4 h-4", strokeWidth: 1.75, "aria-hidden": true })}
                      {statusLabel[row[c.key]]}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>

        <div data-reveal="fade" className="hidden md:block mt-[clamp(56px,7vw,112px)] overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-ink-900">
                <th scope="col" className="py-5 pr-6 t-label text-ink-600 w-[40%]">Capability</th>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={`py-5 px-6 font-display text-[22px] tracking-[-0.03em] font-normal ${
                      c.key === "ezzysync" ? "text-ink-900 bg-accent" : "text-ink-600"
                    }`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name} className="border-b border-line">
                  <th scope="row" className="py-6 pr-6 font-normal text-[17px] text-ink-900">{row.name}</th>
                  {columns.map((c) => (
                    <td key={c.key} className={`py-6 px-6 ${c.key === "ezzysync" ? "bg-accent/10" : ""}`}>
                      <Mark value={row[c.key]} strong={c.key === "ezzysync"} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6 text-[14px] text-ink-600">
          <p className="hidden md:flex flex-wrap gap-x-6 gap-y-2">
            <span className="inline-flex items-center gap-2"><Check className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Built in</span>
            <span className="inline-flex items-center gap-2"><Minus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Partly (add-ons or workarounds)</span>
            <span className="inline-flex items-center gap-2"><PenLine className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Manual</span>
            <span className="inline-flex items-center gap-2"><X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Not available</span>
          </p>
          <p className="flex flex-wrap gap-x-6 gap-y-2 text-[16px] text-ink-900">
            <Link href="/compare/excel" className="group inline-flex items-center gap-1.5 min-h-11">
              <span className="link-line">Travel CRM vs Excel</span>
              <ArrowUpRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link href="/compare/generic-crm" className="group inline-flex items-center gap-1.5 min-h-11">
              <span className="link-line">Travel CRM vs generic CRM</span>
              <ArrowUpRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
