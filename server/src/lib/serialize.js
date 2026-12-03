import { ROLE_LABELS, SEVERITY_SLA_HOURS, SLA_PAUSE_STATUSES, COMPLAINT_TERMINAL } from './constants.js';

// SLA is computed at read time from stored fields rather than a cron job —
// cheap at this org's scale (~100 employees, a handful of open tickets at
// once) and always reflects "right now" with no background job to keep in sync.
export function computeSla(row) {
  const targetHours = SEVERITY_SLA_HOURS[row.severity_id];
  const loggedAt = new Date(row.logged_date);
  if (!targetHours || Number.isNaN(loggedAt.getTime())) return null;

  let pausedMs = row.paused_ms || 0;
  if (SLA_PAUSE_STATUSES.has(row.status_id) && row.pause_started_date) {
    pausedMs += Date.now() - new Date(row.pause_started_date).getTime();
  }

  const targetMs = targetHours * 60 * 60 * 1000;
  const dueAt = new Date(loggedAt.getTime() + targetMs + pausedMs);
  const isTerminal = COMPLAINT_TERMINAL.has(row.status_id);
  const referenceNow = isTerminal ? new Date(row.last_updated_date) : new Date();
  const remainingMs = dueAt.getTime() - referenceNow.getTime();

  let state;
  if (isTerminal) state = remainingMs >= 0 ? 'met' : 'missed';
  else if (remainingMs < 0) state = 'breached';
  else if (remainingMs <= targetMs * 0.25) state = 'at-risk';
  else state = 'on-track';

  return { dueAt: dueAt.toISOString(), state, remainingMs: Math.round(remainingMs), targetHours };
}

export function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role,
    vendorName: user.vendor_name || null,
    initials: user.initials,
  };
}

export function publicComplaint(row, attachments = []) {
  return {
    id: row.ticket_no,
    employee: row.party_name,
    serial: row.asset_serial,
    category: row.category,
    severity: row.severity_id,
    description: row.description,
    status: row.status_id,
    stepIndex: row.step_index,
    resolvedAtL1: !!row.resolved_at_l1,
    vendor: row.vendor_name,
    logged: row.logged_date,
    updatedAt: row.last_updated_date,
    costAmount: row.cost_amount,
    assignedApproverId: row.assigned_approver_party_id,
    assignedApprover: row.assigned_approver_party_name,
    costDecidedById: row.cost_decided_by_party_id,
    costDecidedBy: row.cost_decided_by_party_name,
    costDecidedAt: row.cost_decided_date,
    sla: computeSla(row),
    attachments: attachments.map((p) => ({ filename: p.photo_filename, originalName: p.original_name })),
  };
}

export function publicSoftwareRequest(row, attachments = []) {
  return {
    id: row.request_no,
    employee: row.party_name,
    softwareName: row.software_name,
    justification: row.justification,
    estimatedCost: row.estimated_cost,
    status: row.status_id,
    decidedById: row.decided_by_party_id,
    decidedBy: row.decided_by_party_name,
    decidedAt: row.decided_date,
    declineReason: row.decline_reason,
    provisionedAt: row.provisioned_date,
    createdAt: row.created_date,
    assignedApproverId: row.assigned_approver_party_id,
    assignedApprover: row.assigned_approver_party_name,
    attachments: attachments.map((p) => ({ filename: p.photo_filename, originalName: p.original_name })),
  };
}

export function publicAsset(row) {
  return {
    id: row.asset_id,
    serial: row.serial_number,
    additionalSerials: row.additional_serials,
    make: row.make_name,
    model: row.model_name,
    ram: row.ram,
    ssd: row.ssd,
    processor: row.processor,
    generation: row.generation,
    adaptor: row.adaptor,
    category: row.category,
    assignedEmployeeId: row.assigned_party_id,
    assignedEmployeeName: row.assigned_party_name,
    status: row.status_id,
    vendorName: row.vendor_name,
    monthlyRent: row.monthly_rent,
    purchaseDate: row.purchase_date,
    notes: row.notes,
    createdDate: row.created_date,
    recoveryInitiatedDate: row.recovery_initiated_date,
    recoveryInitiatedBy: row.recovery_initiated_by_party_name,
    recoveredDate: row.recovered_date,
    recoveredBy: row.recovered_by_party_name,
  };
}

export function publicWifi(row) {
  return {
    id: row.circuit_id,
    siteName: row.site_name,
    provider: row.provider_name,
    plan: row.plan_name,
    monthlyCost: row.monthly_cost,
    bandwidth: row.bandwidth,
    contractEnd: row.contract_end_date,
    notes: row.notes,
  };
}

export function publicProject(row) {
  return { id: row.project_id, name: row.project_name, description: row.description };
}

export function publicServer(row) {
  return {
    id: row.server_id,
    projectId: row.project_id,
    projectName: row.project_name,
    name: row.server_name,
    provider: row.provider_name,
    spec: row.spec_text,
    environment: row.environment_id,
    monthlyCost: row.monthly_cost,
    notes: row.notes,
  };
}

export function publicVendor(row) {
  return {
    id: row.vendor_id,
    name: row.vendor_name,
    specialty: row.specialty,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    notes: row.notes,
  };
}

export function publicLaptopRequest(row, photos = []) {
  return {
    id: row.request_no,
    employeeId: row.assigned_party_id,
    employee: row.assigned_party_name,
    laptopDetails: row.laptop_details,
    vendor: row.vendor_name,
    status: row.status_id,
    trackingDetails: row.tracking_details,
    comments: row.vendor_comments,
    createdAt: row.created_date,
    fulfilledAt: row.fulfilled_date,
    photos: photos.map((p) => ({ filename: p.photo_filename, originalName: p.original_name })),
    contactNumber: row.contact_number,
    designation: row.designation,
    requestType: row.request_type,
    workLocation: row.work_location,
    fulfilledAssetSerial: row.fulfilled_asset_serial,
    closedAt: row.closed_date,
    closedBy: row.closed_by_party_name,
  };
}

export function publicAuditEntry(row) {
  return {
    id: row.id,
    ts: row.ts,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role ? ROLE_LABELS[row.actor_role] || row.actor_role : null,
    text: row.text,
  };
}

export function publicComment(row) {
  return {
    id: row.comment_id,
    authorName: row.author_party_name,
    authorRole: row.author_role_id,
    roleLabel: ROLE_LABELS[row.author_role_id] || row.author_role_id,
    body: row.comment_text,
    createdAt: row.created_date,
  };
}

