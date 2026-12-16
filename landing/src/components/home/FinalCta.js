import React from "react";
import Pill from "../ui/Pill";
import WhatsAppIcon from "../common/WhatsAppIcon";
import { waLink, WA_DEMO_TEXT } from "@/lib/contact";
import { getTrialUrl } from "@/lib/crmUrl";
import { TRIAL_MICROCOPY } from "@/data/plans";

/** Closing call to action. Plain ink: the product shot is already in the hero. */
export default function FinalCta({ crmUrl }) {
  return (
    <section id="final-cta" data-theme="dark" className="bg-ink-900 text-paper">
      <div className="wrap py-[clamp(72px,10vw,160px)]">
        <p className="t-label text-white/60">Start today</p>
        <h2 data-split className="t-display mt-8 max-w-[12ch]">Have an inquiry waiting on WhatsApp?</h2>
        <div className="mt-10 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
          <Pill href={getTrialUrl(crmUrl)} variant="light" wrapperClassName="w-full sm:w-auto" className="w-full sm:w-auto">
            Start free trial
          </Pill>
          <Pill
            href={waLink(WA_DEMO_TEXT)}
            variant="ghost-light"
            arrow={false}
            icon={<WhatsAppIcon className="w-4 h-4" />}
            wrapperClassName="w-full sm:w-auto"
            className="w-full sm:w-auto"
          >
            Book a WhatsApp demo
          </Pill>
        </div>
        <p className="mt-4 text-[15px] text-white/70 text-center sm:text-left">{TRIAL_MICROCOPY}</p>
      </div>
    </section>
  );
}
