const STATUS_CLASS = {
  Logged: 'rct-badge-neutral',
  'L1 Review': 'rct-badge-review',
  'L2 Vendor Assigned': 'rct-badge-escalated',
  'Cost Approval Pending': 'rct-badge-pending',
  'In Repair': 'rct-badge-repair',
  'Awaiting Parts': 'rct-badge-pending',
  'Replacement Recommended': 'rct-badge-sev-high',
  'Reassignment Requested': 'rct-badge-pending',
  Resolved: 'rct-badge-resolved',
  Rejected: 'rct-badge-neutral',
  Requested: 'rct-badge-pending',
  Approved: 'rct-badge-queue',
  Declined: 'rct-badge-sev-high',
  Provisioned: 'rct-badge-resolved',
};

const SEV_CLASS = {
  High: 'rct-badge-sev-high',
  Medium: 'rct-badge-sev-medium',
  Low: 'rct-badge-sev-low',
};

// The left status rail on a row reads off this — one colour per lifecycle
// state, independent of the badge styling above.
export const STATUS_RAIL_COLOR = {
  Logged: 'var(--rct-st-neutral-fg)',
  'L1 Review': 'var(--rct-st-review-fg)',
  'L2 Vendor Assigned': 'var(--rct-st-escalated-fg)',
  'Cost Approval Pending': 'var(--rct-st-pending-fg)',
  'In Repair': 'var(--rct-st-repair-fg)',
  'Awaiting Parts': 'var(--rct-st-pending-fg)',
  'Replacement Recommended': 'var(--rct-sev-high-fg)',
  'Reassignment Requested': 'var(--rct-st-pending-fg)',
  Resolved: 'var(--rct-st-resolved-fg)',
  Rejected: 'var(--rct-st-neutral-fg)',
  Requested: 'var(--rct-st-pending-fg)',
  Approved: 'var(--rct-st-queue-fg)',
  Declined: 'var(--rct-sev-high-fg)',
  Provisioned: 'var(--rct-st-resolved-fg)',
};

export function StatusBadge({ status }) {
  return (
    <span className={`rct-badge ${STATUS_CLASS[status] || 'rct-badge-neutral'}`}>
      <span className="rct-dot" />
      {status}
    </span>
  );
}

const ASSET_STATUS_CLASS = {
  Active: 'rct-badge-resolved',
  'In Repair': 'rct-badge-repair',
  'Recovery Initiated': 'rct-badge-pending',
  Delisted: 'rct-badge-neutral',
};

export function AssetStatusBadge({ status }) {
  return (
    <span className={`rct-badge ${ASSET_STATUS_CLASS[status] || 'rct-badge-neutral'}`}>
      <span className="rct-dot" />
      {status}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  return (
    <span className={`rct-badge ${SEV_CLASS[severity] || 'rct-badge-neutral'}`}>
      <span className="rct-dot" />
      {severity}
    </span>
  );
}

const SLA_CLASS = {
  'on-track': 'rct-badge-resolved',
  'at-risk': 'rct-badge-pending',
  breached: 'rct-badge-sev-high',
  met: 'rct-badge-resolved',
  missed: 'rct-badge-sev-high',
};

export function SlaBadge({ sla, label }) {
  if (!sla) return <span className="rct-badge rct-badge-neutral">—</span>;
  return (
    <span className={`rct-badge ${SLA_CLASS[sla.state] || 'rct-badge-neutral'}`}>
      <span className="rct-dot" />
      {label}
    </span>
  );
}
