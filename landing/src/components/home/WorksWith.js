import React from "react";

// Stands in for a client-logo strip: these are the tools EzzySync actually
// connects to, set as plain wordmarks. Third-party logos need each brand's
// usage permission, so they are deliberately not used here. Always visible:
// no reveal animation, so the strip can never render empty.
const TOOLS = ["WhatsApp Cloud API", "Instagram", "Razorpay", "UPI", "Excel / CSV", "Website forms"];

export default function WorksWith() {
  return (
    <section aria-label="Works with" className="pt-[clamp(56px,7vw,112px)]">
      <div className="wrap grid-12 gap-y-6 items-center">
        <p className="col-span-12 lg:col-span-2 t-label text-ink-600">Works with</p>
        <ul className="col-span-12 lg:col-span-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-t border-l border-line">
          {TOOLS.map((t) => (
            <li
              key={t}
              className="flex items-center justify-center text-center h-20 sm:h-24 px-3 border-r border-b border-line font-display text-[clamp(16px,1.4vw,20px)] tracking-[-0.02em] text-ink-700 hover:text-ink-900 transition-colors duration-500"
            >
              {t}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
