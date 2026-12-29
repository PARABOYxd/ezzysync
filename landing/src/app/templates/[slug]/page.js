import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, Download } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import FAQ from "@/components/sections/FAQ";
import Pill from "@/components/ui/Pill";
import TripCostCalculator from "@/components/tools/TripCostCalculator";
import { RichText } from "@/components/seo/DeepDive";
import { getTemplate, templates } from "@/content/templates";
import { getCrmUrl, getTrialUrl } from "@/lib/crmUrl";
import { linkLabel, SITE_URL } from "@/lib/siteLinks";
import { withSeo } from "@/lib/seoOverrides";
import { TRIAL_LABEL } from "@/data/plans";

export const dynamicParams = false;

export function generateStaticParams() {
  return templates.map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const t = getTemplate(slug);
  if (!t) return {};
  const path = `/templates/${t.slug}`;
  return withSeo(path, {
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: { canonical: path },
    openGraph: { title: t.metaTitle, description: t.metaDescription, url: `${SITE_URL}${path}`, siteName: "EzzySync", type: "website" },
    twitter: { card: "summary_large_image", title: t.metaTitle, description: t.metaDescription },
  });
}

export default async function TemplatePage({ params }) {
  const { slug } = await params;
  const t = getTemplate(slug);
  if (!t) notFound();
  const crmUrl = getCrmUrl();
  const fileType = t.file.endsWith(".docx") ? "Word" : "Excel";

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Templates", item: `${SITE_URL}/templates` },
        { "@type": "ListItem", position: 3, name: t.label, item: `${SITE_URL}/templates/${t.slug}` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: t.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <section className="pt-[clamp(40px,7vw,112px)] pb-[clamp(48px,6vw,88px)] border-b border-line">
          <div className="wrap">
            <nav aria-label="Breadcrumb" className="t-label text-ink-600">
              <ol className="flex flex-wrap items-center gap-2.5">
                <li><Link href="/" className="inline-flex items-center min-h-11 hover:text-ink-900"><span className="link-line">Home</span></Link></li>
                <li aria-hidden="true">/</li>
                <li><Link href="/templates" className="inline-flex items-center min-h-11 hover:text-ink-900"><span className="link-line">Templates</span></Link></li>
                <li aria-hidden="true">/</li>
                <li className="text-ink-900" aria-current="page">{t.label}</li>
              </ol>
            </nav>
            <h1 className="t-h1 mt-8 text-ink-900 max-w-[20ch] text-balance">{t.h1}</h1>
            <p className="mt-10 t-lead text-ink-600 max-w-2xl">{t.intro}</p>
            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
              <a href={`/downloads/${t.file}`} download className="btn-pill">
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Download the {fileType} file</span>
              </a>
              <span className="text-[15px] text-ink-600">Free. No email needed.</span>
            </div>
          </div>
        </section>

        {t.calculator && (
          <section className="section-y border-b border-line" aria-labelledby="calculator">
            <div className="wrap">
              <h2 id="calculator" className="t-h2 text-ink-900">Calculate the price now</h2>
              <p className="mt-6 mb-10 text-[17px] leading-relaxed text-ink-600 max-w-[68ch]">
                The figures below are an example: 12 people, 3 nights, one tempo traveller. Replace them with yours.
              </p>
              <TripCostCalculator />
            </div>
          </section>
        )}

        <section className="section-y">
          <div className="wrap">
            <h2 className="t-h2 text-ink-900">{t.contentsTitle}</h2>
            <dl className="mt-10 border-t border-line">
              {t.contents.map(([name, text]) => (
                <div key={name} className="grid-12 gap-y-1 py-5 border-b border-line">
                  <dt className="col-span-12 md:col-span-4 text-[17px] font-medium text-ink-900">{name}</dt>
                  <dd className="col-span-12 md:col-span-8 text-[17px] leading-relaxed text-ink-600">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="section-y border-t border-line">
          <div className="wrap">
            <h2 className="t-h2 text-ink-900">{t.useTitle}</h2>
            <ol className="mt-10 border-t border-line max-w-[820px]">
              {t.use.map((step, i) => (
                <li key={step.slice(0, 40)} className="flex gap-5 py-5 border-b border-line text-[17px] leading-relaxed text-ink-900">
                  <span className="t-label text-ink-600 pt-1.5 w-5 shrink-0 tabular-nums">{i + 1}</span>
                  <span><RichText text={step} /></span>
                </li>
              ))}
            </ol>
            {t.note && <p className="mt-6 text-[15px] leading-relaxed text-ink-600 max-w-[68ch]">{t.note}</p>}
          </div>
        </section>

        <section data-theme="dark" className="section-y bg-ink-900 text-paper">
          <div className="wrap">
            <h2 className="t-h2">{t.upgradeTitle}</h2>
            <p className="mt-8 t-lead text-white/75 max-w-2xl">
              <RichText text={t.upgrade} linkClassName="text-paper link-line" />
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Pill href={getTrialUrl(crmUrl)} variant="light">Start free trial</Pill>
              <span className="text-[15px] text-white/65">{TRIAL_LABEL}, no credit card</span>
            </div>
          </div>
        </section>

        <FAQ items={t.faqs} heading="Questions" />

        <section className="section-y border-t border-line">
          <div className="wrap">
            <h2 className="t-h3 text-ink-900">Related</h2>
            <ul className="mt-6 border-t border-line max-w-[820px]">
              {t.related.map((href) => (
                <li key={href} className="border-b border-line">
                  <Link href={href} className="group flex items-center justify-between gap-4 py-4 text-[17px] text-ink-900">
                    <span className="link-line">{linkLabel(href) || href}</span>
                    <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className="w-5 h-5 shrink-0 transition-transform duration-500 group-hover:translate-x-1 group-hover:-translate-y-1" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
