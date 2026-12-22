# EzzySync — Claude Code Rules

## 1. Context & Token Efficiency
- Before starting any task, read `PROJECT_STATUS.md`, `DEPLOYMENT_GUIDE.md`, and check `git status` / `git diff` to see current local changes.
- Keep token usage low: use targeted `rg` / `grep` searches and read only the relevant line ranges instead of reading entire large files.
- Keep responses concise and action-focused.

## 2. Git & Environment Rules
- Develop on `features/*` or `dev` first. Never push or merge to `main` without explicit user approval.
- Keep `backend/config/planCatalog.js` and `landing/src/data/plans.js` aligned (`node scripts/check-plan-prices.mjs` must pass).
- Keep marketing/ads/outreach files strictly inside `marketing/`.

## 3. Quality & Self-Verification Loop (Zero-Error Standard)
- For non-trivial work, plan the architecture and edge cases before editing.
- Match existing repo patterns (N-tier `routes -> controllers -> services -> repositories`, parameterized SQL, `tenant_id` isolation).
- Do not stop until checks pass: run relevant tests (`cd backend && npm test`), syntax/lint checks, and builds (`frontend`, `AdminFE`, `landing` as affected), and fix every error.
- Re-check your diff for edge cases, security/auth gaps, and regressions before finishing, then provide a short manual test-case list (`Action -> Expected Result`).
