import React from 'react';
import { usePlanCatalog } from '../../hooks/usePlanCatalog.js';

/**
 * " · 5 credits" on an AI button, so the price is seen before the click. The
 * number is the server's own (what it will charge); nothing shows until known.
 */
export default function AiCostTag({ feature, className = 'opacity-80 font-medium' }) {
  const { aiCreditCosts } = usePlanCatalog();
  const cost = aiCreditCosts?.[feature];
  if (!cost) return null;
  return <span className={className}>· {cost} {cost === 1 ? 'credit' : 'credits'}</span>;
}
