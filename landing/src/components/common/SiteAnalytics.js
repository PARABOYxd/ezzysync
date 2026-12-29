"use client";

import { useEffect } from "react";
import Script from "next/script";

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;             // G-XXXXXXX
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;           // GTM-XXXXXX
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID;   // Microsoft Clarity project id
const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID; // Meta Pixel ID

export function trackEvent(event, params = {}) {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...params });
  if (GA_ID) {
    // Same queue stub the GA snippet defines, so an event sent before
    // gtag.js has loaded is replayed instead of lost.
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("event", event, params);
  }
  if (META_PIXEL_ID && typeof window.fbq === "function") {
    window.fbq("trackCustom", event, params);
  }
}

const track = trackEvent;

/**
 * Loads whichever of GA4 / GTM / Clarity has an id configured, and reports
 * what the marketing site can see:
 *   trial_click       - any link to the CRM signup page
 *   demo_cta_click    - any wa.me link, or a link to the demo form on /contact
 *                       (`channel` says which)
 *   template_download - a file from /downloads
 *   demo_form_start / demo_form_submit - sent by sections/DemoForm.js
 * Actual signups, onboarding and payments happen in the CRM app, not here.
 */
// Visits that came from an AI assistant's answer, by referrer host.
// GA files most of these under "referral", mixed with everything else;
// this event makes AI-search traffic its own number.
const AI_REFERRERS = [
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$/, "chatgpt"],
  [/(^|\.)perplexity\.ai$/, "perplexity"],
  [/^gemini\.google\.com$/, "gemini"],
  [/(^|\.)claude\.ai$/, "claude"],
  [/^copilot\.microsoft\.com$/, "copilot"],
  [/(^|\.)deepseek\.com$/, "deepseek"],
  [/(^|\.)meta\.ai$/, "meta_ai"],
  [/(^|\.)you\.com$/, "you"],
];

export default function SiteAnalytics() {
  useEffect(() => {
    // Once per tab session, on the landing page of the visit.
    try {
      if (document.referrer && !sessionStorage.getItem("ai_ref_seen")) {
        const host = new URL(document.referrer).hostname;
        const hit = AI_REFERRERS.find(([re]) => re.test(host));
        sessionStorage.setItem("ai_ref_seen", "1");
        if (hit) track("ai_referral", { ai_source: hit[1], referrer_host: host, page_path: location.pathname });
      }
    } catch {
      // Storage blocked or bad referrer URL: skip, analytics must never break the page.
    }
  }, []);

  useEffect(() => {
    const onClick = (e) => {
      const a = e.target.closest?.("a[href]");
      if (!a) return;
      const href = a.getAttribute("href");
      const params = { link_text: a.textContent.trim().slice(0, 60), page_path: location.pathname };
      if (/\/register(\?|$)/.test(href)) track("trial_click", params);
      else if (href.startsWith("https://wa.me/")) track("demo_cta_click", { ...params, channel: "whatsapp" });
      else if (/^\/contact(#|$)/.test(href) || href === "#demo") track("demo_cta_click", { ...params, channel: "form" });
      else if (href.startsWith("/downloads/")) track("template_download", { ...params, file: href.split("/").pop() });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <>
      {GA_ID && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}');`}
          </Script>
        </>
      )}
      {GTM_ID && (
        <Script id="gtm" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_ID}');`}
        </Script>
      )}
      {CLARITY_ID && (
        <Script id="clarity" strategy="lazyOnload">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");`}
        </Script>
      )}
      {META_PIXEL_ID && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${META_PIXEL_ID}');fbq('track','PageView');`}
        </Script>
      )}
    </>
  );
}
