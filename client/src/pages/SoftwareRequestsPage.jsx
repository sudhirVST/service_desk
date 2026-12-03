import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { SoftwareApi, InfraApi } from '../api/resources.js';
import { StatusBadge } from '../components/Badge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Banner } from '../components/Banner.jsx';
import { Modal } from '../components/Modal.jsx';
import { SearchIcon } from '../components/icons.jsx';
import { AuthedImage } from '../components/AuthedImage.jsx';
import { RefreshButton } from '../components/RefreshButton.jsx';
import { useBanner } from '../hooks/useBanner.js';

export const JUSTIFICATION_MAX = 500;

const STATUS_OPTIONS = ['Requested', 'Approved', 'Declined', 'Provisioned'];

function money(n) {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

function RequestsTable({ rows, onView }) {
  if (rows.length === 0) return <EmptyState message="Nothing here." />;
  return (
    <div className="rct-ticket-table-wrap">
      <table className="rct-ticket-table">
        <thead>
          <tr>
            <th>Request #</th>
            <th>Software</th>
            <th>Employee</th>
            <th>Est. Cost</th>
            <th>Status</th>
            <th>Assigned To</th>
            <th>Submitted</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => onView(r)}>
              <td className="mono">{r.id}</td>
              <td>{r.softwareName}</td>
              <td>{r.employee}</td>
              <td className="mono">{r.estimatedCost != null ? money(r.estimatedCost) : '—'}</td>
              <td>
                <StatusBadge status={r.status} />
              </td>
              <td>{r.assignedApprover || '—'}</td>
              <td className="mono">{r.createdAt}</td>
              <td>
                <button
                  className="rct-btn-ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    onView(r);
                  }}
                >
                  View
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RequestDetailModal({ request, isAdmin, currentUserId, networkAdmins, onChanged, onClose, flash }) {
  const [openForm, setOpenForm] = useState(false);
  const [reason, setReason] = useState('');
  const [approverId, setApproverId] = useState(networkAdmins[0]?.id || '');
  const [busy, setBusy] = useState(false);

  const hasCost = request.estimatedCost != null && request.estimatedCost > 0;
  const isAssignedToMe = request.assignedApproverId === currentUserId;

  async function run(promise, msg) {
    setBusy(true);
    try {
      const { request: updated } = await promise;
      onChanged(updated);
      flash(msg);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  async function assign() {
    setBusy(true);
    try {
      const { request: updated } = await SoftwareApi.assign(request.id, approverId);
      onChanged(updated);
      flash(`${request.id} assigned to ${updated.assignedApprover}.`);
      setBusy(false);
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title={request.id} subtitle={request.softwareName} onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-rel-meta" style={{ marginTop: 0 }}>
          <span>
            Requested by <b>{request.employee}</b>
          </span>
          <span>
            Submitted <b className="mono">{request.createdAt}</b>
          </span>
          {request.estimatedCost != null && (
            <span>
              Est. cost <b className="mono">{money(request.estimatedCost)}</b>
            </span>
          )}
        </div>
        <div style={{ marginTop: 10 }}>
          <StatusBadge status={request.status} />
        </div>
        {request.status === 'Requested' && request.assignedApprover && (
          <p className="rct-hint" style={{ margin: '8px 0 0' }}>Waiting for approval — {request.assignedApprover}</p>
        )}
        <div className="rct-rel-notes" style={{ marginTop: 12 }}>{request.justification}</div>
        {request.declineReason && (
          <div className="rct-rel-notes" style={{ borderColor: 'var(--rct-sev-high-fg)', color: 'var(--rct-sev-high-fg)' }}>
            Declined: {request.declineReason}
          </div>
        )}
        {request.attachments?.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="rct-field-label-row" style={{ marginBottom: 8 }}>
              <label>Attachments</label>
            </div>
            <div className="rct-photo-grid">
              {request.attachments.map((p) => (
                <AuthedImage key={p.filename} path={SoftwareApi.photoPath(request.id, p.filename)} alt={p.originalName} className="rct-photo-thumb" />
              ))}
            </div>
          </div>
        )}

        {isAdmin && request.status === 'Requested' && !hasCost && (
          <div className="rct-inline-form" style={{ marginTop: 14 }}>
            <p className="rct-hint" style={{ margin: '0 0 8px' }}>No cost involved — approve to install and close this request.</p>
            <div className="rct-actions-row">
              <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(SoftwareApi.approve(request.id), `${request.id} approved and installed.`)}>
                Approve &amp; Install
              </button>
              <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm((v) => !v)}>
                Decline
              </button>
            </div>
            {openForm && (
              <>
                <label>Why decline this request?</label>
                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="rct-actions-row">
                  <button className="rct-btn rct-btn-sm" onClick={() => setOpenForm(false)}>
                    Cancel
                  </button>
                  <button
                    className="rct-btn rct-btn-primary rct-btn-sm"
                    disabled={busy || !reason.trim()}
                    onClick={() => run(SoftwareApi.decline(request.id, reason.trim()), `${request.id} declined.`)}
                  >
                    Decline Request
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {isAdmin && request.status === 'Requested' && hasCost && !request.assignedApproverId && (
          <div className="rct-inline-form" style={{ marginTop: 14 }}>
            <p className="rct-hint" style={{ margin: '0 0 8px' }}>This involves a cost — assign it to a Network Admin before it can be approved or declined.</p>
            <div className="rct-vendor-inline">
              <select className="rct-field-select" value={approverId} onChange={(e) => setApproverId(e.target.value)}>
                {networkAdmins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy || !approverId} onClick={assign}>
                Assign
              </button>
            </div>
          </div>
        )}

        {isAdmin && request.status === 'Requested' && hasCost && isAssignedToMe && (
          <div className="rct-inline-form" style={{ marginTop: 14 }}>
            <p className="rct-hint" style={{ margin: '0 0 8px' }}>Assigned to you for approval.</p>
            <div className="rct-actions-row">
              <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(SoftwareApi.approve(request.id), `${request.id} approved.`)}>
                Approve
              </button>
              <button className="rct-btn rct-btn-danger-o rct-btn-sm" disabled={busy} onClick={() => setOpenForm((v) => !v)}>
                Decline
              </button>
            </div>
            {openForm && (
              <>
                <label>Why decline this request?</label>
                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="rct-actions-row">
                  <button className="rct-btn rct-btn-sm" onClick={() => setOpenForm(false)}>
                    Cancel
                  </button>
                  <button
                    className="rct-btn rct-btn-primary rct-btn-sm"
                    disabled={busy || !reason.trim()}
                    onClick={() => run(SoftwareApi.decline(request.id, reason.trim()), `${request.id} declined.`)}
                  >
                    Decline Request
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {isAdmin && request.status === 'Approved' && (
          <div className="rct-queue-note" style={{ marginTop: 14 }}>
            <span>Approved — ready to provision</span>
            <button className="rct-btn rct-btn-primary rct-btn-sm" disabled={busy} onClick={() => run(SoftwareApi.provision(request.id), `${request.id} provisioned.`)}>
              Mark Provisioned
            </button>
          </div>
        )}
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export const SoftwareRequestsPage = forwardRef(function SoftwareRequestsPage(_props, ref) {
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [networkAdmins, setNetworkAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewRequest, setViewRequest] = useState(null);
  const { banner, flash } = useBanner();
  const isAdmin = user.role === 'RCT_NETWORK_ADMIN';

  async function refresh() {
    const { requests } = await SoftwareApi.list();
    setRequests(requests);
  }

  useImperativeHandle(ref, () => ({ refresh }));

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (isAdmin) InfraApi.networkAdmins().then(({ networkAdmins }) => setNetworkAdmins(networkAdmins));
  }, [isAdmin]);

  function replace(updated) {
    setRequests((prev) => {
      const exists = prev.some((r) => r.id === updated.id);
      return exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...prev];
    });
    setViewRequest((cur) => (cur && cur.id === updated.id ? updated : cur));
  }

  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    let rows = requests;
    if (statusFilter !== 'all') rows = rows.filter((r) => r.status === statusFilter);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((r) => [r.id, r.softwareName, r.employee].join(' ').toLowerCase().includes(q));
    }
    return rows;
  }, [requests, statusFilter, query]);

  if (loading) return null;

  return (
    <>
      <Banner message={banner?.message} error={banner?.error} />

      <div className="rct-view-head">
        <div>
          <h2>{isAdmin ? 'Software Requests' : 'Your Requests'}</h2>
          <p className="rct-sub">{filtered.length} shown</p>
        </div>
        <div className="rct-actions-row" style={{ margin: 0 }}>
          <RefreshButton onRefresh={refresh} title="Refresh requests" />
          {requests.length > 0 && (
            <div className="rct-filter-bar">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All Status</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <div className="rct-filter-search">
                <SearchIcon />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search request #, software or employee…" />
              </div>
            </div>
          )}
        </div>
      </div>

      <RequestsTable rows={filtered} onView={setViewRequest} />

      {viewRequest && (
        <RequestDetailModal
          request={viewRequest}
          isAdmin={isAdmin}
          currentUserId={user.id}
          networkAdmins={networkAdmins}
          onChanged={replace}
          onClose={() => setViewRequest(null)}
          flash={flash}
        />
      )}
    </>
  );
});
