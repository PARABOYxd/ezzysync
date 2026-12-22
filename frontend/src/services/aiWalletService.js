import api from './api';
import { invalidatePlanStatusCache } from './planService';
import { runRazorpayCheckout } from './paymentService';

/**
 * The AI Wallet: prepaid AI credits used after the month's plan credits run
 * out. Packs and prices come from the server (GET /api/ai-wallet), so the
 * modal can never offer a price the checkout will not charge.
 */

export const getWallet = () => api.get('/ai-wallet').then((r) => r.data);

export const createTopUpOrder = (packId) =>
  api.post('/ai-wallet/create-order', { packId }).then((r) => r.data);

export const verifyTopUp = (payload) =>
  api.post('/ai-wallet/verify', payload).then((r) => {
    invalidatePlanStatusCache();
    return r.data;
  });

export function openWalletCheckout({ pack, user, onSuccess, onError, onDismiss }) {
  return runRazorpayCheckout({
    createOrder: () => createTopUpOrder(pack.id),
    verify: verifyTopUp,
    description: `${Number(pack.credits).toLocaleString('en-IN')} AI credits`,
    user,
    onSuccess,
    onError,
    onDismiss,
  });
}

/** Opens the top-up modal from anywhere (DashboardLayout listens). */
export function requestWalletTopUp(detail = {}) {
  window.dispatchEvent(new CustomEvent('ai-wallet:open', { detail }));
}
