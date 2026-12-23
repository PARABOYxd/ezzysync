import api from './api';

export const getDueFollowUps = (params) => api.get('/follow-ups', { params }).then((r) => r.data.followUps);
export const getCompletedFollowUps = (params) => api.get('/follow-ups/completed', { params }).then((r) => r.data.followUps);
export const getUnscheduled = (params) => api.get('/follow-ups/unscheduled', { params }).then((r) => r.data);
export const markFollowUpDone = (id, data) => api.patch(`/follow-ups/${id}/done`, data).then((r) => r.data.followUp);
export const rescheduleFollowUp = (id, data) => api.patch(`/follow-ups/${id}/reschedule`, data).then((r) => r.data.followUp);
