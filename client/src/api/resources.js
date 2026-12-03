import { apiFetch, apiDownload } from './client.js';

export const AuthApi = {
  login: (email, password) => apiFetch('/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => apiFetch('/auth/logout', { method: 'POST' }),
  me: () => apiFetch('/auth/me'),
};

export const ComplaintsApi = {
  list: () => apiFetch('/complaints'),
  log: (ticketNo) => apiFetch(`/complaints/${ticketNo}/log`),
  comments: (ticketNo) => apiFetch(`/complaints/${ticketNo}/comments`),
  addComment: (ticketNo, body) => apiFetch(`/complaints/${ticketNo}/comments`, { method: 'POST', body: { body } }),
  create: (payload) => apiFetch('/complaints', { method: 'POST', body: payload }),
  resolveAtL1: (ticketNo) => apiFetch(`/complaints/${ticketNo}/resolve-l1`, { method: 'POST' }),
  escalate: (ticketNo, vendor) =>
    apiFetch(`/complaints/${ticketNo}/escalate`, { method: 'POST', body: { vendor } }),
  reject: (ticketNo, reason) => apiFetch(`/complaints/${ticketNo}/reject`, { method: 'POST', body: { reason } }),
  advance: (ticketNo, next) => apiFetch(`/complaints/${ticketNo}/advance`, { method: 'POST', body: { next } }),
  quoteCost: (ticketNo, amount, note) =>
    apiFetch(`/complaints/${ticketNo}/quote-cost`, { method: 'POST', body: { amount, note } }),
  awaitParts: (ticketNo, note) => apiFetch(`/complaints/${ticketNo}/await-parts`, { method: 'POST', body: { note } }),
  resumeRepair: (ticketNo) => apiFetch(`/complaints/${ticketNo}/resume-repair`, { method: 'POST' }),
  recommendReplacement: (ticketNo, reason) =>
    apiFetch(`/complaints/${ticketNo}/recommend-replacement`, { method: 'POST', body: { reason } }),
  requestReassignment: (ticketNo, reason) =>
    apiFetch(`/complaints/${ticketNo}/request-reassignment`, { method: 'POST', body: { reason } }),
  assignCostApprover: (ticketNo, approverId) =>
    apiFetch(`/complaints/${ticketNo}/assign-approver`, { method: 'POST', body: { approverId } }),
  approveCost: (ticketNo) => apiFetch(`/complaints/${ticketNo}/approve-cost`, { method: 'POST' }),
  declineCost: (ticketNo, reason) =>
    apiFetch(`/complaints/${ticketNo}/decline-cost`, { method: 'POST', body: { reason } }),
  approveReplacement: (ticketNo) => apiFetch(`/complaints/${ticketNo}/approve-replacement`, { method: 'POST' }),
  rejectReplacement: (ticketNo, reason) =>
    apiFetch(`/complaints/${ticketNo}/reject-replacement`, { method: 'POST', body: { reason } }),
  reassign: (ticketNo, vendor) => apiFetch(`/complaints/${ticketNo}/reassign`, { method: 'POST', body: { vendor } }),
  photoPath: (ticketNo, filename) => `/complaints/${ticketNo}/attachments/${filename}`,
};

export const DashboardApi = {
  summary: () => apiFetch('/dashboard/summary'),
  analytics: () => apiFetch('/dashboard/analytics'),
};

export const AuditApi = {
  list: () => apiFetch('/audit'),
};

export const SoftwareApi = {
  list: () => apiFetch('/software'),
  create: (payload) => apiFetch('/software', { method: 'POST', body: payload }),
  assign: (requestNo, approverId) => apiFetch(`/software/${requestNo}/assign`, { method: 'POST', body: { approverId } }),
  approve: (requestNo) => apiFetch(`/software/${requestNo}/approve`, { method: 'POST' }),
  decline: (requestNo, reason) => apiFetch(`/software/${requestNo}/decline`, { method: 'POST', body: { reason } }),
  provision: (requestNo) => apiFetch(`/software/${requestNo}/provision`, { method: 'POST' }),
  photoPath: (requestNo, filename) => `/software/${requestNo}/attachments/${filename}`,
};

export const InfraApi = {
  assets: () => apiFetch('/infra/assets'),
  myAssets: () => apiFetch('/infra/assets/mine'),
  createAsset: (payload) => apiFetch('/infra/assets', { method: 'POST', body: payload }),
  delistAsset: (id) => apiFetch(`/infra/assets/${id}/delist`, { method: 'POST' }),
  assignAsset: (id, employeeId) => apiFetch(`/infra/assets/${id}/assign`, { method: 'POST', body: { employeeId } }),
  initiateRecovery: (id) => apiFetch(`/infra/assets/${id}/initiate-recovery`, { method: 'POST' }),
  markRecovered: (id) => apiFetch(`/infra/assets/${id}/mark-recovered`, { method: 'POST' }),
  downloadAssetTemplate: () => apiDownload('/infra/assets/template', 'asset-import-template.xlsx'),
  importAssets: (file) => {
    const form = new FormData();
    form.set('file', file);
    return apiFetch('/infra/assets/import', { method: 'POST', body: form });
  },
  wifi: () => apiFetch('/infra/wifi'),
  createWifi: (payload) => apiFetch('/infra/wifi', { method: 'POST', body: payload }),
  deleteWifi: (id) => apiFetch(`/infra/wifi/${id}`, { method: 'DELETE' }),
  projects: () => apiFetch('/infra/projects'),
  createProject: (payload) => apiFetch('/infra/projects', { method: 'POST', body: payload }),
  servers: () => apiFetch('/infra/servers'),
  createServer: (payload) => apiFetch('/infra/servers', { method: 'POST', body: payload }),
  deleteServer: (id) => apiFetch(`/infra/servers/${id}`, { method: 'DELETE' }),
  vendors: () => apiFetch('/infra/vendors'),
  createVendor: (payload) => apiFetch('/infra/vendors', { method: 'POST', body: payload }),
  deleteVendor: (id) => apiFetch(`/infra/vendors/${id}`, { method: 'DELETE' }),
  employees: () => apiFetch('/infra/employees'),
  networkAdmins: () => apiFetch('/infra/network-admins'),
};

export const LaptopRequestsApi = {
  list: () => apiFetch('/laptop-requests'),
  create: (payload) => apiFetch('/laptop-requests', { method: 'POST', body: payload }),
  assign: (requestNo, vendorName, laptopDetails) =>
    apiFetch(`/laptop-requests/${requestNo}/assign`, { method: 'POST', body: { vendorName, laptopDetails } }),
  assignFromInventory: (requestNo, assetId) =>
    apiFetch(`/laptop-requests/${requestNo}/assign-from-inventory`, { method: 'POST', body: { assetId } }),
  close: (requestNo) => apiFetch(`/laptop-requests/${requestNo}/close`, { method: 'POST' }),
  fulfill: (requestNo, { trackingDetails, comments, photos, makeModel, ram, ssd, processor, generation, adaptor }) => {
    const form = new FormData();
    form.set('trackingDetails', trackingDetails);
    if (comments) form.set('comments', comments);
    if (makeModel) form.set('makeModel', makeModel);
    if (ram) form.set('ram', ram);
    if (ssd) form.set('ssd', ssd);
    if (processor) form.set('processor', processor);
    if (generation) form.set('generation', generation);
    if (adaptor) form.set('adaptor', adaptor);
    for (const file of photos) form.append('photos', file);
    return apiFetch(`/laptop-requests/${requestNo}/fulfill`, { method: 'POST', body: form });
  },
  photoPath: (requestNo, filename) => `/laptop-requests/${requestNo}/photos/${filename}`,
};
