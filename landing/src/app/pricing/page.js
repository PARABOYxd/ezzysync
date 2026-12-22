import React from "react";
import PageHero, { heroPrimaryClass, heroSecondaryClass } from "@/components/common/PageHero";
import Navbar from "../../components/layout/Navbar";
import Footer from "../../components/layout/Footer";
import Pricing from "../../components/sections/Pricing";
import FAQ from "../../components/sections/FAQ";
import { faqData } from "../../data/landingData";
import { getCrmUrl } from "@/lib/crmUrl";
import {
  AI_WALLET_PACKS,
  BROADCAST_LIMITS,
  PLAN_AI_CREDITS,
  PLAN_ANNUAL_PRICES_PAISE,
  PLAN_ANNUAL_PRICE_LABEL,
  PLAN_PRICE_LABEL,
  PLAN_PRICE_RUPEES,
  PLAN_SEATS,
  PLANS,
  TRIAL_AI_CREDITS,
  TRIAL_DAYS,
  TRIAL_LABEL,
} from "@/data/plans";
import { ArrowRight } from "lucide-react";
import { withSeo } from "@/lib/seoOverrides";

export const metadata = withSeo("/pricing", {
  title: `Travel CRM Pricing India: Plans from ${PLAN_PRICE_LABEL.STARTER}/month | EzzySync`,
  description: `Travel CRM pricing: Starter ${PLAN_PRICE_LABEL.STARTER}/mo for 3 users, Growth ${PLAN_PRICE_LABEL.GROWTH}/mo for 10. Every feature on every plan, ${TRIAL_LABEL}, 2 months free yearly.`,
  alternates: {
    canonical: "/pricing",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: `Travel CRM Pricing India: Plans from ${PLAN_PRICE_LABEL.STARTER}/month | EzzySync`,
    description: `Travel CRM pricing: Starter ${PLAN_PRICE_LABEL.STARTER}/mo for 3 users, Growth ${PLAN_PRICE_LABEL.GROWTH}/mo for 10. Every feature on every plan, ${TRIAL_LABEL}, 2 months free yearly.`,
    url: "https://www.ezzysync.com/pricing",
    siteName: "EzzySync Travel CRM",
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `Travel CRM Pricing India: Plans from ${PLAN_PRICE_LABEL.STARTER}/month | EzzySync`,
    description: `Travel CRM pricing: Starter ${PLAN_PRICE_LABEL.STARTER}/mo for 3 users, Growth ${PLAN_PRICE_LABEL.GROWTH}/mo for 10. Every feature on every plan, ${TRIAL_LABEL}, 2 months free yearly.`,
  },
});

export default function PricingPage() {
  const crmUrl = getCrmUrl();
  const pricingFaqs = faqData.filter((item) => item.category === "pricing");
  const SITE = "https://www.ezzysync.com";
  // One Offer per plan per billing period, plus the AI Wallet packs, built
  // from data/plans.js so structured data always matches the visible prices.
  // Prices are before GST, so valueAddedTaxIncluded is false.
  const offer = ({ name, price, unit, description, category = "subscription" }) => ({
    "@type": "Offer",
    name,
    url: `${SITE}/pricing`,
    price: String(price),
    priceCurrency: "INR",
    availability: "https://schema.org/InStock",
    category,
    description,
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: String(price),
      priceCurrency: "INR",
      valueAddedTaxIncluded: false,
      ...(unit && {
        unitCode: unit,
        referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: unit },
      }),
    },
  });
  const planOffers = PLANS.filter((p) => p.cta === "trial").flatMap((p) => [
    offer({
      name: `${p.name} (monthly)`,
      price: PLAN_PRICE_RUPEES[p.id],
      unit: "MON",
      description: `${p.name}: ${PLAN_SEATS[p.id].included} team logins, ${PLAN_AI_CREDITS[p.id].toLocaleString("en-IN")} AI Credits a month, every feature included. Plus 18% GST.`,
    }),
    offer({
      name: `${p.name} (yearly, 2 months free)`,
      price: PLAN_ANNUAL_PRICES_PAISE[p.id] / 100,
      unit: "ANN",
      description: `${p.name} billed yearly: 12 months for the price of 10. Plus 18% GST.`,
    }),
  ]);
  const walletOffers = AI_WALLET_PACKS.map((pack) =>
    offer({
      name: `AI Wallet: ${pack.credits.toLocaleString("en-IN")} AI Credits`,
      price: pack.priceInPaise / 100,
      category: "add-on",
      description: `${pack.credits.toLocaleString("en-IN")} AI Credits top-up that never expires. Plus 18% GST.`,
    })
  );
  const allOffers = [...planOffers, ...walletOffers];

  const pageJsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://www.ezzysync.com/" },
        { "@type": "ListItem", "position": 2, "name": "Pricing", "item": "https://www.ezzysync.com/pricing" }
      ]
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      "@id": "https://www.ezzysync.com/#software",
      "name": "EzzySync Travel CRM",
      "publisher": { "@id": "https://www.ezzysync.com/#organization" },
      "applicationCategory": "BusinessApplication",
      "operatingSystem": "Web",
      "url": "https://www.ezzysync.com/pricing",
      "description": `Travel CRM for Indian agencies and tour operators. ${TRIAL_LABEL}, then Starter or Growth, billed monthly or yearly in INR, exclusive of 18% GST.`,
      // Built from the same PLANS/PLAN_PRICE_RUPEES the cards render, so the
      // structured data always matches the visible prices. Enterprise has no
      // public price, so it is not listed as an Offer (a "0" price would read
      // as a free plan).
      "offers": {
        "@type": "AggregateOffer",
        "priceCurrency": "INR",
        "lowPrice": PLAN_PRICE_RUPEES.STARTER,
        "highPrice": String(PLAN_ANNUAL_PRICES_PAISE.GROWTH / 100),
        "offerCount": String(allOffers.length),
        "offers": allOffers,
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": pricingFaqs.map((item) => ({
        "@type": "Question",
        "name": item.q,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": item.a
        }
      }))
    }
  ];

  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(pageJsonLd) }}
      />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <PageHero
          label="Pricing"
          title="Travel CRM pricing in India: every feature on every plan"
          intro={`Try everything in Growth free for ${TRIAL_DAYS} days with ${TRIAL_AI_CREDITS} AI Credits included, then pick the plan that fits your team. Pay yearly and get 2 months free. Top up your AI Wallet anytime: wallet credits never expire.`}
          facts={[TRIAL_LABEL, `${TRIAL_AI_CREDITS} AI Credits included`, "No card required", "2 months free yearly"]}
          actions={
            <a href={`${crmUrl}/register`} className={heroPrimaryClass}>
              Start free trial <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
          }
        />
        <Pricing crmUrl={crmUrl} index="" compact />
        <PlanCompareTable />
        <FAQ items={pricingFaqs} heading="Pricing questions, answered" index="" />
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}

