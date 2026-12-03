import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ComplaintsApi, InfraApi } from '../api/resources.js';
import { TicketTable } from '../components/TicketTable.jsx';
import { TicketDetailDrawer } from '../components/TicketDetailDrawer.jsx';
import { KpiStrip } from '../components/KpiStrip.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Banner } from '../components/Banner.jsx';
import { VendorLaptopRequests } from '../components/VendorLaptopRequests.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { RefreshButton } from '../components/RefreshButton.jsx';
import { LaptopIcon, SearchIcon } from '../components/icons.jsx';
import { useBanner } from '../hooks/useBanner.js';
import { downloadCsv } from '../lib/csv.js';

export const CATEGORIES = ['Battery / Power', 'Hardware Failure', 'Peripheral / Input', 'Display', 'Networking', 'Software / OS'];
export const SEVERITIES = [
  { value: 'Low', dot: 'var(--rct-sev-low-fg)' },
  { value: 'Medium', dot: 'var(--rct-sev-med-fg)' },
  { value: 'High', dot: 'var(--rct-sev-high-fg)' },
];
export const DESC_MAX = 500;

export function SeverityPicker({ value, onChange }) {
  return (
    <div className="rct-sev-group">
      {SEVERITIES.map((s) => (
        <button
          key={s.value}
          type="button"
          className={`rct-sev-opt${value === s.value ? ' active' : ''}`}
          onClick={() => onChange(s.value)}
        >
          <span className="dot" style={{ background: s.dot }} />
          {s.value}
        </button>
      ))}
    </div>
  );
}

