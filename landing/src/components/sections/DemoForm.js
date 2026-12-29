"use client";

import React, { useRef, useState } from "react";
import { Shield, CheckCircle2 } from "lucide-react";
import ScrollReveal from "../ScrollReveal";
import { trackEvent } from "@/components/common/SiteAnalytics";
import { submitWalkthroughRequest } from "@/lib/api";
import { validateDemoForm } from "@/lib/validation";

export default function DemoForm() {
  const [demoRequested, setDemoRequested] = useState(false);
  const [demoData, setDemoData] = useState({ name: "", email: "", agency: "", phone: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const started = useRef(false);

  // Once per visit to the page, on the first field touched. No field values are sent.
  const handleFormStart = () => {
    if (started.current) return;
    started.current = true;
    trackEvent("demo_form_start", { page_path: window.location.pathname });
  };

  const validate = () => {
    const errs = validateDemoForm(demoData);
    setErrors(errs);
    const firstInvalid = ["name", "agency", "email", "phone"].find((k) => errs[k]);
    if (firstInvalid) document.getElementById(`demo-${firstInvalid}`)?.focus();
    return !firstInvalid;
  };

  const handleDemoSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await submitWalkthroughRequest({
        name: demoData.name.trim(),
        agencyName: demoData.agency.trim(),
        email: demoData.email.trim(),
        phone: demoData.phone.trim(),
      });

      trackEvent("demo_form_submit", { page_path: window.location.pathname });
      setDemoRequested(true);
      setDemoData({ name: "", email: "", agency: "", phone: "" });
      setErrors({});
    } catch (err) {
      const msg = (err?.message === "Failed to fetch" || !err?.message)
        ? "Unable to reach the server. Please check your connection or try again."
        : err.message;
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass = (hasError) =>
    `w-full bg-white border rounded-lg px-3 py-2.5 text-base text-slate-800 focus:outline-none focus-visible:ring-1 transition-colors ${
      hasError ? "border-red-400 focus:border-red-400 focus-visible:ring-red-400" : "border-slate-200 focus:border-brand-500 focus-visible:ring-brand-500"
    }`;

  return (
    <section id="demo" className="py-16 sm:py-32 bg-white relative z-10">
      <div className="max-w-[1100px] mx-auto px-5 sm:px-6">

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">

          {/* Left Column: CTA description */}
          <ScrollReveal as="div" className="lg:col-span-5 space-y-5 text-center lg:text-left">
            <h2 className="font-semibold text-2xl sm:text-4xl tracking-[-0.02em] text-slate-950 leading-tight">
              Ready to automate your travel business?
            </h2>
            <p className="text-slate-500 text-base leading-relaxed max-w-[45ch] mx-auto lg:mx-0">
              Sign up for an online product walkthrough. Discover how EzzySync simplifies lead management, automates itinerary building, and keeps agency files organized.
            </p>
            <div className="flex gap-3 items-center justify-center lg:justify-start pt-2">
              <div className="w-9 h-9 rounded-full bg-brand-50 flex items-center justify-center text-brand-600 flex-shrink-0">
                <Shield className="w-4.5 h-4.5" aria-hidden="true" />
              </div>
              <div className="text-left">
                <p className="font-medium text-slate-800 text-sm">No credit card needed</p>
                <p className="text-ink-600 text-[14px]">Start a free demo walkthrough instantly.</p>
              </div>
            </div>
          </ScrollReveal>

          {/* Right Column: Demo booking form */}
          <ScrollReveal as="div" delay={120} className="lg:col-span-7 bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 relative w-full max-w-lg mx-auto">
            {demoRequested ? (
              <div className="text-center py-10 sm:py-12 space-y-4">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
                </div>
                <h3 className="font-semibold text-lg sm:text-xl text-slate-900 tracking-tight">Demo request submitted!</h3>
                <p className="text-slate-500 text-sm max-w-sm mx-auto leading-relaxed">
                  Thank you, our team will reach out to you within 24 hours at the email or phone number provided.
                </p>
              </div>
            ) : (
              <form onSubmit={handleDemoSubmit} onFocus={handleFormStart} className="space-y-4" noValidate>
                <h3 className="font-semibold text-base sm:text-lg text-slate-900 tracking-tight mb-1">Book your walkthrough</h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="demo-name" className="text-[14px] font-medium text-ink-600 block">Your name *</label>
                    <input
                      id="demo-name"
                      autoComplete="name"
                      aria-invalid={errors.name ? "true" : undefined}
                      aria-describedby={errors.name ? "demo-name-error" : undefined}
                      type="text"
                      placeholder="John Doe"
                      value={demoData.name}
                      onChange={(e) => {
                        setDemoData({ ...demoData, name: e.target.value });
                        if (errors.name) setErrors({ ...errors, name: "" });
                      }}
                      className={inputClass(errors.name)}
                    />
                    {errors.name && <p id="demo-name-error" role="alert" className="text-[14px] text-red-700 font-medium">{errors.name}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="demo-agency" className="text-[14px] font-medium text-ink-600 block">Agency name *</label>
                    <input
                      id="demo-agency"
                      autoComplete="organization"
                      aria-invalid={errors.agency ? "true" : undefined}
                      aria-describedby={errors.agency ? "demo-agency-error" : undefined}
                      type="text"
                      placeholder="Apex Travels"
                      value={demoData.agency}
                      onChange={(e) => {
                        setDemoData({ ...demoData, agency: e.target.value });
                        if (errors.agency) setErrors({ ...errors, agency: "" });
                      }}
                      className={inputClass(errors.agency)}
                    />
                    {errors.agency && <p id="demo-agency-error" role="alert" className="text-[14px] text-red-700 font-medium">{errors.agency}</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="demo-email" className="text-[14px] font-medium text-ink-600 block">Work email *</label>
                  <input
                    id="demo-email"
                      autoComplete="email"
                      aria-invalid={errors.email ? "true" : undefined}
                      aria-describedby={errors.email ? "demo-email-error" : undefined}
                    type="email"
                    placeholder="john@agency.com"
                    value={demoData.email}
                    onChange={(e) => {
                      setDemoData({ ...demoData, email: e.target.value });
                      if (errors.email) setErrors({ ...errors, email: "" });
                    }}
                    className={inputClass(errors.email)}
                  />
                  {errors.email && <p id="demo-email-error" role="alert" className="text-[14px] text-red-700 font-medium">{errors.email}</p>}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="demo-phone" className="text-[14px] font-medium text-ink-600 block">Phone number (optional)</label>
                  <input
                    id="demo-phone"
                      autoComplete="tel"
                      aria-invalid={errors.phone ? "true" : undefined}
                      aria-describedby={errors.phone ? "demo-phone-error" : undefined}
                    type="tel"
                    placeholder="+91 9876543210"
                    value={demoData.phone}
                    onChange={(e) => {
                      const cleanPhone = e.target.value.replace(/[^0-9+\-\s()]/g, "");
                      setDemoData({ ...demoData, phone: cleanPhone });
                      if (errors.phone) setErrors({ ...errors, phone: "" });
                    }}
                    className={inputClass(errors.phone)}
                  />
                  {errors.phone && <p id="demo-phone-error" role="alert" className="text-[14px] text-red-700 font-medium">{errors.phone}</p>}
                </div>

                {submitError && (
                  <p role="alert" className="text-[14px] text-red-700 font-medium mt-1">{submitError}</p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm py-3 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? "Submitting request..." : "Request free access"}
                </button>
              </form>
            )}
          </ScrollReveal>

        </div>

      </div>
    </section>
  );
}
