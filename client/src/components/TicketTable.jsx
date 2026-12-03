import { useMemo, useState } from 'react';
import { StatusBadge, SeverityBadge, SlaBadge } from './Badge.jsx';
import { ChevronDownIcon } from './icons.jsx';
import { slaLabel } from '../lib/sla.js';

const SEVERITY_ORDER = { High: 0, Medium: 1, Low: 2 };

function ageDays(logged) {
  const d = new Date(logged.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

const COLUMNS = [
  { key: 'severity', label: 'Priority', sort: (t) => SEVERITY_ORDER[t.severity] ?? 9 },
  { key: 'id', label: 'Ticket ID', sort: (t) => t.id },
  { key: 'employee', label: 'Employee', sort: (t) => t.employee },
  { key: 'category', label: 'Category', sort: (t) => t.category },
  { key: 'serial', label: 'Asset', sort: (t) => t.serial },
  { key: 'vendor', label: 'Vendor', sort: (t) => t.vendor || '' },
  { key: 'status', label: 'Status', sort: (t) => t.status },
  { key: 'assignedApprover', label: 'Assigned To', sort: (t) => t.assignedApprover || '' },
  { key: 'logged', label: 'Logged', sort: (t) => t.logged },
  { key: 'age', label: 'Age', sort: (t) => ageDays(t.logged) ?? -1 },
  { key: 'sla', label: 'SLA', sort: (t) => t.sla?.remainingMs ?? Infinity },
];

export function TicketTable({ tickets, selected, onToggleSelect, onToggleSelectAll, onOpen }) {
  const [sortKey, setSortKey] = useState('logged');
  const [sortDir, setSortDir] = useState('desc');

  const sorted = useMemo(() => {
    const col = COLUMNS.find((c) => c.key === sortKey);
    if (!col) return tickets;
    const rows = [...tickets].sort((a, b) => {
      const av = col.sort(a);
      const bv = col.sort(b);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return rows;
  }, [tickets, sortKey, sortDir]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  const allSelected = tickets.length > 0 && tickets.every((t) => selected.has(t.id));

  return (
    <div className="rct-ticket-table-wrap">
      <table className="rct-ticket-table">
        <thead>
          <tr>
            <th className="checkbox-col">
              <input type="checkbox" checked={allSelected} onChange={(e) => onToggleSelectAll(e.target.checked)} />
            </th>
            {COLUMNS.map((c) => (
              <th key={c.key} className="sortable" onClick={() => toggleSort(c.key)}>
                {c.label}
                {sortKey === c.key && <ChevronDownIcon className="arrow" style={{ transform: sortDir === 'asc' ? 'rotate(180deg)' : 'none' }} />}
              </th>
            ))}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((t) => {
            const age = ageDays(t.logged);
            return (
              <tr key={t.id} onClick={() => onOpen(t)}>
                <td onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selected.has(t.id)} onChange={() => onToggleSelect(t.id)} />
                </td>
                <td>
                  <SeverityBadge severity={t.severity} />
                </td>
                <td className="mono">{t.id}</td>
                <td>{t.employee}</td>
                <td>{t.category}</td>
                <td className="mono">{t.serial}</td>
                <td>{t.vendor || '—'}</td>
                <td>
                  <StatusBadge status={t.status} />
                </td>
                <td>{t.assignedApprover || '—'}</td>
                <td className="mono">{t.logged}</td>
                <td className={age != null && age >= 5 ? 'age-breach' : age != null && age >= 2 ? 'age-warn' : ''}>
                  {age != null ? `${age}d` : '—'}
                </td>
                <td>
                  <SlaBadge sla={t.sla} label={slaLabel(t.sla?.state)} />
                </td>
                <td>
                  <button
                    className="rct-btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(t);
                    }}
                  >
                    View
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