function ReasonForm({ label, confirmLabel, busy, onCancel, onSubmit }) {
  const [value, setValue] = useState('');
  return (
    <div className="rct-inline-form">
      <label>{label}</label>
      <textarea rows={2} value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="rct-actions-row">
        <button className="rct-btn rct-btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy || !value.trim()} onClick={() => onSubmit(value.trim())}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

function CostForm({ busy, onCancel, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  return (
    <div className="rct-inline-form">
      <label>Estimated repair cost (₹)</label>
      <input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 4500" />
      <label>Note (optional)</label>
      <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's driving the cost?" />
      <div className="rct-actions-row">
        <button className="rct-btn rct-btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy || !amount} onClick={() => onSubmit(Number(amount), note.trim())}>
          Send for Approval
        </button>
      </div>
    </div>
  );
}

function VendorPickForm({ busy, confirmLabel, vendors, onSubmit }) {
  const [vendor, setVendor] = useState(vendors[0]?.name || '');
  if (vendors.length === 0) {
    return <p className="rct-hint">No vendors in the Vendor Master yet — add one under Infrastructure &rarr; Vendor Master.</p>;
  }
  return (
    <div className="rct-vendor-inline">
      <select className="rct-field-select" value={vendor} onChange={(e) => setVendor(e.target.value)}>
        {vendors.map((v) => (
          <option key={v.id} value={v.name}>
            {v.name}
          </option>
        ))}
      </select>
      <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => onSubmit(vendor)}>
        {confirmLabel}
      </button>
    </div>
  );
}

function useTicketAction(ticket, onChanged, flash) {
  const [busy, setBusy] = useState(false);
  const [openForm, setOpenForm] = useState(null);

  async function run(promise, successMsg) {
    setBusy(true);
    try {
      const { complaint } = await promise;
      onChanged(complaint);
      flash(successMsg);
      setOpenForm(null);
    } catch (err) {
      flash(err.message, { error: true });
    } finally {
      setBusy(false);
    }
  }

  return { busy, openForm, setOpenForm, run };
}

function AdminActions({ ticket, onChanged, flash, vendors, networkAdmins, currentUserId }) {
  const { busy, openForm, setOpenForm, run } = useTicketAction(ticket, onChanged, flash);
  const [approverId, setApproverId] = useState(networkAdmins?.[0]?.id || '');

  async function assignApprover() {
    try {
      const { complaint } = await ComplaintsApi.assignCostApprover(ticket.id, approverId);
      onChanged(complaint);
      flash(`${ticket.id} — cost assigned to ${complaint.assignedApprover}.`);
    } catch (err) {
      flash(err.message, { error: true });
    }
  }

  if (ticket.status === 'Logged' || ticket.status === 'L1 Review') {
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <button
            className="rct-btn"
            style={{ borderColor: 'var(--rct-st-resolved-fg)', color: 'var(--rct-st-resolved-fg)' }}
            disabled={busy}
            onClick={() => run(ComplaintsApi.resolveAtL1(ticket.id), `${ticket.id} resolved at triage.`)}
          >
            Resolved at Triage
          </button>
          <button className="rct-btn" disabled={busy} onClick={() => setOpenForm(openForm === 'escalate' ? null : 'escalate')}>
            Escalate to Vendor
          </button>
          <button className="rct-btn rct-btn-danger-o" disabled={busy} onClick={() => setOpenForm(openForm === 'reject' ? null : 'reject')}>
            Reject Ticket
          </button>
        </div>
        {openForm === 'escalate' && (
          <VendorPickForm busy={busy} confirmLabel="Confirm Escalation" vendors={vendors} onSubmit={(v) => run(ComplaintsApi.escalate(ticket.id, v), `${ticket.id} escalated to ${v}.`)} />
        )}
        {openForm === 'reject' && (
          <ReasonForm
            label="Why is this ticket being rejected? (e.g. duplicate, invalid)"
            confirmLabel="Reject Ticket"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.reject(ticket.id, reason), `${ticket.id} rejected.`)}
          />
        )}
      </div>
    );
  }

  if (ticket.status === 'Cost Approval Pending') {
    const isAssignedToMe = ticket.assignedApproverId === currentUserId;
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <span className="rct-badge rct-badge-pending">
            Vendor quoted ₹{Number(ticket.costAmount || 0).toLocaleString('en-IN')}
          </span>
        </div>

        {!ticket.assignedApproverId && (
          <>
            <p className="rct-hint" style={{ margin: '8px 0' }}>Assign this cost to a Network Admin before it can be approved or declined.</p>
            <div className="rct-vendor-inline">
              <select className="rct-field-select" value={approverId} onChange={(e) => setApproverId(e.target.value)}>
                {(networkAdmins || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy || !approverId} onClick={assignApprover}>
                Assign
              </button>
            </div>
          </>
        )}

        {ticket.assignedApproverId && isAssignedToMe && (
          <>
            <div className="rct-actions-row" style={{ marginTop: 8 }}>
              <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(ComplaintsApi.approveCost(ticket.id), `${ticket.id} — cost approved.`)}>
                Approve Cost
              </button>
              <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'decline' ? null : 'decline')}>
                Decline
              </button>
            </div>
            {openForm === 'decline' && (
              <ReasonForm
                label="Why decline this cost?"
                confirmLabel="Decline Cost"
                busy={busy}
                onCancel={() => setOpenForm(null)}
                onSubmit={(reason) => run(ComplaintsApi.declineCost(ticket.id, reason), `${ticket.id} — cost declined.`)}
              />
            )}
          </>
        )}
      </div>
    );
  }

  if (ticket.status === 'Replacement Recommended') {
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(ComplaintsApi.approveReplacement(ticket.id), `${ticket.id} — replacement approved.`)}>
            Approve Replacement
          </button>
          <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'decline' ? null : 'decline')}>
            Request Repair Anyway
          </button>
        </div>
        {openForm === 'decline' && (
          <ReasonForm
            label="Why request repair instead of replacement?"
            confirmLabel="Request Repair"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.rejectReplacement(ticket.id, reason), `${ticket.id} — repair requested.`)}
          />
        )}
      </div>
    );
  }

  if (ticket.status === 'Reassignment Requested') {
    return (
      <div className="rct-inline-form">
        <p className="rct-hint" style={{ margin: '0 0 8px' }}>
          {ticket.vendor} says it can't service this asset. Reassign to a different vendor.
        </p>
        <VendorPickForm busy={busy} confirmLabel="Reassign" vendors={vendors} onSubmit={(v) => run(ComplaintsApi.reassign(ticket.id, v), `${ticket.id} reassigned to ${v}.`)} />
      </div>
    );
  }

  if (['L2 Vendor Assigned', 'In Repair', 'Awaiting Parts'].includes(ticket.status)) {
    return (
      <div className="rct-actions-row">
        <span className="rct-badge rct-badge-neutral">Awaiting update from {ticket.vendor}</span>
      </div>
    );
  }

  return null;
}

