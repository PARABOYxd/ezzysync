# EzzySync Project Rules

- Before starting work in a new conversation, read `PROJECT_STATUS.md` and `DEPLOYMENT_GUIDE.md` in the repo root to stay synced on completed work, live URLs, and pending phases.
- **Git workflow:** Always develop on `features/*` or `dev` first, test locally and on `dev` (`preview.ezzysync.com`, `dev.ezzysync.com`, `dev-admin.ezzysync.com`), and only merge to `main` when explicitly approved.
- **Pricing sync:** Keep `backend/config/planCatalog.js` and `landing/src/data/plans.js` aligned (`node scripts/check-plan-prices.mjs` must pass).
- **Marketing isolation:** Put all marketing, social/reel assets, and ad/outreach docs inside `marketing/` (never mix into `backend/`, `frontend/`, or `landing/`).
