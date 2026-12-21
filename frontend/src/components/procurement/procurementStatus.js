// One name and one tone for each procurement state, shared by every badge.
// Tones are the StatusBadge tones. See docs/PROCUREMENT_UI_UX_DESIGN_PLAN.md section 4.
const states = {
  window: {
    scheduled: ['Scheduled', 'neutral'], open: ['Open', 'success'], closing: ['Closing soon', 'warning'],
    closed: ['Closed', 'neutral'], paused: ['Paused', 'neutral'],
  },
  supplier: {
    pending_profile: ['Pending details', 'neutral'], to_verify: ['To verify', 'info'], needs_changes: ['Needs changes', 'warning'],
    active: ['Active', 'success'], inactive: ['Inactive', 'neutral'],
  },
  request: {
    draft: ['Draft', 'neutral'], submitted: ['Submitted', 'info'], returned: ['Returned', 'warning'],
    approved: ['Approved', 'success'], rejected: ['Rejected', 'danger'], withdrawn: ['Withdrawn', 'neutral'],
  },
  round: { draft: ['Draft','neutral'], open: ['Open','success'], closed: ['Closed','neutral'],
    cancelled: ['Cancelled','danger'], awarded: ['Awarded','success'] },
};

export function statusOf(kind, state) {
  const [label, tone] = states[kind]?.[state] || [String(state ?? 'Unknown'), 'neutral'];
  return { label, tone };
}

export const requestStatuses = Object.keys(states.request);

const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "Closes in 6 days", then hours, then minutes. `now` is passed in so callers control refresh.
export function timeLeft(closesAt, now) {
  const left = +new Date(closesAt) - now;
  if (left <= 0) return 'Closed';
  if (left >= day) return `Closes in ${plural(Math.floor(left / day), 'day')}`;
  if (left >= hour) return `Closes in ${plural(Math.floor(left / hour), 'hour')}`;
  return `Closes in ${plural(Math.max(1, Math.ceil(left / minute)), 'minute')}`;
}

// A window inside the last day is "Closing soon".
export function windowState(period, now) {
  if (!period.enabled) return 'paused';
  if (now < +new Date(period.opens_at)) return 'scheduled';
  const left = +new Date(period.closes_at) - now;
  if (left <= 0) return 'closed';
  return left < day ? 'closing' : 'open';
}

// Refresh once a minute, and every second only in the last ten minutes.
export function refreshDelay(closesAt, now) {
  const left = +new Date(closesAt) - now;
  return left > 0 && left <= 10 * minute ? 1000 : minute;
}
