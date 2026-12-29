import React from "react";
import PageHero, { heroPrimaryClass, heroSecondaryClass } from "@/components/common/PageHero";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

/**
 * The index had no metadata of its own because it was marked "use client",
 * so it served the home page's title, description and `canonical: "/"` -
 * telling Google it was a duplicate of the home page rather than a page in
 * its own right. Nothing on it needed to be a client component.
 */
export const metadata = withSeo("/blog", {
  title: "Travel Agency Blog: WhatsApp, Itineraries & CRM | EzzySync",
  description:
    "Practical guides for Indian travel agencies: converting WhatsApp inquiries, building AI itineraries, GST invoicing, and managing tour operations.",
  alternates: { canonical: "/blog", types: { "application/rss+xml": "/feed.xml" } },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Travel Agency Growth Blog — EzzySync",
    description:
      "Practical guides for Indian travel agencies: WhatsApp lead conversion, AI itineraries, GST invoicing and tour operations.",
    url: "https://www.ezzysync.com/blog",
    siteName: "EzzySync Travel CRM",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Travel Agency Blog: WhatsApp, Itineraries & CRM | EzzySync",
    description:
      "Practical guides for Indian travel agencies: converting WhatsApp inquiries, building AI itineraries, GST invoicing, and managing tour operations.",
  },
});
import { PLAN_PRICE_LABEL } from "@/data/plans";
import { withSeo } from "@/lib/seoOverrides";
import { getMarkdownPosts } from "@/lib/posts";

