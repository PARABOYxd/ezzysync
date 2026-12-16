import React from "react";
import Image from "next/image";

/**
 * Social proof, shown right after the hero mockup.
 *
 * Real customers only, each with written permission to publish their name,
 * photo, agency and logo. Never fill these lists with invented people.
 *
 * testimonials shape:
 *   { quote, name, role, agency, city, photo: "/images/customers/x.jpg", metric?: "Quote time 1 hr → 5 min" }
 * clientLogos shape:
 *   { agency, src: "/images/clients/x.svg", width, height }
 *
 * TODO(social-proof): add 2–3 real testimonials and, optionally, agency logos.
 * The section stays hidden everywhere (dev and production) until
 * testimonials has at least one entry.
 */
export const testimonials = [];
export const clientLogos = [];

export default function Testimonials() {
  if (testimonials.length === 0) return null;

  return (
    <section id="testimonials" aria-labelledby="testimonials-heading" className="pt-[clamp(56px,7vw,112px)]">
      <div className="wrap">
        <h2 id="testimonials-heading" className="t-label text-ink-600">
          Travel agencies using EzzySync
        </h2>

        <ul className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
          {testimonials.map((t) => (
            <li key={t.name}>
              <TestimonialCard t={t} />
            </li>
          ))}
        </ul>

        {clientLogos.length > 0 && (
          <ul className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-6" aria-label="Agencies using EzzySync">
            {clientLogos.map((l) => (
              <li key={l.agency}>
                <Image src={l.src} alt={l.agency} width={l.width} height={l.height} className="h-8 w-auto grayscale opacity-80" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function TestimonialCard({ t }) {
  return (
    <figure className="h-full flex flex-col rounded-2xl border border-line bg-white p-6 lg:p-8">
      {t.metric && <p className="t-label text-ink-900">{t.metric}</p>}
      <blockquote className={`${t.metric ? "mt-4" : ""} text-[17px] leading-relaxed text-ink-900`}>
        &ldquo;{t.quote}&rdquo;
      </blockquote>
      <figcaption className="mt-auto pt-6 flex items-center gap-3">
        <Image src={t.photo} alt="" width={48} height={48} className="h-12 w-12 rounded-full object-cover" />
        <span className="text-[15px] leading-snug">
          <span className="block font-medium text-ink-900">{t.name}</span>
          <span className="block text-ink-600">
            {t.role}, {t.agency} · {t.city}
          </span>
        </span>
      </figcaption>
    </figure>
  );
}
