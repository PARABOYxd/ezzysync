import React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getLoginUrl } from "@/lib/crmUrl";
import { featuresByGroup, solutionPages } from "@/content/seoPages";
import { comparePages } from "@/content/comparePages";
import { templates } from "@/content/templates";
import { waLink, DISPLAY_PHONE, TEL_PHONE, SUPPORT_EMAIL, SUPPORT_HOURS } from "@/lib/contact";

const SOCIALS = [
  { href: "https://www.instagram.com/ezzysync", label: "Instagram" },
  { href: "https://www.facebook.com/share/1BtkdG3H7G/", label: "Facebook" },
  { href: waLink(), label: "WhatsApp" },
];

function Column({ title, children }) {
  return (
    <div>
      <p className="t-label text-white/60">{title}</p>
      <ul className="mt-4 text-[15px] text-white/80">{children}</ul>
    </div>
  );
}

// 44px tall rows for touch; the underline sits on the text, not the box.
const linkCls = "inline-flex items-center min-h-11 py-1.5 leading-snug hover:text-paper";

export default function Footer({ crmUrl }) {
  const loginUrl = getLoginUrl(crmUrl);

  return (
    <footer data-theme="dark" className="bg-ink-900 text-paper">
      <div className="wrap pt-[clamp(96px,10vw,160px)] pb-10">
        {/* Headline contact */}
        <p className="t-label text-white/60">Write to us</p>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          data-cursor="Write"
          className="group mt-6 inline-flex items-end gap-4 min-h-11 py-1 t-h2 text-paper hover:text-accent transition-colors duration-500 break-all sm:break-normal"
        >
          {SUPPORT_EMAIL}
          <ArrowUpRight
            aria-hidden="true"
            strokeWidth={1.25}
            className="w-[0.6em] h-[0.6em] mb-[0.1em] shrink-0 transition-transform duration-500 group-hover:translate-x-2 group-hover:-translate-y-2"
          />
        </a>

        <div className="mt-[clamp(72px,8vw,128px)] pt-12 border-t border-white/15 grid gap-12 grid-cols-2 md:grid-cols-3 lg:grid-cols-12">
          {/* Office */}
          <div className="col-span-2 md:col-span-3 lg:col-span-4 space-y-4">
            <div>
              <p className="t-label text-white/60">Office</p>
              <address className="mt-6 not-italic text-[17px] leading-relaxed text-white/80">
                EzzySync Technologies
                <br />
                India · 100% cloud
                <br />
                {SUPPORT_HOURS}
              </address>
            </div>
            <ul className="text-[15px] text-white/80">
              <li><a href={`tel:${TEL_PHONE}`} className={linkCls}><span className="link-line">Sales {DISPLAY_PHONE}</span></a></li>
              <li>
                <a href={waLink()} target="_blank" rel="noopener noreferrer" className={linkCls}>
                  <span className="link-line">WhatsApp {DISPLAY_PHONE}</span>
                </a>
              </li>
              {SOCIALS.map((s) => (
                <li key={s.label}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className={linkCls}><span className="link-line">{s.label}</span></a>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-3">
            <Column title="Features">
              <li><Link href="/features" className={linkCls}><span className="link-line">All features</span></Link></li>
              {/* The main page of each group; /features lists every one. */}
              {featuresByGroup.map(({ pages: [p] }) => (
                <li key={p.slug}><Link href={`/features/${p.slug}`} className={linkCls}><span className="link-line">{p.label}</span></Link></li>
              ))}
              <li><Link href="/integrations" className={linkCls}><span className="link-line">Integrations</span></Link></li>
            </Column>
            <div className="mt-10" />
            <Column title="Free tools">
              <li><Link href="/free-itinerary-builder" className={linkCls}><span className="link-line">Free itinerary builder</span></Link></li>
              {templates.map((t) => (
                <li key={t.slug}><Link href={`/templates/${t.slug}`} className={linkCls}><span className="link-line">{t.label}</span></Link></li>
              ))}
              <li><Link href="/templates" className={linkCls}><span className="link-line">All free templates</span></Link></li>
            </Column>
          </div>

          <div className="lg:col-span-3">
            <Column title="Who it's for">
              {solutionPages.map((p) => (
                <li key={p.slug}><Link href={`/solutions/${p.slug}`} className={linkCls}><span className="link-line">{p.label}</span></Link></li>
              ))}
              {comparePages.map((p) => (
                <li key={p.slug}><Link href={`/compare/${p.slug}`} className={linkCls}><span className="link-line">{p.label}</span></Link></li>
              ))}
              <li><Link href="/compare/zoho" className={linkCls}><span className="link-line">EzzySync vs Zoho CRM</span></Link></li>
              <li><Link href="/compare/telecrm" className={linkCls}><span className="link-line">EzzySync vs TeleCRM</span></Link></li>
            </Column>
          </div>

          <div className="col-span-2 md:col-span-1 lg:col-span-2">
            <Column title="Company">
              <li><Link href="/pricing" className={linkCls}><span className="link-line">Pricing</span></Link></li>
              <li><Link href="/about" className={linkCls}><span className="link-line">About</span></Link></li>
              <li><Link href="/blog" className={linkCls}><span className="link-line">Blog</span></Link></li>
              <li><Link href="/contact" className={linkCls}><span className="link-line">Talk to sales</span></Link></li>
              <li><a href={loginUrl} className={linkCls}><span className="link-line">Agency sign in</span></a></li>
            </Column>
          </div>
        </div>

        <div className="mt-[clamp(72px,8vw,128px)] pt-8 border-t border-white/15 flex flex-col md:flex-row md:items-center justify-between gap-5 text-[14px] text-white/65">
          <p>&copy; {new Date().getFullYear()} EzzySync Technologies. Built for travel agencies across India.</p>
          <ul className="flex flex-wrap gap-x-6">
            <li><Link href="/terms" className={linkCls}><span className="link-line">Terms</span></Link></li>
            <li><Link href="/privacy" className={linkCls}><span className="link-line">Privacy</span></Link></li>
            <li><Link href="/refund-policy" className={linkCls}><span className="link-line">Refund &amp; cancellation</span></Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