const COMPARE_ROWS = [
  ["Monthly price (+ 18% GST)", PLAN_PRICE_LABEL.STARTER, PLAN_PRICE_LABEL.GROWTH],
  ["Yearly price (2 months free)", PLAN_ANNUAL_PRICE_LABEL.STARTER, PLAN_ANNUAL_PRICE_LABEL.GROWTH],
  ["Team logins included", String(PLAN_SEATS.STARTER.included), String(PLAN_SEATS.GROWTH.included)],
  ["Extra user", `${PLAN_SEATS.STARTER.extraLabel} (up to ${PLAN_SEATS.STARTER.max})`, PLAN_SEATS.GROWTH.extraLabel],
  ["AI Credits / month", PLAN_AI_CREDITS.STARTER.toLocaleString("en-IN"), PLAN_AI_CREDITS.GROWTH.toLocaleString("en-IN")],
  ["Document storage", "5 GB", "25 GB"],
  ["WhatsApp broadcasts / day", `${BROADCAST_LIMITS.qrPerDay} (QR) · ${BROADCAST_LIMITS.cloudApiPerDay.toLocaleString("en-IN")} (Cloud API)`, `${BROADCAST_LIMITS.qrPerDay} (QR) · ${BROADCAST_LIMITS.cloudApiPerDay.toLocaleString("en-IN")} (Cloud API)`],
  ["AI Autopilot, broadcasts, group tours, Meta & Sheets sync", "Included", "Included"],
  ["Support", "WhatsApp & email", "Priority WhatsApp"],
];

/** Plain HTML table: readable by search engines and eligible for table snippets. */
function PlanCompareTable() {
  return (
    <section className="pb-[var(--section-y)]" aria-labelledby="compare-plans">
      <div className="wrap">
        <h2 id="compare-plans" className="font-display text-[clamp(26px,2.6vw,40px)] tracking-[-0.03em] leading-tight text-ink-900">
          Starter vs Growth: compare travel CRM plans
        </h2>
        <p className="mt-3 text-[15px] text-ink-600 max-w-2xl">
          Both plans include every feature. The difference is team size, AI Credits and storage.
        </p>
        <div className="mt-8">
          <table className="w-full table-fixed text-left text-[13px] sm:text-[15px] leading-snug border-t border-ink-900">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="w-[38%] sm:w-[44%] py-3 pr-3 sm:pr-4 font-medium text-ink-600">Plan</th>
                <th scope="col" className="py-3 px-2 sm:px-4 font-display text-[16px] sm:text-[18px] text-ink-900">Starter</th>
                <th scope="col" className="py-3 pl-2 sm:pl-4 font-display text-[16px] sm:text-[18px] text-ink-900">Growth</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map(([label, a, b]) => (
                <tr key={label} className="border-b border-line align-top">
                  <th scope="row" className="py-3 pr-3 sm:pr-4 font-normal text-ink-600">{label}</th>
                  <td className="py-3 px-2 sm:px-4 text-ink-900 tabular-nums break-words">{a}</td>
                  <td className="py-3 pl-2 sm:pl-4 text-ink-900 tabular-nums break-words">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