// Real-world, trending travel agency tech articles with high SEO query match
const blogPosts = [
  {
    slug: "best-travel-agency-crm-software-india-2026",
    title: "7 Best Travel Agency CRM Software in India (2026 Comparison & Review)",
    excerpt: "Compare the top travel CRMs in India. Discover how AI day-wise itineraries, native WhatsApp Business API, and automated follow-ups help Indian travel agencies scale to ₹1Cr+.",
    date: "August 30, 2026",
    readTime: "4 min read",
    category: "Comparison",
    thumbnail: (
      <div className="w-full h-full bg-slate-50 relative p-4 flex flex-col justify-between overflow-hidden">
        {/* Comparison Board Mockup */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-[10px] font-bold text-orange-600">Travel CRM Comparison 2026</span>
        </div>
        <div className="space-y-1.5 py-2 w-full">
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black text-orange-500">EzzySync CRM</span>
              <span className="text-[8px] text-slate-500">WhatsApp + AI</span>
            </div>
          </div>
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs opacity-75">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-medium text-slate-700">Generic CRMs</span>
              <span className="text-[8px] text-slate-400">Complex setup</span>
            </div>
          </div>
        </div>
        <div className="bg-slate-900 text-white rounded-lg p-2 flex items-center justify-between mt-auto z-10">
          <span className="text-[9px] font-bold">Built for Indian Travel Operators</span>
          <span className="text-[9px] font-bold text-orange-400">{PLAN_PRICE_LABEL.STARTER}/mo</span>
        </div>
      </div>
    )
  },
  {
    slug: "whatsapp-business-api-travel-agency-setup-guide",
    title: "How to Set Up WhatsApp Business API for Travel Agencies: Complete 2026 Blueprint",
    excerpt: "Stop risking your number with unofficial tools. Learn how to connect official WhatsApp Cloud API to send PDF quotes, manage 5+ agents on one number, and automate client follow-ups.",
    date: "August 28, 2026",
    readTime: "7 min read",
    category: "Marketing",
    thumbnail: (
      <div className="w-full h-full bg-slate-50 relative p-4 flex flex-col justify-between overflow-hidden">
        {/* WhatsApp Cloud API Mockup */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-[10px] font-bold text-emerald-600">Meta Cloud WhatsApp API</span>
          <span className="text-[8px] bg-emerald-50 text-emerald-600 border border-emerald-100 px-1.5 py-0.5 rounded font-bold">OFFICIAL</span>
        </div>
        <div className="space-y-1.5 py-2 w-full">
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span className="text-[9px] font-medium text-slate-700">Auto-Send PDF Itinerary</span>
            </div>
            <span className="text-[8px] text-emerald-600 font-bold bg-emerald-50 px-1 py-0.5 rounded">1-Click</span>
          </div>
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              <span className="text-[9px] font-medium text-slate-700">Multi-Agent Team Inbox</span>
            </div>
            <span className="text-[8px] text-blue-600 font-bold bg-blue-50 px-1 py-0.5 rounded">5 Agents</span>
          </div>
        </div>
        <div className="bg-emerald-600 text-white rounded-lg p-2 flex items-center justify-between mt-auto z-10">
          <span className="text-[9px] font-bold">Official Cloud API</span>
          <span className="text-[9px] font-bold">Approved templates</span>
        </div>
      </div>
    )
  },
  {
    slug: "automate-travel-agency-follow-ups",
    title: "How to Automate Travel Agency Follow-Ups (With a 3-Step Sequence)",
    excerpt: "Struggling to follow up with clients on time? Discover how automating your WhatsApp and email follow-up sequence recovers lost revenue and closes deals faster.",
    date: "August 18, 2026",
    readTime: "6 min read",
    category: "Automation",
    thumbnail: (
      <div className="w-full h-full bg-slate-50 relative p-4 flex flex-col justify-between overflow-hidden">
        {/* Automated Follow-Up Queue Mockup */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-[10px] font-bold text-brand-600">Smart Follow-Up Queue</span>
          <span className="text-[8px] bg-brand-50 text-brand-600 border border-brand-100 px-1.5 py-0.5 rounded font-bold">ACTIVE</span>
        </div>
        <div className="space-y-1.5 py-2 w-full">
          {/* Queue Items */}
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-500"></span>
              <span className="text-[9px] font-medium text-slate-700">Aarav Mehta (Bali)</span>
            </div>
            <span className="text-[8px] text-brand-600 font-bold bg-brand-50 px-1 py-0.5 rounded">Day 1 Auto-Sent</span>
          </div>
          <div className="bg-white border border-slate-100 p-1.5 rounded flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse"></span>
              <span className="text-[9px] font-medium text-slate-700">Sanya Sen (Dubai)</span>
            </div>
            <span className="text-[8px] text-orange-600 font-bold bg-orange-50 px-1 py-0.5 rounded">Sending in 5m</span>
          </div>
        </div>
        <div className="bg-emerald-500 text-white rounded-lg p-2 flex items-center justify-between mt-auto z-10">
          <span className="text-[9px] font-bold">Conversion Increase</span>
          <span className="text-[9px] font-bold">+42.5% YoY</span>
        </div>
      </div>
    )
  },
  {
    slug: "convert-instagram-leads-travel-agents",
    title: "How to Convert Instagram Leads into Confirmed Bookings: A 2026 Guide for Indian Travel Agents",
    excerpt: "Stop letting hot travel DMs go cold. Learn the 5-step conversion funnel to turn likes into booked trips using WhatsApp integrations and travel CRMs.",
    date: "August 2, 2026",
    readTime: "7 min read",
    category: "Marketing",
    thumbnail: (
      <div className="w-full h-full bg-slate-50 relative p-4 flex flex-col justify-between overflow-hidden">
        {/* Instagram DM mockup */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-[10px] font-bold text-rose-600">Instagram DM Inbound</span>
          <span className="text-[8px] bg-rose-50 text-rose-600 border border-rose-100 px-1.5 py-0.5 rounded font-bold">HOT LEAD</span>
        </div>
        <div className="space-y-1.5 py-2">
          <div className="text-[11px] font-bold text-slate-800">Rahul Sharma</div>
          <div className="text-[9px] text-slate-500">"Price for Bali Honeymoon package please..."</div>
        </div>
        <div className="bg-[#F97316] text-white rounded-lg p-2 flex items-center justify-between">
          <span className="text-[9px] font-bold">Logged to EzzySync CRM</span>
          <span className="text-[9px] font-bold">✓ 15m Response</span>
        </div>
      </div>
    )
  },
  {
    slug: "agentic-ai-travel-agency-operations",
    title: "Beyond Chatbots: How Agentic AI is Automating Travel Agency Operations in 2026",
    excerpt: "Basic chatbots are dead. Learn how autonomous AI agents are taking over travel itinerary creation, price monitoring, and multi-step customer follow-ups.",
    date: "August 12, 2026",
    readTime: "6 min read",
    category: "Technology",
    thumbnail: (
      <div className="w-full h-full bg-slate-50 relative p-4 flex flex-col justify-between overflow-hidden">
        {/* Agentic AI Operations Board */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-[10px] font-bold text-indigo-600">Agentic AI Engine</span>
          <span className="text-[8px] bg-indigo-50 text-indigo-600 border border-indigo-100 px-1.5 py-0.5 rounded font-bold">AUTONOMOUS</span>
        </div>
        <div className="space-y-1.5 py-2">
          <div className="bg-white border border-slate-100 p-2 rounded shadow-sm flex items-center justify-between">
            <span className="text-[9px] text-slate-700 font-medium">Drafting Bali Itinerary</span>
            <span className="text-[8px] text-emerald-600 font-bold bg-emerald-50 px-1 rounded">✓ Ready</span>
          </div>
          <div className="bg-white border border-slate-100 p-2 rounded shadow-sm flex items-center justify-between">
            <span className="text-[9px] text-slate-700 font-medium">Comparing flight margins</span>
            <span className="text-[8px] text-amber-600 font-bold bg-amber-50 px-1 rounded animate-pulse">Running...</span>
          </div>
        </div>
        <div className="bg-indigo-600 text-white rounded-lg p-2 flex items-center justify-between mt-auto z-10">
          <span className="text-[9px] font-bold">24/7 Virtual Operations Agent</span>
          <span className="text-[9px] font-bold">Active ✓</span>
        </div>
      </div>
    )
  }
];

/** Posts written by the weekly SEO job, newest first, with a plain text thumbnail. */
function markdownCards() {
  return getMarkdownPosts().map((p) => ({
    ...p,
    thumbnail: p.image ? (
      // eslint-disable-next-line @next/next/no-img-element -- images ship unoptimized (see next.config.mjs)
      <img src={p.image} alt="" loading="lazy" className="w-full h-full object-cover" />
    ) : (
      <div className="w-full h-full p-5 flex flex-col justify-between bg-gradient-to-br from-slate-50 to-brand-50/60">
        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600">{p.category}</span>
        <span className="text-base font-bold text-slate-800 leading-snug line-clamp-3">{p.keyword || p.title}</span>
      </div>
    ),
  }));
}

export default function BlogDashboard() {
  let rawCrmUrl = process.env.NEXT_PUBLIC_CRM_URL || "http://localhost:5173";
  if (rawCrmUrl && !rawCrmUrl.startsWith("http://") && !rawCrmUrl.startsWith("https://")) {
    rawCrmUrl = `https://${rawCrmUrl}`;
  }
  const crmUrl = rawCrmUrl;

  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: "https://www.ezzysync.com/" },
              { "@type": "ListItem", position: 2, name: "Blog", item: "https://www.ezzysync.com/blog" },
            ],
          }),
        }}
      />
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1} className="relative overflow-hidden">
        {/* Banner Hero Section */}
        <PageHero
          code="Logbook"
          label="Travel agency insights"
          title="Mastering CRM Security & Booking Automation"
          intro="Explore high-impact guides, operations blueprints, and tutorials built to scale travel networks, auto-schedule itineraries, and secure financial data logs."
        />

        {/* Blog Posts Grid Section */}
        <section className="max-w-[1100px] mx-auto px-5 sm:px-6 py-16 relative z-10 space-y-12">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="font-bold text-2xl text-slate-950 tracking-tight">Recent Industry Guides</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
            {[...markdownCards(), ...blogPosts].map((post) => (
              <article 
                key={post.slug} 
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between hover:border-brand-500 hover:shadow-soft transition-all duration-300 group"
              >
                <div>
                  {/* Thumbnail area containing our real CSS mockup widgets instead of AI art */}
                  <div className="h-48 border-b border-slate-200 bg-slate-50 overflow-hidden relative">
                    {post.thumbnail}
                  </div>
                  
                  {/* Article details */}
                  <div className="p-6 space-y-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
                      <span className="uppercase tracking-wider text-brand-600 bg-brand-50 px-2.5 py-0.5 rounded border border-brand-100">{post.category}</span>
                      <span>{post.readTime}</span>
                    </div>
                    
                    <h3 className="font-bold text-base text-slate-950 tracking-tight leading-snug group-hover:text-brand-600 transition-colors">
                      <Link href={`/blog/${post.slug}`}>
                        {post.title}
                      </Link>
                    </h3>
                    
                    <p className="text-slate-500 text-xs sm:text-sm leading-relaxed">
                      {post.excerpt}
                    </p>
                  </div>
                </div>

                <div className="p-6 pt-0 mt-4 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">{post.date}</span>
                  <Link href={`/blog/${post.slug}`} className="text-xs font-bold text-brand-600 group-hover:text-brand-700 flex items-center gap-1">
                    <span>Read Article</span>
                    <span>&rarr;</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
      
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
