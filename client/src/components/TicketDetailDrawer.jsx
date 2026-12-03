import { useEffect, useState } from 'react';
import { StatusBadge, SeverityBadge, SlaBadge } from './Badge.jsx';
import { ProgressTimeline } from './ProgressTimeline.jsx';
import { CommentThread } from './CommentThread.jsx';
import { Drawer } from './Drawer.jsx';
import { AuthedImage } from './AuthedImage.jsx';
import { ComplaintsApi } from '../api/resources.js';
import { buildProgressSteps } from '../lib/progress.js';
import { slaLabel, slaSummary } from '../lib/sla.js';

function formatDateTime(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

export function TicketDetailDrawer({ ticket, onClose, renderActions }) {
  const [log, setLog] = useState(null);

  useEffect(() => {
    let cancelled = false;
    ComplaintsApi.log(ticket.id).then(({ log }) => {
      if (!cancelled) setLog(log);
    });
    return () => {
      cancelled = true;
    };
  }, [ticket.id, ticket.status, ticket.updatedAt]);

  const steps = log ? buildProgressSteps(log, ticket.status) : [];

  return (
    <Drawer title={ticket.id} subtitle={`${ticket.category} — ${ticket.employee}`} onClose={onClose}>
      <div className="rct-badge-row">
        <StatusBadge status={ticket.status} />
        <SeverityBadge severity={ticket.severity} />
        <SlaBadge sla={ticket.sla} label={slaLabel(ticket.sla?.state)} />
      </div>

      {ticket.sla && (
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--rct-text-faint)' }}>
          SLA target {ticket.sla.targetHours}h &middot; due {formatDateTime(ticket.sla.dueAt)} &middot; {slaSummary(ticket.sla)}
        </p>
      )}

      <div className="rct-ticket-meta">
        <span>
          <span className="lbl">Asset</span>
          <b className="mono">{ticket.serial}</b>
        </span>
        <span>
          <span className="lbl">Logged</span>
          <b className="mono">{ticket.logged}</b>
        </span>
        {ticket.vendor && (
          <span>
            <span className="lbl">Vendor</span>
            <b>{ticket.vendor}</b>
          </span>
        )}
        {ticket.costAmount != null && (
          <span>
            <span className="lbl">Quoted Cost</span>
            <b className="mono">₹{Number(ticket.costAmount).toLocaleString('en-IN')}</b>
          </span>
        )}
        {ticket.status === 'Cost Approval Pending' && ticket.assignedApprover && (
          <span>
            <span className="lbl">Cost Approval</span>
            <b>Waiting for approval — {ticket.assignedApprover}</b>
          </span>
        )}
        {ticket.updatedAt && (
          <span>
            <span className="lbl">Last Updated</span>
            <b className="mono">{formatDateTime(ticket.updatedAt)}</b>
          </span>
        )}
      </div>

      <p style={{ margin: 0, fontSize: '13px', color: 'var(--rct-text-muted)' }}>{ticket.description}</p>

      {ticket.attachments?.length > 0 && (
        <div>
          <div className="rct-field-label-row" style={{ marginBottom: 8 }}>
            <label>Attachments</label>
          </div>
          <div className="rct-photo-grid">
            {ticket.attachments.map((p) => (
              <AuthedImage
                key={p.filename}
                path={ComplaintsApi.photoPath(ticket.id, p.filename)}
                alt={p.originalName}
                className="rct-photo-thumb"
              />
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="rct-field-label-row" style={{ marginBottom: 8 }}>
          <label>Progress</label>
        </div>
        <ProgressTimeline steps={steps} loading={!log} variant="vertical" />
      </div>

      {renderActions && renderActions(ticket)}

      <CommentThread key={ticket.updatedAt} ticketNo={ticket.id} />
    </Drawer>
  );
}
