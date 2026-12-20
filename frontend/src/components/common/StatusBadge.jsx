import React from 'react';

const TRAVEL_STYLES = {
  Confirming: 'badge-contacted',
  Booked: 'badge-followup',
  Completed: 'badge-confirmed',
  Cancelled: 'badge-lost',
};

const PAYMENT_STYLES = {
  Pending: 'badge-lost',
  Partial: 'badge-quoted',
  Paid: 'badge-confirmed',
};

export function TravelStatusBadge({ status }) {
  return <span className={`badge-tint ${TRAVEL_STYLES[status] || 'badge-lost'}`}>{status}</span>;
}

export function PaymentStatusBadge({ status }) {
  return <span className={`badge-tint ${PAYMENT_STYLES[status] || 'badge-lost'}`}>{status}</span>;
}

const QUOTATION_STYLES = {
  Draft: 'badge-lost',
  Sent: 'badge-contacted',
  Accepted: 'badge-confirmed',
};

export function QuotationStatusBadge({ status }) {
  return (
    <span className={`badge-tint ${QUOTATION_STYLES[status] || 'badge-lost'}`}>
      {status}
    </span>
  );
}

const LEAD_STAGE_STYLES = {
  New: 'badge-new',
  Contacted: 'badge-contacted',
  Qualified: 'badge-quoted',
  Negotiating: 'badge-followup',
  'Future Plan': 'badge-lost',
  Won: 'badge-confirmed',
  Lost: 'badge-lost',
};

export function LeadStageBadge({ stage }) {
  return <span className={`badge-tint ${LEAD_STAGE_STYLES[stage] || 'badge-lost'}`}>{stage}</span>;
}

const LEAD_PRIORITY_STYLES = {
  Hot: 'badge-hot',
  Warm: 'badge-quoted',
  Cold: 'badge-lost',
};

/** Hot/Warm/Cold - computed server-side from departure proximity and recent
 * activity (see backend leadRepository.recomputeAllPriorities), not set by
 * hand, so this is read-only everywhere it's shown. */
export function LeadPriorityBadge({ priority, stage }) {
  if (stage === 'Won' || stage === 'Lost' || stage === 'Future Plan' || !priority) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  return <span className={`badge-tint ${LEAD_PRIORITY_STYLES[priority] || 'badge-lost'}`}>{priority}</span>;
}

const BATCH_STATUS_STYLES = {
  Planning: 'badge-new',
  Confirmed: 'badge-confirmed',
  Ongoing: 'badge-followup',
  Completed: 'badge-quoted',
  Cancelled: 'badge-lost',
};

export function BatchStatusBadge({ status }) {
  return <span className={`badge-tint ${BATCH_STATUS_STYLES[status] || 'badge-lost'}`}>{status}</span>;
}

const FOLLOW_UP_STATUS_STYLES = {
  New: 'badge-new',
  Followup: 'badge-followup',
  Scheduled: 'badge-contacted',
  Confirming: 'badge-quoted',
  Done: 'badge-confirmed',
  'Follow-up Done': 'badge-confirmed',
};

export function FollowUpStatusBadge({ status }) {
  return <span className={`badge-tint ${FOLLOW_UP_STATUS_STYLES[status] || 'badge-lost'}`}>{status}</span>;
}
