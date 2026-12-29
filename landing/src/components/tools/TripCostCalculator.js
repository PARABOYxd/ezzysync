"use client";

import React, { useRef, useState } from "react";
import { tripCost, TRIP_COST_EXAMPLE } from "@/lib/tripCost";
import { trackEvent } from "@/components/common/SiteAnalytics";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const rupees = (v) => inr.format(Math.round(v));

const FIELDS = [
  { key: "travellers", label: "Travellers", max: 500 },
  { key: "nights", label: "Nights", max: 60 },
  { key: "roomRate", label: "Room cost per night (₹)", max: 1000000 },
  { key: "sharing", label: "People per room", max: 20 },
  { key: "mealsPerDay", label: "Meals per person per day (₹)", max: 100000 },
  { key: "activities", label: "Activities and entry per person (₹)", max: 1000000 },
  { key: "vehicle", label: "Vehicle, whole trip (₹)", max: 10000000 },
  { key: "guide", label: "Guide and other shared costs (₹)", max: 10000000 },
  { key: "margin", label: "Your margin on cost (%)", max: 500 },
  { key: "gst", label: "GST (%)", max: 28 },
];

export default function TripCostCalculator() {
  // Kept as text so a field can be emptied while typing; read as 0 until then.
  const [form, setForm] = useState(() => Object.fromEntries(Object.entries(TRIP_COST_EXAMPLE).map(([k, v]) => [k, String(v)])));
  const used = useRef(false);

  const set = (field) => (e) => {
    const raw = e.target.value.replace(/[^\d.]/g, "");
    const value = Number(raw) > field.max ? String(field.max) : raw;
    setForm((f) => ({ ...f, [field.key]: value }));
    if (!used.current) {
      used.current = true;
      trackEvent("calculator_use", { tool: "tour_package_cost" });
    }
  };

  const input = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v) || 0]));
  const r = tripCost(input);
  const sizes = [...new Set([Math.max(1, Math.round(r.pax / 2)), Math.max(1, Math.round(r.pax * 0.75)), r.pax])];

  const rows = [
    [`Hotel (${r.rooms} ${r.rooms === 1 ? "room" : "rooms"})`, r.hotel],
    ["Meals", r.meals],
    ["Activities and entry", r.entries],
    ["Vehicle, guide and shared", r.shared],
    ["Total cost", r.cost],
    ["Your margin", r.profit],
    [`GST ${input.gst}%`, r.tax],
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-start">
      <form className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4" onSubmit={(e) => e.preventDefault()}>
        {FIELDS.map((field) => (
          <label key={field.key} className="block text-[14px] text-ink-600">
            {field.label}
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              name={field.key}
              value={form[field.key]}
              onChange={set(field)}
              className="mt-1.5 block w-full h-12 rounded-xl border border-line bg-white px-4 text-[17px] text-ink-900 tabular-nums"
            />
          </label>
        ))}
      </form>

      <div className="rounded-2xl border border-line bg-white p-6 tabular-nums">
        <div aria-live="polite">
          <p className="text-[15px] text-ink-600">Price per person</p>
          <p className="t-h2 text-ink-900" data-testid="price-per-person">{rupees(r.pricePerPerson)}</p>
          <p className="mt-1 text-[15px] text-ink-600">
            Group total {rupees(r.total)}. Your cost per person is {rupees(r.costPerPerson)}.
          </p>
        </div>
        <dl className="mt-6 border-t border-line pt-3 text-[16px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-1.5">
              <dt className="text-ink-600">{k}</dt>
              <dd className="text-ink-900">{rupees(v)}</dd>
            </div>
          ))}
        </dl>
        {sizes.length > 1 && (
          <div className="mt-5 border-t border-line pt-4 text-[15px]">
            <p className="font-medium text-ink-900">Price per person if fewer people join</p>
            <ul className="mt-2">
              {sizes.map((s) => (
                <li key={s} className="flex justify-between gap-4 py-1 text-ink-600">
                  <span>{s} {s === 1 ? "traveller" : "travellers"}</span>
                  <span className="text-ink-900">{rupees(tripCost({ ...input, travellers: s }).pricePerPerson)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
