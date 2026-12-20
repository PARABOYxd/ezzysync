import React from "react";

// Stands in for a client-logo strip: these are the tools EzzySync actually
// connects to, set as plain wordmarks. Third-party logos need each brand's
// usage permission, so they are deliberately not used here. Always visible:
// no reveal animation, so the strip can never render empty.
const TOOLS = ["WhatsApp Web & API", "Instagram", "UPI", "Excel / CSV", "Website forms", "PDF Vouchers"];

export default function WorksWith() {
  return (
    <section aria-label="Works with" className="pt-[clamp(28px,5vw,84px)]">
      <div className="wrap grid-12 gap-y-3 sm:gap-y-6 items-center">
        <p className="col-span-12 lg:col-span-2 t-label text-ink-600">Works with</p>
        <ul className="col-span-12 lg:col-span-10 flex flex-wrap gap-2 sm:gap-0 sm:grid sm:grid-cols-3 lg:grid-cols-6 sm:border-t sm:border-l sm:border-line">
          {TOOLS.map((t) => (
            <li
              key={t}
              className="inline-flex items-center justify-center text-center rounded-full sm:rounded-none border border-line sm:border-t-0 sm:border-l-0 sm:border-r sm:border-b bg-paper-100/70 sm:bg-transparent px-3.5 py-1.5 sm:py-0 sm:h-20 lg:h-24 sm:px-3 font-display text-[13px] sm:text-[clamp(16px,1.4vw,20px)] tracking-[-0.02em] text-ink-700 hover:text-ink-900 transition-colors duration-500"
            >
              {t}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
