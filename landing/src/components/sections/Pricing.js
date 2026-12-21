import React from "react";
import SectionHeading from "../common/SectionHeading";
import Pill from "../ui/Pill";
import {
  PLANS as plans,
  TRIAL_LABEL,
  TRIAL_AI_CREDITS,
  PRICE_GST_NOTE,
  AI_ACTION_NOTE,
  AI_WALLET_PACKS,
  EXTRA_SEAT_PRICE_LABEL,
} from "@/data/plans";
import { getTrialUrl } from "@/lib/crmUrl";

/**
 * Plans as three columns of a single sheet (thin rules, no cards). The
 * featured plan is inverted to ink rather than lifted with a shadow.
 */
export default function Pricing({ crmUrl, index = "06", compact = false }) {
  const trialUrl = getTrialUrl(crmUrl);

  return (
    <section id="pricing" className={`${compact ? "pt-4 pb-[var(--section-y)]" : "section-y"} scroll-mt-20`}>
      <div className="wrap">
        {!compact && (
          <SectionHeading
            index={index}
            label="Pricing"
            title="Travel CRM pricing: simple monthly plans"
            intro={`Every plan starts with a ${TRIAL_LABEL} (${TRIAL_AI_CREDITS} AI Credits included). No credit card, cancel or switch plans anytime.`}
          />
        )}

        <p className={`lg:hidden ${compact ? "mt-6" : "mt-10"} text-[12px] uppercase tracking-wider text-ink-600`}>Swipe plans →</p>
        <div className={`${compact ? "mt-3 lg:mt-6" : "mt-3 lg:mt-[clamp(48px,6vw,96px)]"} flex items-stretch overflow-x-auto snap-x snap-mandatory gap-3.5 -mx-[var(--gutter)] px-[var(--gutter)] scroll-px-[var(--gutter)] pb-2 no-scrollbar lg:grid lg:grid-cols-3 lg:gap-0 lg:mx-0 lg:px-0 lg:pb-0 lg:overflow-visible lg:border-t lg:border-ink-900`}>
          {plans.map((plan) => {
            const featured = plan.featured;
            const isContact = plan.cta === "contact";
            return (
              <article
                key={plan.name}
                {...(featured && { "data-theme": "dark" })}
                className={`w-[84vw] sm:w-[60vw] lg:w-auto shrink-0 snap-center flex flex-col p-6 sm:p-10 rounded-[var(--radius-panel)] border lg:rounded-none lg:border-0 lg:border-r last:lg:border-r-0 ${
                  featured ? "order-first lg:order-none border-ink-900 bg-ink-900 text-paper lg:-mt-px" : "border-line bg-paper-100 lg:bg-transparent"
                }`}
              >
                <p className="min-h-7">
                  {featured && <span className="t-label whitespace-nowrap rounded-full bg-accent text-ink-900 px-3 py-1">Most popular</span>}
                </p>
                <h3 className="mt-4 font-display text-[clamp(26px,2.4vw,36px)] tracking-[-0.04em] leading-none">{plan.name}</h3>
                <p className={`mt-3 text-[15px] ${featured ? "text-white/75" : "text-ink-600"}`}>{plan.blurb}</p>

                <div className="mt-8 sm:mt-10 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-display text-[clamp(56px,6vw,88px)] tracking-[-0.05em] leading-none tabular-nums">{plan.price}</span>
                  <span className={`text-[15px] ${featured ? "text-white/75" : "text-ink-600"}`}>{plan.period}</span>
                </div>
                {!isContact && (
                  <p className={`mt-2 text-[14px] ${featured ? "text-white/75" : "text-ink-600"}`}>{PRICE_GST_NOTE}</p>
                )}

                <ul className={`mt-8 sm:mt-10 flex-1 border-t ${featured ? "border-white/15" : "border-line"}`}>
                  {plan.features.map((f) => (
                    <li key={f} className={`py-3 border-b text-[14px] sm:text-[15px] ${featured ? "border-white/15 text-white/85" : "border-line text-ink-800"}`}>
                      {f}
                      {/AI [Cc]redits|AI actions/.test(f) && (
                        <span className={`mt-1 block text-[12.5px] sm:text-[14px] leading-snug ${featured ? "text-white/70" : "text-ink-600"}`}>
                          {AI_ACTION_NOTE}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>

                <div className="mt-8 sm:mt-10">
                  {isContact ? (
                    <Pill href="/contact" variant={featured ? "ghost-light" : "ghost"} wrapperClassName="w-full sm:w-auto" className="w-full sm:w-auto">Talk to sales</Pill>
                  ) : (
                    <Pill href={trialUrl} variant={featured ? "light" : "ghost"} wrapperClassName="w-full sm:w-auto" className="w-full sm:w-auto">Start free trial</Pill>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-10 rounded-[var(--radius-panel)] overflow-hidden border border-ink-900/20 bg-paper">
          <div className="p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <p className="t-label text-ink-600">AI Credits Wallet</p>
              <h3 className="mt-2 font-display text-[clamp(22px,2vw,30px)] tracking-[-0.03em] leading-tight text-ink-900">
                Top up AI Credits anytime — wallet credits never expire
              </h3>
              <p className="mt-2 text-[15px] text-ink-600 max-w-2xl">
                Monthly plan credits reset on the 1st of each month (IST). Your core CRM, leads, quotes, and manual WhatsApp chats never stop if monthly AI credits finish.
              </p>
            </div>
            <p className="text-[14px] text-ink-700 shrink-0">
              Extra team seat (Agency Growth): <strong className="text-ink-900 whitespace-nowrap">{EXTRA_SEAT_PRICE_LABEL}</strong>
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 border-t border-line">
            {AI_WALLET_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="px-5 py-4 sm:p-7 border-b lg:border-b-0 lg:border-r last:border-b-0 last:border-r-0 border-line flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-[18px] sm:text-[22px] tracking-[-0.02em] text-ink-900 tabular-nums whitespace-nowrap">
                      {pack.credits.toLocaleString("en-IN")} AI Credits
                    </span>
                    {pack.popular && (
                      <span className="t-label rounded-full bg-accent text-ink-900 px-2.5 py-0.5 text-[11px]">
                        Best value
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[13px] text-ink-600">{pack.perCredit} · Never expires</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-display text-[24px] sm:text-[28px] tracking-[-0.03em] text-ink-900 tabular-nums">
                    {pack.price}
                  </span>
                  <p className="text-[12px] text-ink-600">{PRICE_GST_NOTE}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-8 text-[14px] text-ink-600 measure">
          Prices in INR, {PRICE_GST_NOTE}. Solo Agent and Agency Growth are billed monthly after the {TRIAL_LABEL}. Payments via Razorpay. Each agency&apos;s data is isolated from every other
          account, and you can export your bookings to CSV whenever you want.
        </p>
      </div>
    </section>
  );
}
