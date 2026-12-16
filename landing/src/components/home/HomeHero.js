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
  "Official Meta WhatsApp Cloud API",
  "Payments via Razorpay",
  "Data isolated per agency, export anytime",
];

export default function HomeHero({ crmUrl }) {
  const trialUrl = getTrialUrl(crmUrl);

  return (
    <section className="pt-[clamp(32px,6vw,96px)]">
      <div className="wrap">
        <p className="t-label text-ink-600 fade-in-up">Travel CRM · Built in India for Indian agencies</p>

        <h1 className="t-h1 mt-6 sm:mt-8 text-ink-900 max-w-[16ch]">
          Travel CRM Software for Tour Operators <span className="text-accent">&amp;</span> Travel Agencies
        </h1>

        {/* Subtitle, then the actions directly under it, all left-aligned */}
        <div className="mt-[clamp(24px,3vw,48px)] max-w-[640px]">
          <p className="t-lead text-ink-600">
            Capture every inquiry, build day-wise itineraries, send GST quotes on WhatsApp and track every advance,
            without Excel sheets or lost chats.
          </p>
          <div data-hero-cta className="mt-8 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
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
          <p className="mt-4 text-[14px] text-ink-600 text-center sm:text-left">{TRIAL_MICROCOPY}</p>
        </div>

        <ul className="mt-[clamp(32px,4vw,56px)] flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-5 text-[14px] text-ink-700 fade-in-up" style={{ "--d": "500ms" }}>
          {TRUST.map((t) => (
            <li key={t} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-accent" />
              {t}
            </li>
          ))}
        </ul>
      </div>

      {/* Full-width media: an illustration, so assistive tech gets the caption instead */}
      <figure className="wrap mt-[clamp(40px,5vw,80px)]">
        <div data-reveal="media" data-cursor="Explore" className="media-frame">
          <div data-zoom>
            <ProductShot />
          </div>
        </div>
        <figcaption className="mt-4 text-[14px] text-ink-600 measure">
          Illustration of the EzzySync leads pipeline. Leads come in from WhatsApp, Instagram DMs and your website form,
          or from an Excel import.
        </figcaption>
      </figure>
    </section>
  );
}
