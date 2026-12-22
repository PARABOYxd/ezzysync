---
description: Plan, implement cleanly, verify with tests/builds, self-review, and output manual test cases.
---

Execute the user's request following `CLAUDE.md` strictly:

1. **Inspect First (Low Token):** Check `git status`, `git diff`, and `rg` for relevant files only. Do not assume unverified code.
2. **Plan & Implement:** Outline a concise plan, then implement production-grade code matching existing repo patterns (`tenant_id` isolation, validation, error handling).
3. **Verify & Rework Loop:** Run affected tests, lint, and builds (`node scripts/check-plan-prices.mjs`, `cd backend && npm test`, `npm run build`). Fix all errors and audit edge cases until clean.
4. **Summary & Test Cases:** Give a short summary of changes and a manual test-case checklist (`Action -> Expected Result`).

Task: $ARGUMENTS
