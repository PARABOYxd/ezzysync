import React from "react";
import Navbar from "../../components/layout/Navbar";
import Footer from "../../components/layout/Footer";
import LegalContent from "../../components/sections/LegalContent";
import { getCrmUrl } from "@/lib/crmUrl";
import { PLAN_PRICE_MONTHLY, PLAN_SEATS, GRACE_DAYS, TRIAL_DAYS, TRIAL_LABEL } from "@/data/plans";
import { withSeo } from "@/lib/seoOverrides";

export const metadata = withSeo("/terms", {
  title: "Terms & Conditions — EzzySync",
  description: "The terms that apply when you use EzzySync's travel CRM and booking management platform.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Terms & Conditions — EzzySync",
    description: "The terms that apply when you use EzzySync's travel CRM and booking management platform.",
    url: "https://www.ezzysync.com/terms",
    siteName: "EzzySync",
    locale: "en_US",
    type: "website",
  },
});

export default function TermsPage() {
  const crmUrl = getCrmUrl();

  return (
    <div className="min-h-screen bg-paper text-ink-900 font-sans">
      <Navbar crmUrl={crmUrl} />
      <main id="main" tabIndex={-1}>
        <LegalContent title="Terms & Conditions" updated="23 December 2026">
          <p>
            These terms apply when you or your travel agency ("you") use EzzySync ("we", "us"), the
            travel CRM and booking management platform at ezzysync.com. By creating an account, you
            agree to them.
          </p>

          <h2>1. What EzzySync is</h2>
          <p>
            EzzySync is software for travel agencies and tour operators to manage leads, itineraries,
            bookings, invoices, and client communication. We provide the platform; you use it to run
            your own travel business.
          </p>

          <h2>2. Your account</h2>
          <p>
            You need a valid email address and password to register. You're responsible for keeping
            your login credentials secure and for everything that happens under your account. Tell us
            immediately if you think someone else has accessed it.
          </p>

          <h2>3. Plans and billing</h2>
          <p>Every new account starts with a {TRIAL_LABEL}. After that we offer three plans:</p>
          <ul>
            <li><strong>Starter</strong> — {PLAN_PRICE_MONTHLY.STARTER} + GST, with {PLAN_SEATS.STARTER.included} team logins, every feature and unlimited leads and bookings.</li>
            <li><strong>Growth</strong> — {PLAN_PRICE_MONTHLY.GROWTH} + GST, with {PLAN_SEATS.GROWTH.included} team logins and higher AI Credit and storage limits.</li>
            <li><strong>Enterprise</strong> — custom pricing, agreed separately with our team.</li>
          </ul>
          <p>
            Paid plans are charged through Razorpay as a single payment for one month (or one year, on annual billing) of access, in
            advance. We do not keep your card on file and nothing renews automatically — you pay again
            yourself when you want another month. Prices are in Indian Rupees (INR), exclusive of 18% GST, and may change with
            notice on this page or by email.
          </p>

          <h2>4. Free trial</h2>
          <p>
            Every new account gets {TRIAL_DAYS} days of full Growth access, free, with no card required.
            You are not charged during the trial and you are not charged when it ends. When the {TRIAL_DAYS} days
            are up, you get {GRACE_DAYS} more days of normal use with AI paused. After that the account becomes
            view-only: the account admin can sign in, view and export, but adding, editing and sending messages
            stop until you choose a paid plan. The same applies when a paid plan ends. Your data and AI Wallet
            credits stay intact, and full access returns as soon as you subscribe.
          </p>

          <h2>5. Cancelling</h2>
          <p>
            Nothing renews on its own, so there is nothing to cancel — simply don't make the next
            payment. You keep access for the month you have already paid for. If you want your account
            and data deleted entirely, email{" "}
            <a href="mailto:support@ezzysync.com">support@ezzysync.com</a>. See our{" "}
            <a href="/refund-policy">Refund Policy</a> for how refunds work.
          </p>

          <h2>6. Your data</h2>
          <p>
            Any leads, bookings, customer records, and itineraries you enter into EzzySync belong to you
            and your agency, not to us. Each agency's data is kept isolated from every other agency on
            the platform. If you close your account, you can request an export of your data before we
            delete it — see our <a href="/privacy">Privacy Policy</a> for details.
          </p>

          <h2>7. Acceptable use</h2>
          <p>You agree not to use EzzySync to:</p>
          <ul>
            <li>Send unsolicited bulk messages (spam) via the WhatsApp or email features.</li>
            <li>Store or process data you don't have the right to hold (e.g. client data collected without consent).</li>
            <li>Attempt to access another agency's data or disrupt the platform's operation.</li>
            <li>Use the platform for anything illegal under Indian law.</li>
          </ul>
          <p>We may suspend accounts that violate this.</p>

          <h2>8. Third-party services</h2>
          <p>
            Some features depend on accounts you connect yourself — the Meta WhatsApp Cloud API or a
            personal WhatsApp number linked by QR code, an Instagram account for Direct messages, and
            Google OAuth if you choose to send email through your own Gmail account. Your use of those
            services is also subject to their own terms, and linking a personal WhatsApp or Instagram
            account is your decision and your responsibility under those platforms' rules.
          </p>

          <h2>9. Service availability</h2>
          <p>
            We aim to keep EzzySync available and working, but we don't guarantee uninterrupted uptime.
            We're not liable for losses caused by downtime, maintenance, or issues with third-party
            services we depend on (payments, email, WhatsApp, AI features).
          </p>

          <h2>10. Limitation of liability</h2>
          <p>
            EzzySync is provided as-is. To the extent permitted by law, we aren't liable for indirect
            or consequential losses arising from your use of the platform. Our total liability for any
            claim is limited to the amount you paid us in the 3 months before the claim.
          </p>

          <h2>11. Changes to these terms</h2>
          <p>
            We may update these terms as the product changes. We'll update the date at the top of this
            page when we do. Continuing to use EzzySync after a change means you accept the update.
          </p>

          <h2>12. Governing law</h2>
          <p>These terms are governed by the laws of India.</p>

          <h2>13. Contact</h2>
          <p>
            Questions about these terms? Email <a href="mailto:support@ezzysync.com">support@ezzysync.com</a>.
          </p>
        </LegalContent>
      </main>
      <Footer crmUrl={crmUrl} />
    </div>
  );
}
