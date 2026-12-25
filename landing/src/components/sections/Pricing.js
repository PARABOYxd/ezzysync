import React from "react";
import SectionHeading from "../common/SectionHeading";
import Pill from "../ui/Pill";
import {
  PLANS as plans,
  TRIAL_LABEL,
  TRIAL_AI_CREDITS,
  PRICE_GST_NOTE,
  AI_CREDIT_COSTS,
  AI_CHAT_NOTE,
  PLAN_END_RULES,
  AI_WALLET_PACKS,
  TRIAL_PLAN_NAME,
  INCLUDED_FEATURES,
  BROADCAST_NOTE,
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
            intro={`Every feature is on every plan. Plans differ only in team size, AI Credits and storage. Start with a ${TRIAL_LABEL} of ${TRIAL_PLAN_NAME} with ${TRIAL_AI_CREDITS} AI Credits, no credit card.`}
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
                  <p className={`mt-2 text-[14px] ${featured ? "text-white/75" : "text-ink-600"}`}>
                    {PRICE_GST_NOTE}
                    {plan.annual && <span className="block mt-1">{plan.annual}</span>}
                  </p>
                )}

                {plan.featuresIntro && (
                  <p className={`mt-8 sm:mt-10 t-label ${featured ? "text-white/70" : "text-ink-600"}`}>{plan.featuresIntro}</p>
                )}
                <ul className={`${plan.featuresIntro ? "mt-3" : "mt-8 sm:mt-10"} flex-1 border-t ${featured ? "border-white/15" : "border-line"}`}>
                  {plan.features.map((f) => (
                    <li key={f} className={`py-3 border-b text-[14px] sm:text-[15px] ${featured ? "border-white/15 text-white/85" : "border-line text-ink-800"}`}>
                      {f}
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

        <div className="mt-10 rounded-[var(--radius-panel)] border border-line bg-paper-100 p-5 sm:p-8">
          <p className="t-label text-ink-600">Included in every plan</p>
          <h3 className="mt-2 font-display text-[clamp(22px,2vw,30px)] tracking-[-0.03em] leading-tight text-ink-900">
            No locked features. Starter gets everything Growth gets.
          </h3>
          <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 border-t border-line">
            {INCLUDED_FEATURES.map((f) => (
              <li key={f} className="py-3 border-b border-line text-[14px] sm:text-[15px] text-ink-800 flex gap-2.5">
                <span aria-hidden="true" className="text-accent">✓</span>
                {f}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13.5px] text-ink-600 leading-relaxed max-w-3xl">{BROADCAST_NOTE}</p>
        </div>

        <div className="mt-6 rounded-[var(--radius-panel)] overflow-hidden border border-ink-900/20 bg-paper">
          <div className="p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <p className="t-label text-ink-600">AI Credits Wallet</p>
              <h3 className="mt-2 font-display text-[clamp(22px,2vw,30px)] tracking-[-0.03em] leading-tight text-ink-900">
                Top up AI Credits anytime — wallet credits never expire
              </h3>
              <p className="mt-2 text-[15px] text-ink-600 max-w-2xl">
                Your plan&apos;s monthly credits are used first and reset on the 1st of each month (IST); wallet credits are used after that. If AI credits run out, your CRM, leads, quotes and manual WhatsApp chats keep working.
              </p>
              <p className="mt-2 text-[15px] text-ink-600 max-w-2xl">{AI_CHAT_NOTE}</p>
            </div>
          </div>

          <dl className="grid grid-cols-2 lg:grid-cols-4 border-t border-line">
            {AI_CREDIT_COSTS.map((c) => (
              <div key={c.action} className="px-5 py-4 sm:px-7 border-b lg:border-b-0 border-r last:border-r-0 [&:nth-child(2)]:border-r-0 lg:[&:nth-child(2)]:border-r border-line">
                <dt className="text-[13px] text-ink-600 leading-snug">{c.action}</dt>
                <dd className="mt-1 font-display text-[18px] sm:text-[20px] tracking-[-0.02em] text-ink-900 tabular-nums">
                  {c.credits} {c.credits === 1 ? "credit" : "credits"}
                </dd>
              </div>
            ))}
          </dl>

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
                        Recommended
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

        <div className="mt-6 rounded-[var(--radius-panel)] border border-line bg-paper-100 p-5 sm:p-8">
          <p className="t-label text-ink-600">When a plan or trial ends</p>
          <h3 className="mt-2 font-display text-[clamp(22px,2vw,30px)] tracking-[-0.03em] leading-tight text-ink-900">
            Your data stays safe, and nothing is charged automatically.
          </h3>
          <dl className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-x-8 border-t border-line">
            {PLAN_END_RULES.map((r) => (
              <div key={r.when} className="py-4 border-b border-line">
                <dt className="text-[15px] font-medium text-ink-900">{r.when}</dt>
                <dd className="mt-1 text-[14px] text-ink-600 leading-relaxed">{r.what}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="mt-8 text-[14px] text-ink-600 measure">
          Prices in INR, exclusive of 18% GST. Starter and Growth are billed monthly, or yearly with 2 months free, after the {TRIAL_LABEL}. Payments via Razorpay. Each agency&apos;s data is isolated from every other
          account, and you can export your bookings to CSV whenever you want.
        </p>
      </div>
    </section>
  );
}
