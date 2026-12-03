// Namespaced (RCT_ = this project's original working name, kept internally
// for the DB/CSS/role prefixes even after the product was renamed to VISD —
// Vasista Infra Service Desk — since renaming the prefix everywhere would be
// a large mechanical change for no functional benefit) so role ids never
// collide if this module is later mounted inside Synapse, which uses its own
// SYNAPSE_* roleIds.
export const ROLES = {
  EMPLOYEE: 'RCT_EMPLOYEE',
  NETWORK_ADMIN: 'RCT_NETWORK_ADMIN',
  VENDOR: 'RCT_VENDOR',
};

export const ROLE_LABELS = {
  [ROLES.EMPLOYEE]: 'Employee',
  [ROLES.NETWORK_ADMIN]: 'Network Admin',
  [ROLES.VENDOR]: 'Vendor',
};

export const COMPLAINT_STATUS = {
  LOGGED: 'Logged',
  L1_REVIEW: 'L1 Review',
  VENDOR_ASSIGNED: 'L2 Vendor Assigned',
  COST_APPROVAL: 'Cost Approval Pending',
  IN_REPAIR: 'In Repair',
  AWAITING_PARTS: 'Awaiting Parts',
  REPLACEMENT_RECOMMENDED: 'Replacement Recommended',
  REASSIGNMENT_REQUESTED: 'Reassignment Requested',
  RESOLVED: 'Resolved',
  REJECTED: 'Rejected',
};

// Rough ordinal for "how far along" a ticket is — branch states share the
// index of the mainline stage they forked from, since progress is really
// explained by the real log timeline (see client lib/progress.js), not by
// this number.
export const COMPLAINT_STEP_INDEX = {
  [COMPLAINT_STATUS.LOGGED]: 0,
  [COMPLAINT_STATUS.L1_REVIEW]: 1,
  [COMPLAINT_STATUS.VENDOR_ASSIGNED]: 2,
  [COMPLAINT_STATUS.COST_APPROVAL]: 2,
  [COMPLAINT_STATUS.REASSIGNMENT_REQUESTED]: 2,
  [COMPLAINT_STATUS.IN_REPAIR]: 3,
  [COMPLAINT_STATUS.AWAITING_PARTS]: 3,
  [COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED]: 3,
  [COMPLAINT_STATUS.RESOLVED]: 4,
  [COMPLAINT_STATUS.REJECTED]: 4,
};

// Terminal statuses never re-open.
export const COMPLAINT_TERMINAL = new Set([COMPLAINT_STATUS.RESOLVED, COMPLAINT_STATUS.REJECTED]);

// SLA target = hours from creation to resolution, on a 24/7 calendar clock
// (not true business-hours — that needs holiday/weekend calendar logic this
// build doesn't have yet). The clock pauses whenever the ticket is blocked
// on someone else's decision rather than active work, so a slow approver
// doesn't count against the vendor/admin actually doing the job.
export const SEVERITY_SLA_HOURS = { High: 8, Medium: 72, Low: 120 };

export const SLA_PAUSE_STATUSES = new Set([
  COMPLAINT_STATUS.COST_APPROVAL,
  COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED,
  COMPLAINT_STATUS.REASSIGNMENT_REQUESTED,
  COMPLAINT_STATUS.AWAITING_PARTS,
]);

export const SOFTWARE_STATUS = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
  PROVISIONED: 'Provisioned',
};

export const LAPTOP_REQUEST_STATUS = {
  ASSESSMENT: 'Assessment',
  ASSIGNED: 'Assigned',
  FULFILLED: 'Fulfilled',
  CLOSED: 'Completed',
};
