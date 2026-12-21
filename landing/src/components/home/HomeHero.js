import React from "react";
import Pill from "../ui/Pill";
import ProductShot from "./ProductShot";
import WhatsAppIcon from "../common/WhatsAppIcon";
import { waLink, WA_DEMO_TEXT } from "@/lib/contact";
import { getTrialUrl } from "@/lib/crmUrl";
import { TRIAL_MICROCOPY } from "@/data/plans";

// The H1 keeps the page's target keyword. It is the LCP element, so it is
// painted in its final state at first paint: no entrance animation at all.

// Trust signals: product facts only. Customer counts and testimonials go
// here once they come from real, published data (see Testimonials.js).
const TRUST = [
  "Made in India",
  "WhatsApp Web + API",
  "Advance tracking",
  "Isolated agency data",
];

export default function HomeHero({ crmUrl }) {
  const trialUrl = getTrialUrl(crmUrl);

  return (
    <section className="pt-[clamp(24px,4vw,56px)]">
      <div className="wrap">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-6">
            <p className="t-label text-ink-600">Travel CRM · Built in India</p>

            <h1 className="t-h1 mt-4 sm:mt-6 text-ink-900 max-w-[16ch]">
              Travel CRM Software for Tour Operators <span className="text-accent">&amp;</span> Travel Agencies
            </h1>

            <p className="t-lead mt-5 text-ink-600 max-w-[540px]">
              Capture every inquiry, build day-wise itineraries, send branded quotes on WhatsApp and track every advance,
              without Excel sheets or lost chats.
            </p>
            <div data-hero-cta className="mt-6 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
              <Pill href={trialUrl} wrapperClassName="w-full sm:w-auto" className="w-full sm:w-auto">
                Start free trial
              </Pill>
              <Pill
                href={waLink(WA_DEMO_TEXT)}
                variant="ghost"
                arrow={false}
                icon={<WhatsAppIcon className="w-4 h-4 text-emerald-700" />}
                wrapperClassName="w-full sm:w-auto"
                className="w-full sm:w-auto"
              >
                Book a WhatsApp demo
              </Pill>
            </div>
            <p className="mt-3 text-[14px] text-ink-600 text-center sm:text-left">{TRIAL_MICROCOPY}</p>
          </div>

          {/* Right-side hero product visual: visible above the fold on laptop */}
          <figure className="lg:col-span-6">
            <div data-reveal="media" className="media-frame">
              <div data-zoom>
                <ProductShot />
              </div>
            </div>
            <figcaption className="hidden sm:block mt-2.5 text-[12px] text-ink-500">
              Live leads pipeline from WhatsApp, Instagram &amp; web forms.
            </figcaption>
          </figure>
        </div>

        <ul className="mt-[clamp(20px,3vw,36px)] grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap gap-x-4 sm:gap-x-6 gap-y-2 border-t border-line pt-4 text-[13px] sm:text-[14px] text-ink-700">
          {TRUST.map((t) => (
            <li key={t} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
