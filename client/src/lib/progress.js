// Turns a ticket's real activity log into checkpoint steps — the tracker
// shows what actually happened (and when), not an abstract fixed-length
// stepper, so a complaint resolved directly at triage shows 2 steps, not
// 5 with 3 fabricated as "skipped".
function labelForEvent(event) {
  if (/^Complaint logged/i.test(event)) return 'Ticket Created';
  if (/^Resolved directly/i.test(event)) return 'Resolved at Triage';
  if (/^Escalated to vendor/i.test(event)) return 'Vendor Escalated';
  if (/^Unit received/i.test(event)) return 'In Repair';
  if (/^Repair complete/i.test(event)) return 'Resolved';
  if (/^Vendor quoted/i.test(event)) return 'Cost Quoted';
  if (/^Repair paused/i.test(event)) return 'Awaiting Parts';
  if (/^Part received/i.test(event)) return 'Repair Resumed';
  if (/^Vendor recommends replacement/i.test(event)) return 'Replacement Recommended';
  if (/cannot service this asset/i.test(event)) return 'Reassignment Requested';
  if (/^Repair cost approved/i.test(event)) return 'Cost Approved';
  if (/^Repair cost declined/i.test(event)) return 'Cost Declined';
  if (/^Replacement approved/i.test(event)) return 'Replacement Approved';
  if (/^Replacement declined/i.test(event)) return 'Replacement Declined';
  if (/^Reassigned to/i.test(event)) return 'Reassigned';
  if (/^Rejected by/i.test(event)) return 'Rejected';
  return event;
}

function formatTime(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toTimeString().slice(0, 5);
}

const NEXT_STAGE = {
  Logged: 'Triage',
  'L1 Review': 'Triage',
  'L2 Vendor Assigned': 'Vendor Update',
  'Cost Approval Pending': 'Admin Decision',
  'In Repair': 'Resolved',
  'Awaiting Parts': 'Repair Resume',
  'Replacement Recommended': 'Admin Decision',
  'Reassignment Requested': 'Admin Decision',
};

export function buildProgressSteps(log, status) {
  const steps = (log || []).map((entry) => ({
    label: labelForEvent(entry.event),
    time: formatTime(entry.ts),
    state: 'done',
  }));

  if (status !== 'Resolved' && status !== 'Rejected') {
    if (steps.length) steps[steps.length - 1].state = 'active';
    const next = NEXT_STAGE[status];
    if (next) steps.push({ label: next, time: null, state: 'pending' });
  }

  return steps;
}
