import { Router } from 'express';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { COMPLAINT_STATUS, COMPLAINT_TERMINAL, ROLES } from '../lib/constants.js';
import { computeSla } from '../lib/serialize.js';

const VENDOR_IN_PROGRESS = new Set([
  COMPLAINT_STATUS.VENDOR_ASSIGNED,
  COMPLAINT_STATUS.COST_APPROVAL,
  COMPLAINT_STATUS.IN_REPAIR,
  COMPLAINT_STATUS.AWAITING_PARTS,
  COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED,
  COMPLAINT_STATUS.REASSIGNMENT_REQUESTED,
]);

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get('/summary', (req, res) => {
  const { role, id, vendor_name: vendorName } = req.user;

  const slaCols = 'status_id, severity_id, logged_date, last_updated_date, paused_ms, pause_started_date';
  let complaints;
  if (role === ROLES.EMPLOYEE) {
    complaints = db.prepare(`SELECT ${slaCols} FROM syn_service_desk_ticket WHERE party_id = ?`).all(id);
  } else if (role === ROLES.VENDOR) {
    complaints = vendorName
      ? db.prepare(`SELECT ${slaCols} FROM syn_service_desk_ticket WHERE vendor_name = ?`).all(vendorName)
      : [];
  } else {
    complaints = db.prepare(`SELECT ${slaCols} FROM syn_service_desk_ticket`).all();
  }

  const openComplaints = complaints.filter((c) => !COMPLAINT_TERMINAL.has(c.status_id)).length;
  const escalated = complaints.filter((c) => VENDOR_IN_PROGRESS.has(c.status_id)).length;
  const resolved = complaints.filter((c) => c.status_id === COMPLAINT_STATUS.RESOLVED).length;
  const loggedOrReview = complaints.filter(
    (c) => c.status_id === COMPLAINT_STATUS.LOGGED || c.status_id === COMPLAINT_STATUS.L1_REVIEW
  ).length;
  const slaBreached = complaints.filter((c) => computeSla(c)?.state === 'breached').length;
  const bySeverity = {
    Low: complaints.filter((c) => c.severity_id === 'Low').length,
    Medium: complaints.filter((c) => c.severity_id === 'Medium').length,
    High: complaints.filter((c) => c.severity_id === 'High').length,
  };

  const activity = db.prepare('SELECT ts, text FROM rct_activity ORDER BY id DESC LIMIT 8').all();

  res.json({
    complaints: { open: openComplaints, escalated, resolved, loggedOrReview, slaBreached, bySeverity, total: complaints.length },
    activity,
  });
});

function monthKey(dateLike) {
  const d = new Date(String(dateLike).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
function lastNMonthKeys(n) {
  const keys = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

// Real analytics computed from actual ticket records — the only invented
// numbers on this dashboard are the Infra budget-trend years, which are
// explicitly labelled as sample data on the frontend since there's no real
// historical billing to draw on yet.
dashboardRouter.get('/analytics', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const rows = db.prepare('SELECT ticket_no, asset_serial, party_name, status_id, logged_date, last_updated_date FROM syn_service_desk_ticket').all();

  const months = lastNMonthKeys(6);
  const byMonth = new Map(months.map((m) => [m, { logged: 0, closures: [] }]));

  for (const r of rows) {
    const loggedKey = monthKey(r.logged_date);
    if (loggedKey && byMonth.has(loggedKey)) byMonth.get(loggedKey).logged++;

    if (r.status_id === COMPLAINT_STATUS.RESOLVED) {
      const resolvedKey = monthKey(r.last_updated_date);
      const loggedAt = new Date(String(r.logged_date).replace(' ', 'T'));
      const resolvedAt = new Date(r.last_updated_date);
      if (resolvedKey && byMonth.has(resolvedKey) && !Number.isNaN(loggedAt.getTime())) {
        const hours = (resolvedAt.getTime() - loggedAt.getTime()) / (1000 * 60 * 60);
        if (hours >= 0) byMonth.get(resolvedKey).closures.push(hours);
      }
    }
  }

  const monthlyTickets = months.map((m) => ({ month: monthLabel(m), count: byMonth.get(m).logged }));
  const avgClosureTime = months.map((m) => {
    const closures = byMonth.get(m).closures;
    const avgHours = closures.length ? closures.reduce((s, h) => s + h, 0) / closures.length : null;
    return { month: monthLabel(m), avgHours: avgHours != null ? Math.round(avgHours * 10) / 10 : null };
  });

  // Recurring complaints: the same asset logged more than once in the same
  // calendar month — a signal the unit should be replaced, not repaired again.
  const bySerialMonth = new Map();
  for (const r of rows) {
    const key = `${r.asset_serial}__${monthKey(r.logged_date)}`;
    if (!bySerialMonth.has(key)) bySerialMonth.set(key, { serial: r.asset_serial, monthKey: monthKey(r.logged_date), tickets: [] });
    bySerialMonth.get(key).tickets.push({ id: r.ticket_no, employee: r.party_name, status: r.status_id });
  }
  const recurringAssets = [...bySerialMonth.values()]
    .filter((g) => g.tickets.length >= 2 && g.monthKey)
    .map((g) => ({ serial: g.serial, month: monthLabel(g.monthKey), count: g.tickets.length, tickets: g.tickets }))
    .sort((a, b) => b.count - a.count);

  res.json({ monthlyTickets, avgClosureTime, recurringAssets });
});
