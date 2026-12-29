import React from "react";
import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import PageHero from "@/components/common/PageHero";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Pill from "@/components/ui/Pill";
import FAQ from "@/components/sections/FAQ";
import { getCrmUrl, getTrialUrl } from "@/lib/crmUrl";
import { SITE_URL, linkLabel } from "@/lib/siteLinks";
import { withSeo } from "@/lib/seoOverrides";
import { PLAN_PRICE_MONTHLY, TRIAL_LABEL } from "@/data/plans";
import { ProseSection, WorkedExample, plainText } from "./DeepDive";

/** Metadata for any /compare/* page built from content/comparePages.js. */
export function comparePageMetadata(page) {
  const path = `/compare/${page.slug}`;
  return withSeo(path, {
    title: page.metaTitle,
    description: page.metaDescription,
    alternates: { canonical: path },
    openGraph: { title: page.metaTitle, description: page.metaDescription, url: `${SITE_URL}${path}`, siteName: "EzzySync", type: "article" },
    twitter: { card: "summary_large_image", title: page.metaTitle, description: page.metaDescription },
  });
}

/**
 * One layout for every comparison page: side-by-side table, the honest
 * "X is enough if…" split, the long-form problem / workflow / worked example,
 * FAQs (with FAQPage JSON-LD) and links to related features and pricing.
 */
export default function ComparePageView({ page }) {
  const crmUrl = getCrmUrl();
  const trialUrl = getTrialUrl(crmUrl);
  const path = `/compare/${page.slug}`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: page.label, item: `${SITE_URL}${path}` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: plainText(f.a) } })),
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <PageHero
          code="Compare"
          label={page.label}
          title={page.h1}
          intro={page.intro}
          actions={
            <>
              <Pill href={trialUrl}>Start free trial</Pill>
              <Pill href="/pricing" variant="ghost" arrow={false}>See pricing</Pill>
            </>
          }
        />

        <section className="section-y">
          <div className="wrap">
            <p className="t-label text-ink-600">(01) Side by side</p>
            <h2 className="t-h2 mt-6 text-ink-900">EzzySync and {page.other}, row by row</h2>
            <div className="mt-10 overflow-x-auto rounded-2xl border border-line bg-white">
              <table className="w-full text-left text-[15px] min-w-[600px]">
                <thead className="border-b border-line text-ink-900">
                  <tr>
                    <th scope="col" className="p-4 font-medium w-1/4"><span className="sr-only">Capability</span></th>
                    <th scope="col" className="p-4 font-medium">EzzySync</th>
                    <th scope="col" className="p-4 font-medium">{page.other}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {page.rows.map(([what, ours, theirs]) => (
                    <tr key={what}>
                      <th scope="row" className="p-4 font-medium text-ink-900 align-top">{what}</th>
                      <td className="p-4 text-ink-900 align-top">{ours}</td>
                      <td className="p-4 text-ink-600 align-top">{theirs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {page.checked && (
              <p className="mt-6 text-[15px] leading-relaxed text-ink-600 max-w-[72ch]">
                Details about {page.other} are from its own public pages, read on {page.checked.on}:{" "}
                {page.checked.sources.map(([name, href], i) => (
                  <React.Fragment key={href}>
                    {i > 0 && ", "}
                    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-ink-900 link-line">{name}</a>
                  </React.Fragment>
                ))}
                . Plans change, so check there before you decide. {page.other}{" "}
                is a trademark of its owner; we aren&apos;t connected to it.
              </p>
            )}
          </div>
        </section>

        {page.story?.problem && (
          <ProseSection label="(02) The problem" title={page.story.problemTitle} paragraphs={page.story.problem} className="section-y border-t border-line" />
        )}

        <section className="section-y border-t border-line">
          <div className="wrap grid grid-cols-1 md:grid-cols-2 gap-12">
            <div>
              <h2 className="t-h3 text-ink-900">{page.enoughTitle || `${page.other} is enough if…`}</h2>
              <ul className="mt-6 border-t border-line">
                {page.enough.map((x) => (
                  <li key={x} className="flex gap-3 py-4 border-b border-line text-[16px] text-ink-600">
                    <Check className="w-5 h-5 text-ink-600 shrink-0 mt-0.5" aria-hidden="true" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="t-h3 text-ink-900">{page.switchTitle || "Time for a travel CRM when…"}</h2>
              <ul className="mt-6 border-t border-line">
                {page.switchWhen.map((x) => (
                  <li key={x} className="flex gap-3 py-4 border-b border-line text-[16px] text-ink-900">
                    <Check className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {page.story?.workflow && (
          <ProseSection label="(03) In practice" title={page.story.workflowTitle} paragraphs={page.story.workflow} className="section-y border-t border-line" />
        )}

        {page.example && <WorkedExample example={page.example} label="(04) Worked example" />}

        <FAQ items={page.faqs.map((f) => ({ ...f, a: plainText(f.a) }))} heading="Questions" index="05" bgClass="border-t border-line" />

        <section className="section-y border-t border-line">
          <div className="wrap grid-12 gap-y-14">
            <div className="col-span-12 lg:col-span-7">
              <p className="t-label text-ink-600">Start today</p>
              <h2 className="t-h2 mt-6 text-ink-900">Try it with your own inquiries</h2>
              <p className="mt-8 t-lead text-ink-600 max-w-xl">
                {TRIAL_LABEL}, no credit card. Plans from {PLAN_PRICE_MONTHLY.STARTER}.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <Pill href={trialUrl}>Start free trial</Pill>
                <Pill href="/pricing" variant="ghost" arrow={false}>See pricing</Pill>
              </div>
            </div>
            <nav aria-label="Related pages" className="col-span-12 lg:col-start-9 lg:col-span-4 self-end">
              <h2 className="t-label !font-sans !tracking-[0.14em] text-ink-600">Related</h2>
              <ul className="mt-6 border-t border-line">
                {page.related.map((href) => (
                  <li key={href} className="border-b border-line">
                    <Link href={href} className="group flex items-center justify-between gap-4 py-4 text-[17px] text-ink-900">
                      <span className="link-line">{linkLabel(href) || href}</span>
                      <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className="w-5 h-5 shrink-0 transition-transform duration-500 group-hover:translate-x-1 group-hover:-translate-y-1" />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </section>
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
