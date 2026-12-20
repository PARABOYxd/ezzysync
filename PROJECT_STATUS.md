# EzzySync — Project Status & Handoff

> Read this file first in any new conversation so full context, infrastructure, branches, and pending phases stay 100% synced.

## 1. Current Git Branches & Rules
- **`main` (Production):** Live production (`ezzysync.com`, `app.ezzysync.com`, `admin.ezzysync.com`, Railway backend). Never push unverified code here directly.
- **`dev` (Staging / Preview):** Live staging (`preview.ezzysync.com`, `dev.ezzysync.com`, `dev-admin.ezzysync.com`, Render `ezzysync` & `ezzysync-admin-dev`, Neon Postgres `ezzysync-dev`).
- **`features/AI` (Current Active Local Branch, branched from `dev`):** Holds Phase 1 changes locally (not pushed yet).
- **Workflow:** `features/*` → test locally → push/merge to `dev` → verify on `preview.ezzysync.com` & `dev.ezzysync.com` → merge `dev` into `main`.

## 2. Completed Work
- **Full Prod/Dev Infrastructure & Docs:** See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for all URLs, env vars, Vercel/Render/Railway/Neon/Hostinger DNS setup.
- **Local Setup:** PostgreSQL (`whatsappBusinessCRM`), Backend (`:5001`), CRM Frontend (`:5173`), Landing (`:3000`).
- **Marketing Workspace:** Created isolated [marketing/README.md](marketing/README.md) folder for ads, reels, talking-host videos, and outreach so marketing work stays separate from app code.
- **Phase 1 — AI Subscription & Wallet Copy (Done locally on `features/AI`):**
  - Updated `landing/src/data/plans.js` & `backend/config/planCatalog.js`:
    - 30-day Free Trial: `100 AI Credits included`.
    - Solo Agent (`₹999/month`): `1 login`, `500 AI Credits / month`, `WhatsApp Live Chat (1-on-1)`, core CRM + quotes/invoices + Razorpay.
    - Agency Growth (`₹2,499/month`): `Up to 5 team logins (₹399/user/mo extra)`, `2,000 AI Credits / month`, `WhatsApp AI Auto-Reply (Autopilot)`, `Bulk WhatsApp Broadcasts`, `Group Tours & Supplier Costing`, `Meta Lead Ads & Google Sheets Auto-Sync`, `Branded PDFs, GST quotes & invoices`.
    - AI Wallet Top-up Packs (never expire): `₹299` (500), `₹499` (1,000), `₹999` (2,500).
  - Updated `landing/src/components/sections/Pricing.js` (AI Credits Wallet & Add-Ons section + `AI_ACTION_NOTE` under AI Credits).
  - Updated `landing/src/data/landingData.js`, `landing/src/app/pricing/page.js`, `landing/src/content/comparePages.js`, and `landing/src/content/pageDepth.js` so all price references read from `plans.js`.
  - Verified locally: `node scripts/check-plan-prices.mjs`, `npm run lint`, `npm run build`, and `npm run seo:audit` all pass with 0 errors.

## 3. Pending Phases (Next Up)
- **Phase 2 (Backend):** AI Wallet DB tables (`ai_wallet_credits`, `ai_wallet_transactions`), `aiUsageService.js` monthly-first-then-wallet deduction (`100` Trial / `500` Solo / `2,000` Growth), and Solo vs Agency Growth feature gating (`Bulk Broadcasts`, `AI Autopilot`, `Group Tours/Costing`, `Meta/Sheets Auto-Sync`).
- **Phase 3 (Backend + Razorpay):** Razorpay order + verify endpoints for AI Wallet packs (`₹299` / `₹499` / `₹999`) and extra seat add-on (`₹399/user/month`).
- **Phase 4 (CRM Frontend):** Live AI Credits + Wallet meter, 1-click Razorpay top-up modal, and clean upgrade prompts on locked Growth features.
- **Phase 5 (AdminBE / AdminFE + Launch):** Admin AI usage & wallet balance controls, full `dev` E2E Razorpay test-mode verification, then merge `dev` → `main`.
