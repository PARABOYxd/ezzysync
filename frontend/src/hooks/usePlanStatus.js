import { useCallback, useEffect, useState } from 'react';
import { getCachedPlanStatus, getMyPlanStatus, PLAN_STATUS_EVENT } from '../services/planService';

/**
 * The tenant's live plan state, from the server.
 *
 * Screens used to work this out from the JWT: paid plan id means active,
 * otherwise count days since signup. That was already fragile - the token
 * carries whatever was true when it was minted - and it broke outright once
 * paid plans gained an expiry date. A tenant whose paid month had ended still
 * had `planId: 'PRO'` in their token, so the app showed them a normal
 * workspace while every API call behind it returned 403. They saw an app that
 * simply didn't work, with nothing telling them why.
 *
 * `/plans/me` is deliberately reachable while locked out, so it can be asked
 * exactly when access is gone.
 */
export function usePlanStatus() {
  const [status, setStatus] = useState(() => getCachedPlanStatus());
  const [loading, setLoading] = useState(() => !getCachedPlanStatus());

  // Re-reads the plan, e.g. after an AI action so the "left" count is current.
  const refresh = useCallback(() => getMyPlanStatus(true).then(setStatus).catch(() => {}), []);

  useEffect(() => {
    let active = true;
    getMyPlanStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        // A network failure must not throw up the paywall over a working
        // account - leaving status null means "not known to be expired".
        if (active && !getCachedPlanStatus()) setStatus(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const onUpdated = (e) => {
      if (active && e.detail) setStatus(e.detail);
    };
    window.addEventListener(PLAN_STATUS_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(PLAN_STATUS_EVENT, onUpdated);
    };
  }, []);

  return {
    loading,
    refresh,
    plan: status?.plan || null,
    limits: status?.limits || null,
    usage: status?.usage || null,
    isExpired: status?.plan?.isExpired === true,
    isTrial: status?.plan?.isTrial === true,
    trialDaysLeft: status?.plan?.trialDaysLeft,
    // Which plan lapsed, when one did, so a renewal can be offered directly.
    lapsedPlanId: status?.plan?.lapsedPlanId || null,
    expiresAt: status?.plan?.expiresAt || null,
    isLegacy: status?.plan?.isLegacy === true,
    billingCycle: status?.plan?.billingCycle || null,
    // Up to 3 days after the end date: all but AI works. Then view-only.
    inGrace: status?.plan?.inGrace === true,
    graceEndsAt: status?.plan?.graceEndsAt || null,
    graceDaysLeft: status?.plan?.graceDaysLeft ?? null,
    isReadOnly: status?.plan?.isReadOnly === true,
    // The switches over AI that runs on its own (Settings > AI Control).
    aiControl: status?.aiControl || null,
  };
}

export default usePlanStatus;
