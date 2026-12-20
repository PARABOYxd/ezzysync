import React from "react";
import Image from "next/image";
import WhatsAppIcon from "../common/WhatsAppIcon";

export default function ProductShot() {
  return (
    <div className="relative w-full aspect-[4/3] bg-paper-100 rounded-[var(--radius-card)] border border-line overflow-hidden">
      <div className="w-full h-full">
        <Image
          src="/images/vectors/hero-travel-crm-v2.jpg"
          alt="EzzySync Travel CRM connecting WhatsApp inquiries to day-wise itineraries and bookings"
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 50vw"
          className="object-cover"
        />
      </div>

      <div
        aria-hidden="true"
        className="hidden sm:inline-flex items-center gap-2.5 absolute left-4 bottom-4 rounded-full bg-white/95 backdrop-blur border border-line px-3.5 py-2 shadow-[var(--shadow-2)] text-[12px] font-medium text-ink-900"
      >
        <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <WhatsAppIcon className="w-3.5 h-3.5" />
        </span>
        <span>WhatsApp lead → Itinerary → Paid</span>
      </div>
    </div>
  );
}
