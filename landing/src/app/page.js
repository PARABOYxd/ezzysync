import React from "react";
import Navbar from "../components/layout/Navbar";
import HomeHero from "../components/home/HomeHero";
import WorksWith from "../components/home/WorksWith";
import Problem from "../components/sections/Problem";
import FeatureZigZag from "../components/sections/FeatureZigZag";
import FlowDiagram from "../components/sections/FlowDiagram";
import WhoItsFor from "../components/home/WhoItsFor";
import Testimonials from "../components/sections/Testimonials";
import ComparisonMatrix from "../components/sections/ComparisonMatrix";
import FreeItineraryTeaser from "../components/sections/FreeItineraryTeaser";
import Pricing from "../components/sections/Pricing";
import Insights from "../components/home/Insights";
import FAQ from "../components/sections/FAQ";
import LiveDemoSection from "../components/sections/LiveDemoSection";
import FinalCta from "../components/home/FinalCta";
import Footer from "../components/layout/Footer";
import StickyWidgets from "../components/common/StickyWidgets";
import { getCrmUrl } from "@/lib/crmUrl";
import { PLAN_PRICE_RUPEES } from "@/data/plans";
import { faqData } from "@/data/landingData";
import { SITE_URL } from "@/lib/siteLinks";
import { withSeo } from "@/lib/seoOverrides";

const HOME_TITLE = "Travel CRM for Travel Agencies & Tour Operators | EzzySync";
const HOME_DESCRIPTION =
  "Travel CRM for Indian agencies and tour operators: WhatsApp leads, day-wise itineraries, branded quotes and payment tracking in one place. Start a free trial.";

export const metadata = withSeo("/", {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "https://www.ezzysync.com",
    siteName: "EzzySync Travel CRM",
    locale: "en_IN",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: HOME_TITLE, description: HOME_DESCRIPTION },
});

// The six objections that matter most on the homepage. The full list stays in
// landingData for the other pages; the FAQPage JSON-LD below must match what
// is actually rendered, so both read from this subset.
const HOME_FAQ_QUESTIONS = [
  "What is EzzySync?",
  "Can I import my existing Excel leads?",
  "Can multiple team members use EzzySync?",
  "Can I connect my WhatsApp Business number?",
  "Can I create quotations and itineraries?",
  "How much does EzzySync travel CRM cost?",
  "How does the free trial work?",
  "Can I cancel anytime?",
];
const homeFaqs = faqData.filter((item) => HOME_FAQ_QUESTIONS.includes(item.q));

export default function Home() {
  const crmUrl = getCrmUrl();

  const pageJsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": homeFaqs.map((item) => ({
        "@type": "Question",
        "name": item.q,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": item.a
        }
      }))
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      "name": "EzzySync Travel CRM",
      "publisher": { "@id": `${SITE_URL}/#organization` },
      "applicationCategory": "BusinessApplication",
      "operatingSystem": "Web",
      "url": SITE_URL,
      "image": `${SITE_URL}/opengraph-image`,
      "inLanguage": "en-IN",
      "areaServed": { "@type": "Country", "name": "India" },
      "featureList": [
        "Shared WhatsApp inbox (QR Web & Cloud API)",
        "Day-wise travel itinerary builder with PDF",
        "Branded quotations and invoices with agency GSTIN",
        "Lead management and follow-up pipeline",
        "Hotel and driver service vouchers",
        "Advance and balance payment ledger",
        "WhatsApp AI Auto-Reply (Autopilot)",
        "Bulk WhatsApp broadcasts with safe daily limits",
        "AI day-wise itinerary generator",
        "Meta Lead Ads, Google Sheets and Instagram lead sync",
        "Group tours, hotels and supplier costing"
      ],
      "description": "Travel CRM software for tour operators and travel agents in India. Capture WhatsApp leads, generate day-wise itineraries, issue branded quotations, and track bookings.",
      "offers": {
        "@type": "AggregateOffer",
        "priceCurrency": "INR",
        "lowPrice": PLAN_PRICE_RUPEES.STARTER,
        "highPrice": PLAN_PRICE_RUPEES.GROWTH,
        "offerCount": "2",
        "offers": [
          {
            "@type": "Offer",
            "name": "Starter Plan",
            "price": PLAN_PRICE_RUPEES.STARTER,
            "priceCurrency": "INR"
          },
          {
            "@type": "Offer",
            "name": "Growth Plan",
            "price": PLAN_PRICE_RUPEES.GROWTH,
            "priceCurrency": "INR"
          }
        ]
      }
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
        <HomeHero crmUrl={crmUrl} />
        <Testimonials />
        <WorksWith />
        <Problem />
        <FeatureZigZag />
        <FlowDiagram />
        <WhoItsFor />
        <ComparisonMatrix />
        <FreeItineraryTeaser />
        <Pricing crmUrl={crmUrl} />
        <Insights />
        <FAQ items={homeFaqs} />
        <LiveDemoSection crmUrl={crmUrl} />
        <FinalCta crmUrl={crmUrl} />
      </main>
      <Footer crmUrl={crmUrl} />
      <StickyWidgets crmUrl={crmUrl} />
    </div>
  );
}
