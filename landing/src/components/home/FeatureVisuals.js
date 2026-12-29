import React from "react";
import {
  LayoutDashboard,
  Users,
  MessageCircle,
  Map,
  FileText,
  Wallet,
  Search,
  Hotel,
  Car,
  Camera,
  Download,
  Link2,
  Check,
  Globe,
  Paperclip,
} from "lucide-react";
import WhatsAppIcon from "../common/WhatsAppIcon";

/*
 * Product illustrations drawn as the real EzzySync app screens (same sidebar
 * sections, same orange mark), in code so they stay sharp and readable on
 * mobile. All names, amounts and the agency are sample data.
 */

const NAV = [
  { key: "dashboard", Icon: LayoutDashboard },
  { key: "leads", Icon: Users },
  { key: "inbox", Icon: MessageCircle },
  { key: "itineraries", Icon: Map },
  { key: "quotes", Icon: FileText },
  { key: "bookings", Icon: Wallet },
];

/** Flat frame + app window. `title` is the breadcrumb, `actions` sit top-right. */
export function AppWindow({ label, active, title, actions, children }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="w-full rounded-[var(--radius-panel)] border border-line bg-paper-200/70 p-2.5 sm:p-5 lg:p-6"
    >
      <div aria-hidden="true" className="overflow-hidden rounded-xl border border-ink-900/10 bg-white shadow-[0_1px_2px_rgba(17,17,17,0.06),0_20px_40px_-24px_rgba(17,17,17,0.25)]">
        {/* Top bar */}
        <div className="flex items-center gap-3 h-11 px-3 sm:px-4 border-b border-slate-200">
          <span className="w-6 h-6 shrink-0 rounded-md bg-[#F97316] text-white flex items-center justify-center text-[12px] font-bold">E</span>
          <p className="min-w-0 flex-1 truncate text-[12px] sm:text-[13px] text-slate-500">
            {title.map((t, i) => (
              <span key={t} className={i === title.length - 1 ? "font-semibold text-slate-900" : ""}>
                {i > 0 && <span className="mx-1.5 text-slate-300">/</span>}
                {t}
              </span>
            ))}
          </p>
          {actions && <div className="hidden sm:flex items-center gap-2 shrink-0">{actions}</div>}
          <span className="w-6 h-6 shrink-0 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center text-[10px] font-semibold">PK</span>
        </div>

        <div className="flex">
          {/* Icon rail: tablet and up */}
          <nav className="hidden sm:flex flex-col items-center gap-1.5 w-12 shrink-0 py-3 border-r border-slate-200 bg-slate-50/70">
            {NAV.map(({ key, Icon }) => (
              <span
                key={key}
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  key === active ? "bg-orange-50 text-[#EA580C]" : "text-slate-400"
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} />
              </span>
            ))}
          </nav>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Btn({ children, tone = "light" }) {
  const tones = {
    light: "border border-slate-200 bg-white text-slate-700",
    dark: "bg-slate-900 text-white",
    green: "bg-[#25D366] text-white",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

const STAGE = {
  New: "bg-blue-50 text-blue-700",
  "Follow-up": "bg-amber-50 text-amber-700",
  Quoted: "bg-violet-50 text-violet-700",
  "Advance paid": "bg-emerald-50 text-emerald-700",
};

function Stage({ s }) {
  return <span className={`inline-flex shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium ${STAGE[s]}`}>{s}</span>;
}

const SOURCE = {
  wa: <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" />,
  ig: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 text-pink-600">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  ),
  web: <Globe className="w-3.5 h-3.5 text-slate-500" strokeWidth={2} />,
};

/* ------------------------------------------------------------------ hero */

const LEADS = [
  { n: "Rahul Sharma", d: "Goa · 4N/5D · 3 pax", src: "wa", s: "New", v: "₹52,000", t: "2m" },
  { n: "Neha Iyer", d: "Bali · 6N/7D · 2 pax", src: "ig", s: "Follow-up", v: "₹1,48,000", t: "18m" },
  { n: "Kapoor family", d: "Manali · 5N/6D · 5 pax", src: "wa", s: "Quoted", v: "₹96,500", t: "1h" },
  { n: "Ankit Verma", d: "Dubai · 4N/5D · 2 pax", src: "web", s: "Advance paid", v: "₹1,12,000", t: "3h" },
  { n: "Sana Qureshi", d: "Kashmir · 5N/6D · 4 pax", src: "wa", s: "Quoted", v: "₹88,000", t: "5h" },
];

export function HeroVisual() {
  return (
    <AppWindow
      label="EzzySync leads pipeline with WhatsApp, Instagram and website inquiries"
      active="leads"
      title={["Leads", "All inquiries"]}
      actions={<Btn tone="dark">+ New lead</Btn>}
    >
      {/* Stats */}
      <div className="grid grid-cols-3 border-b border-slate-200">
        {[
          ["New today", "12", "text-slate-900"],
          ["Quotes sent", "8", "text-slate-900"],
          ["Due", "₹2.4L", "text-[#EA580C]"],
        ].map(([k, v, c], i) => (
          <div key={k} className={`px-3 sm:px-4 py-2.5 sm:py-3 ${i ? "border-l border-slate-200" : ""}`}>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500">{k}</p>
            <p className={`mt-0.5 text-[16px] sm:text-[18px] font-semibold tabular-nums ${c}`}>{v}</p>
          </div>
        ))}
      </div>
      {/* Search */}
      <div className="px-3 sm:px-4 pt-3">
        <div className="flex items-center gap-2 h-8 rounded-md border border-slate-200 px-2.5 text-[12px] text-slate-400">
          <Search className="w-3.5 h-3.5" strokeWidth={2} /> Search leads, phone, destination
        </div>
      </div>
      {/* Rows */}
      <ul className="px-3 sm:px-4 py-1.5">
        {LEADS.map((l) => (
          <li key={l.n} className="flex items-center gap-2.5 py-2 border-b border-slate-100 last:border-0">
            <span className="w-6 h-6 shrink-0 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center">{SOURCE[l.src]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] sm:text-[13px] font-medium text-slate-900 truncate">{l.n}</p>
              <p className="text-[11px] text-slate-500 truncate">{l.d}</p>
            </div>
            <Stage s={l.s} />
            <p className="hidden sm:block w-[72px] text-right text-[12px] font-medium text-slate-900 tabular-nums">{l.v}</p>
          </li>
        ))}
      </ul>
    </AppWindow>
  );
}

/* ----------------------------------------------------------------- inbox */

const CHATS = [
  { n: "Rahul Sharma", m: "Budget around 50k?", t: "10:42", u: 2, a: "Pooja" },
  { n: "Neha Iyer", m: "Can you share hotel options?", t: "10:15", u: 1, a: "Amit" },
  { n: "Kapoor family", m: "Advance sent on UPI", t: "09:58", u: 0, a: "Pooja" },
  { n: "Ankit Verma", m: "Thanks, PDF received", t: "Yest.", u: 0, a: "Sana" },
];

export function InboxVisual() {
  return (
    <AppWindow
      label="Shared WhatsApp inbox with each chat assigned to a team member"
      active="inbox"
      title={["WhatsApp", "Team inbox"]}
      actions={
        <Btn>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> +91 Business · Connected
        </Btn>
      }
    >
      <div className="flex">
        {/* Chat list */}
        <ul className="w-full sm:w-[46%] shrink-0 sm:border-r border-slate-200">
          {CHATS.map((c, i) => (
            <li key={c.n} className={`flex items-center gap-2.5 px-3 py-2.5 border-b border-slate-100 ${i === 0 ? "bg-orange-50/60" : ""}`}>
              <span className="w-8 h-8 shrink-0 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-[11px] font-semibold">
                {c.n.split(" ").map((w) => w[0]).join("").toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-slate-900 truncate">{c.n}</p>
                  <span className={`shrink-0 text-[10px] ${c.u ? "text-emerald-600 font-medium" : "text-slate-400"}`}>{c.t}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11.5px] text-slate-500 truncate">{c.m}</p>
                  {c.u > 0 ? (
                    <span className="shrink-0 min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[9.5px] font-semibold flex items-center justify-center">{c.u}</span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-400">Assigned · {c.a}</p>
              </div>
            </li>
          ))}
        </ul>

        {/* Open conversation: tablet and up */}
        <div className="hidden sm:flex min-w-0 flex-1 flex-col bg-[#F5F1EA]">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white border-b border-slate-200">
            <p className="text-[12px] font-semibold text-slate-900 truncate">Rahul Sharma</p>
            <Btn tone="dark">Convert to lead</Btn>
          </div>
          <div className="flex-1 space-y-2 p-3 text-[11.5px] leading-snug">
            <p className="max-w-[85%] rounded-lg rounded-tl-none bg-white px-2.5 py-1.5 text-slate-800 shadow-[0_1px_1px_rgba(0,0,0,0.06)]">
              Hi, Goa trip 4N/5D for 2 adults + 1 kid. Budget around 50k?
            </p>
            <p className="ml-auto max-w-[85%] rounded-lg rounded-tr-none bg-[#D9FDD3] px-2.5 py-1.5 text-slate-800 shadow-[0_1px_1px_rgba(0,0,0,0.06)]">
              Sure! Sharing a day-wise plan with a beach resort in 10 mins.
            </p>
            <p className="ml-auto inline-flex max-w-[85%] items-center gap-1.5 rounded-lg rounded-tr-none bg-[#D9FDD3] px-2.5 py-1.5 text-slate-800 shadow-[0_1px_1px_rgba(0,0,0,0.06)]">
              <Paperclip className="w-3 h-3" /> Goa_Family_4N5D.pdf
            </p>
          </div>
        </div>
      </div>
    </AppWindow>
  );
}

/* ------------------------------------------------------------- itinerary */

const DAYS = [
  { d: 1, p: "Kochi", items: [[Car, "Airport pickup, Innova"], [Camera, "Fort Kochi walk"], [Hotel, "Abad Plaza · Deluxe"]] },
  { d: 2, p: "Munnar", items: [[Car, "Kochi → Munnar, 4 hrs"], [Camera, "Tea gardens, Eravikulam"], [Hotel, "Tea Valley Resort"]] },
  { d: 3, p: "Thekkady", items: [[Camera, "Spice plantation, boat ride"], [Hotel, "Spice Village"]] },
];

export function ItineraryVisual() {
  return (
    <AppWindow
      label="Day-wise Kerala itinerary with transfers, sightseeing and hotels, ready as a PDF"
      active="itineraries"
      title={["Itineraries", "Kerala 4N/5D"]}
      actions={
        <>
          <Btn>
            <Link2 className="w-3 h-3" /> Share link
          </Btn>
          <Btn tone="dark">
            <Download className="w-3 h-3" /> PDF
          </Btn>
        </>
      }
    >
      <div className="p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500">12–16 Jan · 2 adults · Cochin arrival</p>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
            <Check className="w-3 h-3" strokeWidth={2.5} /> Saved
          </span>
        </div>
        <ol className="mt-3 space-y-2.5">
          {DAYS.map((day) => (
            <li key={day.d} className="rounded-lg border border-slate-200">
              <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50/70">
                <span className="rounded bg-[#F97316] px-1.5 py-0.5 text-[10px] font-semibold text-white">Day {day.d}</span>
                <p className="text-[12.5px] font-semibold text-slate-900">{day.p}</p>
              </div>
              <ul className="px-3 py-1.5">
                {day.items.map(([Icon, text]) => (
                  <li key={text} className="flex items-center gap-2 py-1 text-[11.5px] text-slate-700">
                    <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                    <span className="truncate">{text}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <p className="mt-2.5 text-center text-[11px] text-slate-400">+ Day 4 · Alleppey houseboat</p>
      </div>
    </AppWindow>
  );
}

/* ----------------------------------------------------------------- quote */

export function QuoteVisual() {
  const rows = [
    ["Pickup Mumbai, per person", "₹18,900"],
    ["Pickup Pune, per person", "₹17,400"],
    ["Join in Goa, per person", "₹14,200"],
  ];
  return (
    <AppWindow
      label="Branded travel quotation with agency logo and a price per pickup point, sent on WhatsApp"
      active="quotes"
      title={["Quotes", "QT-089"]}
      actions={
        <>
          <Btn>
            <Download className="w-3 h-3" /> PDF
          </Btn>
          <Btn tone="green">
            <WhatsAppIcon className="w-3 h-3" /> Send
          </Btn>
        </>
      }
    >
      <div className="bg-slate-100/80 p-3 sm:p-5">
        {/* The quote document */}
        <div className="mx-auto max-w-[400px] bg-white rounded-sm border border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.08)] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3 pb-3 border-b-2 border-slate-900">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded bg-slate-900 text-white flex items-center justify-center text-[12px] font-bold">SH</span>
              <div>
                <p className="text-[12.5px] font-bold text-slate-900 leading-tight">Sunrise Holidays</p>
                <p className="text-[9.5px] text-slate-500">Mumbai · +91 98200 00000</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[9.5px] uppercase tracking-wider text-slate-500">Quotation</p>
              <p className="text-[11px] font-semibold text-slate-900 tabular-nums">QT-089</p>
            </div>
          </div>
          <p className="mt-3 text-[12.5px] font-semibold text-slate-900">Goa Family Escape · 4N/5D</p>
          <p className="text-[10.5px] text-slate-500">12–16 Jan · 2 adults, 1 child · 3★ beach resort, breakfast</p>
          <table className="mt-3 w-full text-[11px]">
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k} className="border-b border-slate-100">
                  <td className="py-1.5 text-slate-600">{k}</td>
                  <td className="py-1.5 text-right text-slate-900 tabular-nums">{v}</td>
                </tr>
              ))}
              <tr>
                <td className="pt-2.5 font-semibold text-slate-900">3 travellers from Mumbai</td>
                <td className="pt-2.5 text-right text-[14px] font-bold text-slate-900 tabular-nums">₹56,700</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-3 flex items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-500">
            <span className="truncate">Terms: balance 7 days before travel</span>
            <span className="shrink-0 font-medium text-slate-700">30% advance</span>
          </div>
        </div>
      </div>
    </AppWindow>
  );
}

/* -------------------------------------------------------------- payments */

export function PaymentsVisual() {
  const entries = [
    { k: "Advance", via: "UPI · 02 Jan", v: "₹20,000", ok: true },
    { k: "Instalment", via: "Bank transfer · 08 Jan", v: "₹14,000", ok: true },
    { k: "Balance", via: "Due 12 Jan · reminder set", v: "₹22,700", ok: false },
  ];
  return (
    <AppWindow
      label="Booking payment ledger with advance received, balance due and vouchers issued"
      active="bookings"
      title={["Bookings", "BK-214 · Goa"]}
      actions={<Btn tone="dark">+ Record payment</Btn>}
    >
      <div className="grid grid-cols-3 border-b border-slate-200">
        {[
          ["Total", "₹56,700", "text-slate-900"],
          ["Received", "₹34,000", "text-emerald-700"],
          ["Balance", "₹22,700", "text-[#EA580C]"],
        ].map(([k, v, c], i) => (
          <div key={k} className={`px-3 sm:px-4 py-2.5 sm:py-3 ${i ? "border-l border-slate-200" : ""}`}>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500">{k}</p>
            <p className={`mt-0.5 text-[14px] sm:text-[17px] font-semibold tabular-nums ${c}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className="px-3 sm:px-4 pt-3">
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full w-[60%] bg-emerald-500" />
        </div>
      </div>
      <ul className="px-3 sm:px-4 py-1.5">
        {entries.map((e) => (
          <li key={e.k} className="flex items-center gap-2.5 py-2 border-b border-slate-100 last:border-0">
            <span
              className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[11px] font-semibold ${
                e.ok ? "bg-emerald-50 text-emerald-600" : "bg-orange-50 text-[#EA580C]"
              }`}
            >
              {e.ok ? <Check className="w-3 h-3" strokeWidth={2.5} /> : "₹"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium text-slate-900">{e.k}</p>
              <p className="text-[11px] text-slate-500 truncate">{e.via}</p>
            </div>
            <p className={`text-[12.5px] font-semibold tabular-nums ${e.ok ? "text-slate-900" : "text-[#EA580C]"}`}>{e.v}</p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 px-3 sm:px-4 pb-3 pt-1">
        {["Hotel voucher", "Driver duty slip"].map((t) => (
          <span key={t} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-700">
            <FileText className="w-3 h-3 text-slate-400" /> {t}
            <span className="text-emerald-600 font-medium">· Sent</span>
          </span>
        ))}
      </div>
    </AppWindow>
  );
}
