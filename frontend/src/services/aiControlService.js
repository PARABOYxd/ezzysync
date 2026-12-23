import api from './api';
import { getMyPlanStatus } from './planService';

/**
 * The switches over AI that runs on its own. The current values arrive with
 * the plan status (usePlanStatus().aiControl), so after a change every screen
 * is refreshed from there.
 */
const thenRefresh = async (request) => {
  const { data } = await request;
  await getMyPlanStatus(true).catch(() => {});
  return data.aiControl;
};

/** Pass only the switches to change: { autopilot?, autofill? }. */
export const updateAiControl = (changes) => thenRefresh(api.put('/ai-control', changes));

export const dismissAiNotice = () => thenRefresh(api.post('/ai-control/dismiss-notice'));
