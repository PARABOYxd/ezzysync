import React from "react";
import Link from "next/link";
import { ArrowUpRight, Bus, MessageSquare, User, Users } from "lucide-react";
import SectionHeading from "../common/SectionHeading";
import { solutionPages } from "@/content/seoPages";

/*
 * The four kinds of business EzzySync is set up for. Each card is a compact
 * panel: an icon, one small product chip (decorative), a title and one line.
 */
const CARD = {
  "travel-agencies": {
    line: "Shared WhatsApp inbox, quick quotes and a daily follow-up list for package sales.",
    icon: MessageSquare,
    chip: ["WhatsApp inbox", "12 new inquiries"],
    tone: "bg-accent text-ink-900",
    sub: "text-ink-900/80",
    chipTone: "bg-white/70 text-ink-900",
  },
  "tour-operators": {
    line: "Group departures, hotel rates with cost and selling price, and trip costing.",
    icon: Bus,
    chip: ["Kerala group departure", "18 / 24 seats"],
    tone: "bg-ink-900 text-paper",
    sub: "text-paper/80",
    chipTone: "bg-white/10 text-paper",
  },
  "travel-consultants": {
    line: "Every inquiry, quote and payment in one place on the Starter plan, with room to add an assistant.",
    icon: User,
    chip: ["Quote QT-089 · Goa 4N/5D", "₹48,500"],
    tone: "bg-[#e4e0d7] text-ink-900",
    sub: "text-ink-900/80",
    chipTone: "bg-white/70 text-ink-900",
  },
  "small-travel-businesses": {
    line: "Lead owners, staff permissions and one shared WhatsApp number for 2 to 5 people.",
    icon: Users,
    chip: ["Lead owner", "Assigned · 3 staff"],
    tone: "bg-white text-ink-900 border border-line",
    sub: "text-ink-900/80",
    chipTone: "bg-paper-200 text-ink-900",
  },
};

// The four designed cards; every other solution page is a text link below.
const featured = solutionPages.filter((p) => CARD[p.slug]);
const more = solutionPages.filter((p) => !CARD[p.slug]);

export default function WhoItsFor() {
  return (
    <section className="section-y">
      <div className="wrap">
        <SectionHeading
          index="04"
          label="Who it's for"
          title="The same CRM, set up for how you sell"
          intro="Agencies, tour operators, solo consultants and small teams each get the pipeline, quotes and permissions they need."
        />

        <p className="mt-6 text-[12px] uppercase tracking-wider text-ink-600 md:hidden">Swipe to explore →</p>
        <ul className="mt-3 md:mt-[clamp(28px,4vw,64px)] flex overflow-x-auto snap-x snap-mandatory gap-3.5 -mx-[var(--gutter)] px-[var(--gutter)] scroll-px-[var(--gutter)] pb-2 no-scrollbar md:grid md:grid-cols-2 md:overflow-visible md:mx-0 md:px-0 md:pb-0 sm:gap-4 lg:gap-6">
          {featured.map((p) => {
            const c = CARD[p.slug];
            const Icon = c.icon;
            return (
              <li key={p.slug} className="w-[82vw] sm:w-[58vw] md:w-auto min-w-0 snap-center shrink-0">
                <Link
                  href={`/solutions/${p.slug}`}
                  data-cursor="View"
                  className={`group h-full flex flex-col rounded-2xl p-5 sm:p-6 lg:p-8 transition-transform duration-500 hover:-translate-y-1 ${c.tone}`}
                >
                  <div className="flex items-start justify-between gap-4" aria-hidden="true">
                    <span className="grid place-items-center h-10 w-10 sm:h-11 sm:w-11 shrink-0 rounded-full bg-current/10">
                      <Icon className="w-5 h-5" strokeWidth={1.75} />
                    </span>
                    <span className={`min-w-0 rounded-xl px-3 py-1.5 sm:py-2 text-right text-[13px] leading-tight ${c.chipTone}`}>
                      <span className="block truncate opacity-80">{c.chip[0]}</span>
                      <span className="block font-medium tabular-nums">{c.chip[1]}</span>
                    </span>
                  </div>
                  <h3 className="mt-6 sm:mt-8 lg:mt-10 flex items-center gap-2 font-display text-[clamp(22px,2.2vw,34px)] leading-[1.1] tracking-[-0.03em]">
                    {p.label}
                    <ArrowUpRight className="w-5 h-5 shrink-0 transition-transform duration-500 group-hover:translate-x-1 group-hover:-translate-y-1" strokeWidth={1.5} aria-hidden="true" />
                  </h3>
                  <p className={`mt-2 text-[15px] sm:text-[16px] leading-relaxed max-w-[46ch] ${c.sub}`}>{c.line}</p>
                </Link>
              </li>
            );
          })}
        </ul>

        {more.length > 0 && (
          <div className="mt-[clamp(48px,6vw,96px)] pt-8 border-t border-line grid-12 gap-y-4 items-baseline">
            <p className="col-span-12 lg:col-span-3 t-label text-ink-600">Also set up for</p>
            <ul className="col-span-12 lg:col-span-9 flex flex-col sm:flex-row sm:flex-wrap gap-x-8 text-[16px] sm:text-[17px] text-ink-900">
              {more.map((p) => (
                <li key={p.slug}>
                  <Link href={`/solutions/${p.slug}`} className="group inline-block py-2.5">
                    <span className="link-line">{p.label}</span>
                    <ArrowUpRight className="inline-block ml-1.5 w-4 h-4 align-[-2px]" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
