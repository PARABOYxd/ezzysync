import { PLANS, TRIAL_LABEL, TRIAL_AI_CREDITS, PRICE_GST_NOTE, AI_ACTION_NOTE, AI_CHAT_NOTE, PLAN_END_RULES, AI_WALLET_PACKS, BROADCAST_NOTE, INCLUDED_FEATURES } from "@/data/plans";
import { SITE_URL } from "@/lib/siteLinks";

/**
 * /pricing.md - plain pricing for AI assistants, built from data/plans.js
 * (itself checked against the backend catalog in CI), so the numbers here
 * are always the ones customers are charged.
 */
export const dynamic = "force-static";

const planSection = (p) =>
  [
    `## ${p.name} — ${p.price}${p.period.startsWith("/") ? p.period : `, ${p.period}`}`,
    p.blurb,
    ...(p.annual ? [p.annual] : []),
    ...(p.featuresIntro ? [p.featuresIntro] : []),
    ...p.features.map((f) => `- ${f}`),
  ].join("\n");

export function GET() {
  const text = `# EzzySync pricing

Every plan starts with a ${TRIAL_LABEL} with full Growth access and ${TRIAL_AI_CREDITS} AI Credits. No credit card. Cancel or switch plans any time.
Prices in Indian rupees, exclusive of 18% GST. Yearly billing: 2 months free. AI Credits: ${AI_ACTION_NOTE} ${AI_CHAT_NOTE} Full page: ${SITE_URL}/pricing

## Included in every plan
${INCLUDED_FEATURES.map((f) => `- ${f}`).join("\n")}

${BROADCAST_NOTE}

${PLANS.map(planSection).join("\n\n")}

## AI Credits wallet (top-ups, never expire)
${AI_WALLET_PACKS.map((p) => `- ${p.credits} credits — ${p.price} ${PRICE_GST_NOTE}`).join("\n")}

## When a plan or trial ends
${PLAN_END_RULES.map((r) => `- ${r.when}: ${r.what}`).join("\n")}
`;
  return new Response(text, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
