import React from "react";
import PageHero, { heroPrimaryClass, heroSecondaryClass } from "@/components/common/PageHero";
import Navbar from "../../components/layout/Navbar";
import Footer from "../../components/layout/Footer";
import Pricing from "../../components/sections/Pricing";
import FAQ from "../../components/sections/FAQ";
import { faqData } from "../../data/landingData";
import { getCrmUrl } from "@/lib/crmUrl";
import { PLANS, PLAN_PRICE_RUPEES, PRICE_GST_NOTE, TRIAL_AI_CREDITS, TRIAL_DAYS, TRIAL_LABEL } from "@/data/plans";
import { ArrowRight } from "lucide-react";
import { withSeo } from "@/lib/seoOverrides";

export const metadata = withSeo("/pricing", {
  title: "Travel CRM Pricing — EzzySync Plans & Free Trial",
  description: `EzzySync pricing: ${TRIAL_LABEL} with full Growth access, then Starter (3 users), Growth (10 users) or Enterprise. Yearly: 2 months free.`,
  alternates: {
    canonical: "/pricing",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Travel CRM Pricing — EzzySync Plans & Free Trial",
    description: `EzzySync pricing: ${TRIAL_LABEL} with full Growth access, then Starter (3 users), Growth (10 users) or Enterprise. Yearly: 2 months free.`,
    url: "https://www.ezzysync.com/pricing",
    siteName: "EzzySync Travel CRM",
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Travel CRM Pricing — EzzySync Plans & Free Trial",
    description: `EzzySync pricing: ${TRIAL_LABEL} with full Growth access, then Starter (3 users), Growth (10 users) or Enterprise. Yearly: 2 months free.`,
  },
});

export default function PricingPage() {
  const crmUrl = getCrmUrl();
  const pricingFaqs = faqData.filter((item) => item.category === "pricing");
  const pricedOffers = [
    { name: PLANS[0].name, price: PLAN_PRICE_RUPEES.STARTER },
    { name: PLANS[1].name, price: PLAN_PRICE_RUPEES.GROWTH },
  ].map(({ name, price }) => ({
    "@type": "Offer",
    "name": name,
    "url": "https://www.ezzysync.com/pricing",
    "price": price,
    "priceCurrency": "INR",
    "availability": "https://schema.org/InStock",
    "category": "subscription",
    "description": `${name}: ₹${Number(price).toLocaleString("en-IN")} a month ${PRICE_GST_NOTE}.`,
    "priceSpecification": {
      "@type": "UnitPriceSpecification",
      "price": price,
      "priceCurrency": "INR",
      "valueAddedTaxIncluded": false,
      "unitCode": "MON",
      "referenceQuantity": { "@type": "QuantitativeValue", "value": 1, "unitCode": "MON" },
    },
  }));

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
        "highPrice": PLAN_PRICE_RUPEES.GROWTH,
        "offerCount": String(pricedOffers.length),
        "offers": pricedOffers,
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
          title="Travel CRM pricing for every agency size"
          intro={`Try everything in Growth free for ${TRIAL_DAYS} days with ${TRIAL_AI_CREDITS} AI Credits included, then pick the plan that fits your team. Pay yearly and get 2 months free. Top up your AI Wallet anytime: wallet credits never expire.`}
          facts={[TRIAL_LABEL, `${TRIAL_AI_CREDITS} AI Credits included`, "No card required"]}
          actions={
            <a href={`${crmUrl}/register`} className={heroPrimaryClass}>
              Start free trial <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
          }
        />
        <Pricing crmUrl={crmUrl} index="" compact />
        <FAQ items={pricingFaqs} heading="Pricing questions, answered" index="" />
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
