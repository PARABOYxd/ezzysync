import React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import PageHero from "@/components/common/PageHero";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Pill from "@/components/ui/Pill";
import { getCrmUrl } from "@/lib/crmUrl";
import { SITE_URL } from "@/lib/siteLinks";
import { withSeo } from "@/lib/seoOverrides";
import { otherResources, templates } from "@/content/templates";

const title = "Free Templates for Travel Agents & Tour Operators | EzzySync";
const description =
  "Free Excel and Word templates for travel agencies: tour cost calculator, hotel voucher, GST invoice format, hotel rate sheet and lead tracker. No sign-up.";

export const metadata = withSeo("/templates", {
  title,
  description,
  alternates: { canonical: "/templates" },
  openGraph: { title, description, url: `${SITE_URL}/templates`, siteName: "EzzySync", type: "website" },
  twitter: { card: "summary_large_image", title, description },
});

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Templates", item: `${SITE_URL}/templates` },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: templates.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.label, url: `${SITE_URL}/templates/${t.slug}` })),
  },
];

function Row({ href, title: name, kind, body }) {
  return (
    <li className="border-b border-line">
      <Link href={href} className="group grid-12 gap-y-2 py-8 items-baseline">
        <h3 className="col-span-12 md:col-span-5 t-h3 text-ink-900">{name}</h3>
        <p className="col-span-11 md:col-span-6 text-[17px] leading-relaxed text-ink-600">
          <span className="block t-label text-ink-600 mb-1">{kind}</span>
          {body}
        </p>
        <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className="col-span-1 justify-self-end w-6 h-6 transition-transform duration-500 group-hover:translate-x-1 group-hover:-translate-y-1" />
      </Link>
    </li>
  );
}

export default function TemplatesPage() {
  const crmUrl = getCrmUrl();
  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <PageHero
          label="Free templates"
          title="Free templates for travel agents"
          intro="The sheets and documents an agency needs every week, ready to edit. Download them without an email address, change the name at the top and use them as your own."
          actions={<Pill href="/templates/tour-package-cost-calculator">Open the cost calculator</Pill>}
        />
        <section className="section-y">
          <div className="wrap">
            <h2 className="t-h2 text-ink-900">Downloads</h2>
            <ul className="mt-10 border-t border-line">
              {templates.map((t) => (
                <Row key={t.slug} href={`/templates/${t.slug}`} title={t.label} kind={t.kind} body={t.card} />
              ))}
            </ul>
          </div>
        </section>
        <section className="section-y border-t border-line">
          <div className="wrap">
            <h2 className="t-h2 text-ink-900">More free tools and formats</h2>
            <ul className="mt-10 border-t border-line">
              {otherResources.map((r) => (
                <Row key={r.href} {...r} />
              ))}
            </ul>
            <p className="mt-10 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">
              Filling the same details into a voucher, an invoice and a sheet?{" "}
              <Link href="/features" className="text-ink-900 link-line">See how EzzySync makes them from one booking</Link>.
            </p>
          </div>
        </section>
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