function VendorActions({ ticket, onChanged, flash }) {
  const { busy, openForm, setOpenForm, run } = useTicketAction(ticket, onChanged, flash);

  if (ticket.status === 'Cost Approval Pending') {
    return <span className="rct-badge rct-badge-pending">Awaiting Network Admin approval of your quote</span>;
  }
  if (ticket.status === 'Replacement Recommended') {
    return <span className="rct-badge rct-badge-sev-high">Awaiting Network Admin decision on replacement</span>;
  }
  if (ticket.status === 'Reassignment Requested') {
    return <span className="rct-badge rct-badge-pending">Awaiting Network Admin to reassign this ticket</span>;
  }

  if (ticket.status === 'L2 Vendor Assigned') {
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(ComplaintsApi.advance(ticket.id, 'In Repair'), `${ticket.id} marked In Repair.`)}>
            Start Repair
          </button>
          <button className="rct-btn rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'cost' ? null : 'cost')}>
            Quote Repair Cost
          </button>
          <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'replace' ? null : 'replace')}>
            Cannot Repair
          </button>
          <button className="rct-btn rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'reassign' ? null : 'reassign')}>
            Wrong Vendor
          </button>
        </div>
        {openForm === 'cost' && (
          <CostForm busy={busy} onCancel={() => setOpenForm(null)} onSubmit={(amount, note) => run(ComplaintsApi.quoteCost(ticket.id, amount, note), `${ticket.id} — cost sent for approval.`)} />
        )}
        {openForm === 'replace' && (
          <ReasonForm
            label="Why can't this be repaired?"
            confirmLabel="Recommend Replacement"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.recommendReplacement(ticket.id, reason), `${ticket.id} — replacement recommended.`)}
          />
        )}
        {openForm === 'reassign' && (
          <ReasonForm
            label="Why can't your team service this asset?"
            confirmLabel="Request Reassignment"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.requestReassignment(ticket.id, reason), `${ticket.id} — reassignment requested.`)}
          />
        )}
      </div>
    );
  }

  if (ticket.status === 'In Repair') {
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(ComplaintsApi.advance(ticket.id, 'Resolved'), `${ticket.id} marked Resolved.`)}>
            Mark Resolved
          </button>
          <button className="rct-btn rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'parts' ? null : 'parts')}>
            Awaiting Parts
          </button>
          <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'replace' ? null : 'replace')}>
            Cannot Repair
          </button>
        </div>
        {openForm === 'parts' && (
          <ReasonForm
            label="Which part, and expected ETA?"
            confirmLabel="Pause for Parts"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(note) => run(ComplaintsApi.awaitParts(ticket.id, note), `${ticket.id} paused — awaiting parts.`)}
          />
        )}
        {openForm === 'replace' && (
          <ReasonForm
            label="Why can't this be repaired?"
            confirmLabel="Recommend Replacement"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.recommendReplacement(ticket.id, reason), `${ticket.id} — replacement recommended.`)}
          />
        )}
      </div>
    );
  }

  if (ticket.status === 'Awaiting Parts') {
    return (
      <div className="rct-inline-form">
        <div className="rct-actions-row">
          <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(ComplaintsApi.resumeRepair(ticket.id), `${ticket.id} repair resumed.`)}>
            Resume Repair
          </button>
          <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm(openForm === 'replace' ? null : 'replace')}>
            Cannot Repair
          </button>
        </div>
        {openForm === 'replace' && (
          <ReasonForm
            label="Why can't this be repaired?"
            confirmLabel="Recommend Replacement"
            busy={busy}
            onCancel={() => setOpenForm(null)}
            onSubmit={(reason) => run(ComplaintsApi.recommendReplacement(ticket.id, reason), `${ticket.id} — replacement recommended.`)}
          />
        )}
      </div>
    );
  }

  return null;
}

const SEVERITY_ORDER = { High: 0, Medium: 1, Low: 2 };

