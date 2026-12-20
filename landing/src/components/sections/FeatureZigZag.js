import React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import SectionHeading from "../common/SectionHeading";

const features = [
  {
    eyebrow: "Shared WhatsApp inbox",
    title: "One WhatsApp number for your whole team",
    body: "Connect your official business number once. Your sales team replies from the same inbox, every chat is assigned to someone, and nothing lives on a personal phone.",
    points: ["Up to 5 team logins on Agency Growth", "Every chat linked to its lead", "No per-message markup from us"],
    image: "/images/vectors/whatsapp-inbox-vector.jpg",
    alt: "Editorial vector illustration of a travel agency team collaborating on a shared WhatsApp inbox",
    isVector: true,
    caption: "Shared team inbox: assign every WhatsApp inquiry to a travel consultant and keep full chat history.",
    href: "/features/whatsapp-automation",
    cta: "Explore the shared WhatsApp inbox",
  },
  {
    eyebrow: "Itinerary builder",
    title: "Day-wise itineraries without Word or Canva",
    body: "Build the trip day by day with hotels, sightseeing and transfers, then share a clean PDF or mobile link with your client in minutes.",
    points: ["Hotels, activities & transfers per day", "Branded PDF + shareable mobile link", "Save reusable destination templates"],
    image: "/images/vectors/itinerary-builder-vector.jpg",
    alt: "Editorial vector illustration of a day-wise travel itinerary builder with route cards and hotel pins",
    isVector: true,
    caption: "Day-wise itinerary builder: structured hotel, sightseeing and transfer cards ready as PDF or mobile link.",
    href: "/features/itinerary-builder",
    cta: "Explore the itinerary builder",
  },
  {
    eyebrow: "Branded quotations",
    title: "Professional quotes the client trusts",
    body: "Your logo, GSTIN and letterhead on every quote, with per-person totals, inclusions and terms laid out cleanly. Send it straight to the client's WhatsApp.",
    points: ["Agency logo, GSTIN & UPI details on PDF", "Inclusions & exclusions on the quote", "Download PDF or share mobile link"],
    image: "/images/vectors/hero-crm-vector.jpg",
    alt: "Editorial vector illustration of a travel quotation built in EzzySync CRM and shared on WhatsApp",
    caption: "Branded quotations on your agency letterhead with clear inclusions, exclusions and GSTIN.",
    cta: "Explore branded quotations",
    href: "/features/booking-management",
  },
  {
    eyebrow: "Payments & vouchers",
    title: "See who paid and what's due at a glance",
    body: "Log every advance and instalment against the trip. When it's confirmed, issue hotel vouchers and driver duty slips without retyping anything.",
    points: ["Advance & balance tracked per booking", "Payment ledger (UPI, Cash, Bank, Card)", "Hotel vouchers & driver duty slips"],
    image: "/images/vectors/payments-gst-vector.jpg",
    alt: "Editorial vector illustration of travel agency GST invoice, rupee advance payment and booking confirmation",
    isVector: true,
    caption: "Advance and balance payment ledger paired with hotel vouchers and driver duty slips.",
    cta: "Explore payments and vouchers",
    href: "/features/booking-management",
  },
];

export default function FeatureZigZag() {
  return (
    <section id="features" className="section-y scroll-mt-20">
      <div className="wrap">
        <SectionHeading
          index="02"
          label="What we do"
          title="Built for how travel agencies actually work"
          intro="Inbox, itinerary, quote and payment in one place, each one shaped around a travel booking rather than a generic sales deal."
        />

        <div className="mt-[clamp(36px,5vw,80px)] space-y-[clamp(56px,8vw,140px)]">
          {features.map(({ eyebrow, title, body, points, image, alt, caption, href, cta }, i) => {
            const flip = i % 2 === 1;
            return (
              <article key={eyebrow} className="grid-12 gap-y-8 items-center">
                <div
                  className={`col-span-12 lg:col-span-5 ${flip ? "lg:col-start-8 lg:order-2" : ""}`}
                >
                  <p className="t-label text-ink-600">
                    <span className="tabular-nums mr-3">0{i + 1}</span>
                    {eyebrow}
                  </p>
                  <h3 data-split className="t-h3 mt-4 sm:mt-6 text-ink-900">{title}</h3>
                  <p className="mt-4 sm:mt-6 text-[16px] sm:text-[17px] leading-relaxed text-ink-600 measure">{body}</p>
                  <ul className="mt-6 sm:mt-8 border-t border-line">
                    {points.map((p) => (
                      <li key={p} className="py-3 border-b border-line text-[14px] sm:text-[15px] text-ink-900">{p}</li>
                    ))}
                  </ul>
                  <Link href={href} className="group mt-6 sm:mt-8 inline-flex items-center gap-2 min-h-11 text-[16px] text-ink-900">
                    <span className="link-line">{cta}</span>
                    <ArrowUpRight className="w-4 h-4 transition-transform duration-500 group-hover:translate-x-1 group-hover:-translate-y-1" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>

                <figure className={`col-span-12 lg:col-span-7 ${flip ? "lg:col-start-1 lg:order-1" : "lg:col-start-6"}`}>
                  <Link
                    href={href}
                    tabIndex={-1}
                    aria-hidden="true"
                    data-cursor="Explore"
                    data-reveal="media"
                    className="media-frame relative block aspect-[4/3] w-full overflow-hidden rounded-[var(--radius-card)] border border-line bg-paper-100"
                  >
                    <div data-zoom className="relative w-full h-full">
                      <Image
                        src={image}
                        alt={alt}
                        fill
                        sizes="(max-width: 1024px) 100vw, 55vw"
                        className="object-cover"
                      />
                    </div>
                  </Link>
                  <figcaption className="mt-3 text-[13px] sm:text-[14px] text-ink-600">{caption}</figcaption>
                </figure>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
