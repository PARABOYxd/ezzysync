import api from './api';
import { invalidatePlanStatusCache } from './planService';

// No default plan and no amount. A caller that forgets the plan now gets a
// clear 400 back instead of silently opening a checkout for the priciest one,
// and the price is decided by the server from the plan catalog.
export const createSubscriptionOrder = (planId, billingCycle = 'month') =>
  api.post('/payments/create-subscription-order', { planId, billingCycle }).then((r) => r.data);

export const verifySubscription = (payload) =>
  api.post('/payments/verify-subscription', payload).then((r) => {
    invalidatePlanStatusCache();
    return r.data;
  });

/**
 * Dynamically loads Razorpay checkout.js script if not already loaded.
 */
export function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

/**
 * Opens Razorpay Standard Checkout for an order our server creates.
 *
 * Shared by plan purchases and AI Wallet top-ups: `createOrder` asks the
 * backend for an order (the amount is always decided there), `verify` sends
 * the signed result back. Errors arrive as one user-readable string.
 */
export async function runRazorpayCheckout({ createOrder, verify, description, user, onSuccess, onError, onDismiss }) {
  const loaded = await loadRazorpayScript();
  if (!loaded) {
    onError?.('Razorpay could not load. Please check your internet connection and try again.');
    return;
  }

  let order;
  try {
    order = await createOrder();
  } catch (err) {
    onError?.(err.response?.data?.message || err.message || 'Could not start the payment. Please try again.');
    return;
  }

  if (!order?.id) {
    onError?.('Could not start the payment. Please try again.');
    return;
  }

  const options = {
    key: order.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID,
    amount: order.amount,
    currency: order.currency || 'INR',
    name: 'EzzySync CRM',
    description,
    image: '/logo.png',
    order_id: order.id,
    prefill: {
      name: user?.name || '',
      email: user?.email || '',
      contact: user?.phone || '',
    },
    theme: { color: '#F97316' },
    handler: async (response) => {
      try {
        const result = await verify({
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_order_id: response.razorpay_order_id,
          razorpay_signature: response.razorpay_signature,
        });
        onSuccess?.(result);
      } catch (err) {
        onError?.(
          err.response?.data?.message ||
            'We could not confirm the payment. If money was deducted, it will be applied automatically within a few minutes.'
        );
      }
    },
    modal: {
      ondismiss: () => onDismiss?.(),
    },
  };

  try {
    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (response) => {
      onError?.(response.error?.description || 'The payment did not go through. No money was taken.');
    });
    rzp.open();
  } catch (err) {
    onError?.(err?.message || 'Could not open the payment window.');
  }
}

/** Plan checkout: monthly or yearly, priced by the server (+ GST). */
export function openRazorpayCheckout({ planId, billingCycle = 'month', planName = 'Plan', user, onSuccess, onError, onDismiss }) {
  return runRazorpayCheckout({
    createOrder: () => createSubscriptionOrder(planId, billingCycle),
    verify: (payload) => verifySubscription({ ...payload, planId }),
    description: `${planName} (${billingCycle === 'year' ? 'yearly' : 'monthly'})`,
    user,
    onSuccess,
    onError,
    onDismiss,
  });
}