function FilterBar({ statusOptions, status, onStatus, severity, onSeverity, sort, onSort, query, onQuery }) {
  return (
    <div className="rct-filter-bar">
      <select value={status} onChange={(e) => onStatus(e.target.value)}>
        <option value="all">All Status</option>
        {statusOptions.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <select value={severity} onChange={(e) => onSeverity(e.target.value)}>
        <option value="all">All Priority</option>
        <option value="High">High</option>
        <option value="Medium">Medium</option>
        <option value="Low">Low</option>
      </select>
      <select value={sort} onChange={(e) => onSort(e.target.value)}>
        <option value="newest">Newest First</option>
        <option value="oldest">Oldest First</option>
        <option value="priority">Priority</option>
      </select>
      <div className="rct-filter-search">
        <SearchIcon />
        <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search ticket ID, asset or issue…" />
      </div>
    </div>
  );
}

function useFilteredComplaints(complaints) {
  const [status, setStatus] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [sort, setSort] = useState('newest');
  const [query, setQuery] = useState('');

  const statusOptions = useMemo(() => [...new Set(complaints.map((c) => c.status))], [complaints]);

  const filtered = useMemo(() => {
    let rows = complaints;
    if (status !== 'all') rows = rows.filter((c) => c.status === status);
    if (severity !== 'all') rows = rows.filter((c) => c.severity === severity);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((c) => [c.id, c.serial, c.description, c.category].join(' ').toLowerCase().includes(q));
    }
    rows = [...rows];
    if (sort === 'priority') rows.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
    else if (sort === 'oldest') rows.reverse();
    return rows;
  }, [complaints, status, severity, sort, query]);

  const filterBar = (
    <FilterBar
      statusOptions={statusOptions}
      status={status}
      onStatus={setStatus}
      severity={severity}
      onSeverity={setSeverity}
      sort={sort}
      onSort={setSort}
      query={query}
      onQuery={setQuery}
    />
  );

  return { filtered, filterBar, status, setStatus };
}

function isToday(ts) {
  if (!ts) return false;
  const d = new Date(ts);
  const now = new Date();
  return d.toDateString() === now.toDateString();
}

const AWAITING_VENDOR_STATUSES = new Set(['L2 Vendor Assigned', 'Cost Approval Pending', 'Replacement Recommended', 'Reassignment Requested']);

function exportTicketsCsv(rows) {
  downloadCsv(
    `tickets-export-${new Date().toISOString().slice(0, 10)}.csv`,
    ['id', 'employee', 'category', 'serial', 'severity', 'status', 'vendor', 'logged'].map((key) => ({ key, label: key })),
    rows
  );
}

const QUICK_FILTERS = {
  open: (t) => !['Resolved', 'Rejected'].includes(t.status),
  high: (t) => t.severity === 'High' && !['Resolved', 'Rejected'].includes(t.status),
  awaitingVendor: (t) => AWAITING_VENDOR_STATUSES.has(t.status),
  inRepair: (t) => t.status === 'In Repair',
  resolvedToday: (t) => t.status === 'Resolved' && isToday(t.updatedAt),
  slaBreached: (t) => t.sla?.state === 'breached',
};

function SkeletonTable() {
  return (
    <div className="rct-card" style={{ padding: 14 }}>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="rct-skeleton-row" />
      ))}
    </div>
  );
}

