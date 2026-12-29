import React from "react";
import Link from "next/link";
import PageHero from "@/components/common/PageHero";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import FAQ from "@/components/sections/FAQ";
import Pill from "@/components/ui/Pill";
import { RichText } from "@/components/seo/DeepDive";
import { getCrmUrl, getTrialUrl } from "@/lib/crmUrl";
import { waLink } from "@/lib/contact";
import { SITE_URL } from "@/lib/siteLinks";
import { withSeo } from "@/lib/seoOverrides";
import { TRIAL_LABEL } from "@/data/plans";
import { integrationFaqs, integrationGroups, notConnected } from "@/content/integrations";

const title = "Travel CRM Integrations: WhatsApp, Meta & Sheets | EzzySync";
const description =
  "What EzzySync connects to: WhatsApp, Instagram DMs, Meta lead ads, Google Sheets, your website form and Excel. What each needs, and what isn't connected.";

export const metadata = withSeo("/integrations", {
  title,
  description,
  alternates: { canonical: "/integrations" },
  openGraph: { title, description, url: `${SITE_URL}/integrations`, siteName: "EzzySync", type: "website" },
  twitter: { card: "summary_large_image", title, description },
});

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Integrations", item: `${SITE_URL}/integrations` },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: integrationFaqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
];

export default function IntegrationsPage() {
  const crmUrl = getCrmUrl();
  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <PageHero
          label="Integrations"
          title="Connect the tools your agency already uses"
          intro="Inquiries from WhatsApp, Instagram, ads, sheets and your website land in one travel CRM. Here is what each connection does, what you need for it, and what we don't connect to yet."
          actions={
            <>
              <Pill href={getTrialUrl(crmUrl)}>Start free trial</Pill>
              <Pill href={waLink("Hi EzzySync, I want to check if my tools connect with the CRM.")} variant="ghost">Ask about your setup</Pill>
            </>
          }
        />

        {integrationGroups.map((group) => (
          <section key={group.title} className="section-y border-b border-line">
            <div className="wrap">
              <h2 className="t-h2 text-ink-900 max-w-[22ch]">{group.title}</h2>
              <p className="mt-6 t-lead text-ink-600 max-w-2xl">{group.intro}</p>
              <ul className="mt-[clamp(40px,5vw,72px)] border-t border-ink-900">
                {group.items.map((item) => (
                  <li key={item.name} className="grid-12 gap-y-4 py-8 border-b border-line">
                    <h3 className="col-span-12 md:col-span-4 t-h3 text-ink-900">
                      <Link href={item.href} className="link-line">{item.name}</Link>
                    </h3>
                    <p className="col-span-12 md:col-span-4 text-[17px] leading-relaxed text-ink-900">{item.does}</p>
                    <p className="col-span-12 md:col-span-4 text-[16px] leading-relaxed text-ink-600">
                      <span className="font-medium text-ink-900">You need: </span>
                      <RichText text={item.need} />
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}

        <section className="section-y">
          <div className="wrap grid-12 gap-y-8">
            <div className="col-span-12 lg:col-span-5">
              <h2 className="t-h2 text-ink-900 max-w-[14ch]">Not connected today</h2>
              <p className="mt-6 text-[17px] leading-relaxed text-ink-600 max-w-md">
                If one of these is a must for your agency, tell us before you buy. This is how agencies handle it for now.
              </p>
            </div>
            <dl className="col-span-12 lg:col-start-7 lg:col-span-6 border-t border-ink-900">
              {notConnected.map(([name, instead]) => (
                <div key={name} className="py-5 border-b border-line">
                  <dt className="text-[17px] font-medium text-ink-900">{name}</dt>
                  <dd className="mt-1.5 text-[16px] leading-relaxed text-ink-600">{instead}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <FAQ items={integrationFaqs} heading="Questions" index="" bgClass="border-t border-line" />

        <section className="section-y border-t border-line">
          <div className="wrap">
            <h2 className="t-h2 text-ink-900 max-w-[18ch]">Connect one channel and see your first lead arrive</h2>
            <p className="mt-6 t-lead text-ink-600 max-w-xl">{TRIAL_LABEL}, no credit card. Start with WhatsApp or your old Excel sheet.</p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Pill href={getTrialUrl(crmUrl)}>Start free trial</Pill>
              <Pill href="/pricing" variant="ghost">See pricing</Pill>
            </div>
          </div>
        </section>
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