export const ComplaintsPage = forwardRef(function ComplaintsPage({ embedded = false }, ref) {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [quickFilter, setQuickFilter] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [openTicket, setOpenTicket] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [vendors, setVendors] = useState([]);
  const [networkAdmins, setNetworkAdmins] = useState([]);
  const [vendorTab, setVendorTab] = useState('repairs');
  const { banner, flash } = useBanner();
  const isAdmin = user.role === 'RCT_NETWORK_ADMIN';

  async function refresh() {
    const { complaints } = await ComplaintsApi.list();
    setComplaints(complaints);
  }

  useImperativeHandle(ref, () => ({ refresh }));

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, []);

  // Vendor Master and the Network Admin roster are Network Admin only —
  // only fetch them for the role that actually escalates tickets / assigns
  // cost approvals.
  useEffect(() => {
    if (isAdmin) {
      InfraApi.vendors().then(({ vendors }) => setVendors(vendors));
      InfraApi.networkAdmins().then(({ networkAdmins }) => setNetworkAdmins(networkAdmins));
    }
  }, [isAdmin]);

  // Deep link from global search (?open=SD-2294) — handles both landing on
  // this page with the param already set and navigating here while it's
  // already mounted (route doesn't remount, only searchParams changes).
  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId || complaints.length === 0) return;
    const match = complaints.find((t) => t.id === openId);
    if (match) setOpenTicket(match);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('open');
        return next;
      },
      { replace: true }
    );
  }, [searchParams, complaints, setSearchParams]);

  const quickFiltered = useMemo(() => {
    const pred = quickFilter && QUICK_FILTERS[quickFilter];
    return pred ? complaints.filter(pred) : complaints;
  }, [complaints, quickFilter]);

  const { filtered, filterBar } = useFilteredComplaints(quickFiltered);

  function replace(updated) {
    setComplaints((prev) => {
      const exists = prev.some((t) => t.id === updated.id);
      return exists ? prev.map((t) => (t.id === updated.id ? updated : t)) : [updated, ...prev];
    });
    setOpenTicket((cur) => (cur && cur.id === updated.id ? updated : cur));
  }

  function toggleSelect(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleSelectAll(checked) {
    setSelected(checked ? new Set(filtered.map((t) => t.id)) : new Set());
  }

  const isVendor = user.role === 'RCT_VENDOR';
  const renderActions = isAdmin
    ? (t) => <AdminActions ticket={t} onChanged={replace} flash={flash} vendors={vendors} networkAdmins={networkAdmins} currentUserId={user.id} />
    : isVendor
      ? (t) => <VendorActions ticket={t} onChanged={replace} flash={flash} />
      : undefined;

  const kpiCard = (key, label, value, tone) => ({
    label,
    value,
    tone,
    active: quickFilter === key,
    onClick: () => setQuickFilter((cur) => (cur === key ? null : key)),
  });

  const header = !embedded && <PageHeader icon={<LaptopIcon />} title="Device Complaints" subtitle="Device issue triage & vendor escalation" />;

  if (loading) {
    return (
      <>
        {header}
        <SkeletonTable />
      </>
    );
  }

  const kpiItems = [
    kpiCard('open', 'Open Tickets', complaints.filter(QUICK_FILTERS.open).length, 'accent'),
    kpiCard('high', 'High Priority', complaints.filter(QUICK_FILTERS.high).length, 'red'),
    kpiCard('awaitingVendor', 'Awaiting Vendor', complaints.filter(QUICK_FILTERS.awaitingVendor).length, 'amber'),
    kpiCard('inRepair', 'In Repair', complaints.filter(QUICK_FILTERS.inRepair).length),
    kpiCard('resolvedToday', 'Resolved Today', complaints.filter(QUICK_FILTERS.resolvedToday).length, 'green'),
    kpiCard('slaBreached', 'SLA Breached', complaints.filter(QUICK_FILTERS.slaBreached).length, 'red'),
  ];

  const sectionLabel = isAdmin ? 'Triage Queue' : isVendor ? 'Assigned Repairs' : 'Your Tickets';
  const emptyMessage = isAdmin
    ? 'Queue is clear — no complaints match this filter.'
    : isVendor
      ? 'No repair jobs currently assigned to your queue.'
      : 'No complaints logged yet. Use New Complaint to report a device issue.';

  return (
    <>
      {header}
      <Banner message={banner?.message} error={banner?.error} />

      {isVendor && (
        <div className="rct-tabs" style={{ marginBottom: 18 }}>
          <button className={`rct-tab${vendorTab === 'repairs' ? ' active' : ''}`} onClick={() => setVendorTab('repairs')}>
            Assigned Repairs
          </button>
          <button className={`rct-tab${vendorTab === 'laptopRequests' ? ' active' : ''}`} onClick={() => setVendorTab('laptopRequests')}>
            Laptop Request
          </button>
        </div>
      )}

      {isVendor && vendorTab === 'laptopRequests' ? (
        <VendorLaptopRequests />
      ) : (
        <>
          <KpiStrip items={kpiItems} />

          <div className="rct-view-head">
            <div>
              <h2>{sectionLabel}</h2>
              <p className="rct-sub">{filtered.length} shown</p>
            </div>
            <div className="rct-actions-row" style={{ margin: 0 }}>
              <RefreshButton onRefresh={refresh} title="Refresh tickets" />
              {complaints.length > 0 && filterBar}
            </div>
          </div>

          {selected.size > 0 && (
            <div className="rct-ticket-table-toolbar" style={{ marginBottom: 8, borderRadius: 8, border: '1px solid var(--rct-border)' }}>
              <span>
                <strong>{selected.size}</strong> selected
              </span>
              <div className="rct-actions-row" style={{ margin: 0 }}>
                <button className="rct-btn-ghost" onClick={() => exportTicketsCsv(filtered.filter((t) => selected.has(t.id)))}>
                  Export Selected (CSV)
                </button>
                <button className="rct-btn-ghost" onClick={() => setSelected(new Set())}>
                  Clear
                </button>
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState message={emptyMessage} />
          ) : (
            <TicketTable tickets={filtered} selected={selected} onToggleSelect={toggleSelect} onToggleSelectAll={toggleSelectAll} onOpen={setOpenTicket} />
          )}

          {openTicket && <TicketDetailDrawer ticket={openTicket} onClose={() => setOpenTicket(null)} renderActions={renderActions} />}
        </>
      )}
    </>
  );
});
