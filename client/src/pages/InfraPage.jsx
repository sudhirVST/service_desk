import { useEffect, useMemo, useRef, useState } from 'react';
import { InfraApi, LaptopRequestsApi, ComplaintsApi } from '../api/resources.js';
import { Banner } from '../components/Banner.jsx';
import { Modal, FieldLabel } from '../components/Modal.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { AuthedImage } from '../components/AuthedImage.jsx';
import { EmployeeSearchSelect } from '../components/EmployeeSearchSelect.jsx';
import { AssetStatusBadge, StatusBadge } from '../components/Badge.jsx';
import { RefreshButton } from '../components/RefreshButton.jsx';
import { ServerIcon, SearchIcon } from '../components/icons.jsx';
import { useBanner } from '../hooks/useBanner.js';
import { downloadCsv } from '../lib/csv.js';

function money(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

const COMPANY_NAME = 'Vasista Enterprise Pvt Ltd';
const COMPANY_ADDRESS = 'Madhapur, Hyderabad, Telangana';

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function formatPeriodDate(d) {
  return `${ordinal(d.getDate())} ${d.toLocaleString('en-IN', { month: 'long' })} ${d.getFullYear()}`;
}

// billingMonth is a "YYYY-MM" string — returns the calendar month's
// first/last day plus a human-readable period label.
function billingPeriodFor(billingMonth) {
  const [y, m] = billingMonth.split('-').map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 0);
  // Built from the local y/m/day components directly, never round-tripped
  // through toISOString() — that conversion shifts to UTC and rolls the date
  // back a day in any positive-offset timezone (e.g. IST), which silently
  // dropped the last day of every month from the billing cutoff filter.
  const pad = (n) => String(n).padStart(2, '0');
  return {
    startIso: `${y}-${pad(m)}-01`,
    endIso: `${y}-${pad(m)}-${pad(end.getDate())}`,
    label: `${formatPeriodDate(start)} to ${formatPeriodDate(end)}`,
  };
}

// A dropdown of the last 2 years of calendar months, newest first — used
// instead of a native <input type="month"> so picking a billing period is a
// plain select like every other filter in this app, not a free-text/calendar
// widget whose rendering varies by browser.
function MonthPicker({ value, onChange }) {
  const options = useMemo(() => {
    const now = new Date();
    const opts = [];
    for (let i = 0; i < 24; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      opts.push({ value, label: d.toLocaleString('en-IN', { month: 'long', year: 'numeric' }) });
    }
    return opts;
  }, []);

  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// Always framed as "In Use" rather than a real asset age — most assets have
// no vendor-supplied purchase date, so a bare "age" would be misleading for
// almost every row. Uses Purchase Date when known, else Asset Added On.
function assetInUseYears(asset) {
  const ref = asset.purchaseDate || asset.createdDate;
  if (!ref) return null;
  const ms = Date.now() - new Date(ref).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  return ms / (365.25 * 24 * 60 * 60 * 1000);
}

// "2026-09-19, 12:20PM" — date plus a 12-hour local time, no leading space
// before AM/PM per the requested format.
function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = iso.slice(0, 10);
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${datePart}, ${hours}:${minutes}${ampm}`;
}

// Compact "RAM · SSD · Processor · Generation · Adaptor" line, skipping
// whichever fields are blank — shown under Make/Model, same sub-line pattern
// as Additional Serial Numbers under Serial.
function assetSpecsSummary(asset) {
  return [asset.ram, asset.ssd, asset.processor, asset.generation, asset.adaptor].filter(Boolean).join(' · ');
}

// Repair History bulb — a quick-glance health signal per asset, independent
// of the "View" list. Thresholds per Network team request: 0 tickets green,
// 3-4 amber, 5+ red (1-2 stays green — a couple of isolated repairs isn't a
// replacement signal yet).
const REPAIR_BULB_COLOR = { green: 'var(--rct-green)', amber: 'var(--rct-amber)', red: 'var(--rct-red)' };
function repairBulbTone(count) {
  if (count > 4) return 'red';
  if (count > 2) return 'amber';
  return 'green';
}
function RepairHistoryCell({ asset, count, onView }) {
  const tone = repairBulbTone(count);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span
        title={`Repair history: ${count} issue${count === 1 ? '' : 's'} logged. Green = 0–2, Amber = 3–4, Red = 5+.`}
        style={{
          width: 10,
          height: 10,
          borderRadius: '50%',
          background: REPAIR_BULB_COLOR[tone],
          flexShrink: 0,
          cursor: 'help',
        }}
      />
      <button className="rct-btn-ghost" onClick={() => onView(asset)}>
        View ({count})
      </button>
    </div>
  );
}

function RepairHistoryModal({ asset, tickets, onClose }) {
  return (
    <Modal title={`Repair History — ${asset.serial}`} subtitle={`${asset.make || ''} ${asset.model || ''}`.trim() || undefined} onClose={onClose}>
      <div className="rct-modal-body">
        {tickets.length === 0 ? (
          <EmptyState message="No device problems have been logged against this asset." />
        ) : (
          <div className="rct-stack">
            {tickets.map((t) => (
              <div key={t.id} className="rct-card" style={{ padding: '10px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <span className="mono" style={{ fontWeight: 700 }}>
                    {t.id}
                  </span>
                  <StatusBadge status={t.status} />
                </div>
                <div style={{ marginTop: 4, fontWeight: 600 }}>{t.category}</div>
                <div className="rct-hint" style={{ marginTop: 2 }}>
                  {t.employee} · {t.logged?.slice(0, 10)}
                </div>
              </div>
            ))}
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

function Tabs({ tab, setTab }) {
  const TABS = [
    ['assets', 'Company Assets'],
    ['assignAsset', 'Assign Asset'],
    // WiFi/Connectivity and Server cost-record tabs removed per request — kept
    // commented out rather than deleted in case they're needed again.
    // ['wifi', 'WiFi & Connectivity'],
    // ['servers', 'Servers'],
    ['vendors', 'Vendor Master'],
    ['laptopRequests', 'Laptop Requests'],
    ['vendorBill', 'Vendor Bill'],
    ['reports', 'Reports'],
  ];
  return (
    <div className="rct-tabs rct-tabs-strong">
      {TABS.map(([key, label]) => (
        <button key={key} className={`rct-tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function DataTable({ columns, rows, onDelete, rowAction, rowActions }) {
  if (rows.length === 0) return <EmptyState message="Nothing recorded yet." />;
  const actions = rowActions || (rowAction ? [rowAction] : []);
  return (
    <div className="rct-card rct-table-wrap">
      <table className="rct-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key}>{c.label}</th>
            ))}
            {(onDelete || actions.length > 0) && <th></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((c) => (
                <td key={c.key}>{c.render ? c.render(row) : row[c.key]}</td>
              ))}
              {onDelete && (
                <td>
                  <button className="rct-table-delete" onClick={() => onDelete(row.id)} title="Delete" aria-label="Delete">
                    ×
                  </button>
                </td>
              )}
              {actions.length > 0 && (
                <td style={{ whiteSpace: 'nowrap' }}>
                  {actions.map(
                    (a, i) =>
                      !a.hide?.(row) && (
                        <button
                          key={i}
                          className={
                            a.variant === 'danger-button'
                              ? 'rct-btn rct-btn-danger-o rct-btn-sm'
                              : a.variant === 'button'
                                ? 'rct-btn rct-btn-sm'
                                : 'rct-btn-ghost'
                          }
                          style={{ marginRight: i < actions.length - 1 ? 6 : 0 }}
                          disabled={a.disabled?.(row)}
                          onClick={() => a.onClick(row)}
                        >
                          {typeof a.label === 'function' ? a.label(row) : a.label}
                        </button>
                      )
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ASSET_CATEGORIES = ['Laptop', 'Mobile', 'Monitor', 'Peripheral', 'Other'];

// Adds an asset to the company pool, unassigned — assigning it to an
// employee is a separate step. The asset id (e.g. VA-LAP-10001) is generated
// server-side from the device type, not typed in here.
function AddAssetModal({ onClose, onCreated, flash, vendors }) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    category: 'Laptop',
    make: '',
    model: '',
    status: 'Active',
    vendorName: '',
    monthlyRent: '',
    purchaseDate: '',
    additionalSerials: '',
    createdDate: todayStr,
    ram: '',
    ssd: '',
    processor: '',
    generation: '',
    adaptor: '',
  });
  const isOwned = form.vendorName === '';
  // Network team request: Laptop/Mobile get a single "Make & Model" entry
  // (e.g. "DELL INSPIRON 2234") instead of two separate fields, plus a set
  // of spec fields other asset categories don't need.
  const isSpecCategory = form.category === 'Laptop' || form.category === 'Mobile';
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit() {
    setBusy(true);
    try {
      const { asset } = await InfraApi.createAsset({
        ...form,
        monthlyRent: form.monthlyRent || undefined,
        purchaseDate: isOwned ? form.purchaseDate || undefined : undefined,
        createdDate: form.createdDate || undefined,
      });
      onCreated(asset);
      flash(`${asset.serial} added.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Add Asset" subtitle="Added to the company pool — asset id is generated automatically" onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-form-grid">
          <div className="rct-field">
            <FieldLabel required>Device Type</FieldLabel>
            <select value={form.category} onChange={set('category')} autoFocus>
              {ASSET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {isSpecCategory ? (
            <div className="rct-field">
              <FieldLabel>Make &amp; Model</FieldLabel>
              <input value={form.make} onChange={set('make')} placeholder="e.g. DELL INSPIRON 2234" />
            </div>
          ) : (
            <>
              <div className="rct-field">
                <FieldLabel>Make</FieldLabel>
                <input value={form.make} onChange={set('make')} placeholder="e.g. Dell" />
              </div>
              <div className="rct-field">
                <FieldLabel>Model</FieldLabel>
                <input value={form.model} onChange={set('model')} placeholder="e.g. Latitude 5420" />
              </div>
            </>
          )}
          {isSpecCategory && (
            <>
              <div className="rct-field">
                <FieldLabel>RAM</FieldLabel>
                <input value={form.ram} onChange={set('ram')} placeholder="e.g. 16GB" />
              </div>
              <div className="rct-field">
                <FieldLabel>SSD</FieldLabel>
                <input value={form.ssd} onChange={set('ssd')} placeholder="e.g. 512GB" />
              </div>
              <div className="rct-field">
                <FieldLabel>Processor</FieldLabel>
                <input value={form.processor} onChange={set('processor')} placeholder="e.g. Intel i5" />
              </div>
              <div className="rct-field">
                <FieldLabel>Generation</FieldLabel>
                <input value={form.generation} onChange={set('generation')} placeholder="e.g. 12th Gen" />
              </div>
              <div className="rct-field">
                <FieldLabel>Adaptor</FieldLabel>
                <input value={form.adaptor} onChange={set('adaptor')} placeholder="e.g. 65W Type-C" />
              </div>
            </>
          )}
          <div className="rct-field">
            <FieldLabel>Additional Serial Numbers</FieldLabel>
            <input
              value={form.additionalSerials}
              onChange={set('additionalSerials')}
              maxLength={100}
              placeholder="e.g. IMEI, charger serial, secondary unit id"
            />
          </div>
          <div className="rct-field">
            <FieldLabel required>Asset Added On</FieldLabel>
            <input type="date" value={form.createdDate} onChange={set('createdDate')} max={todayStr} />
          </div>
          <div className="rct-field">
            <FieldLabel>Service Vendor</FieldLabel>
            <select value={form.vendorName} onChange={set('vendorName')}>
              <option value="">Owned / no vendor</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div className="rct-field">
            <FieldLabel>Monthly Rent (₹)</FieldLabel>
            <input type="number" min="0" value={form.monthlyRent} onChange={set('monthlyRent')} placeholder="Leave blank if owned" />
          </div>
          {isOwned && (
            <div className="rct-field">
              <FieldLabel>Purchase Date</FieldLabel>
              <input type="date" value={form.purchaseDate} onChange={set('purchaseDate')} />
            </div>
          )}
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !form.createdDate} onClick={submit}>
          Add Asset
        </button>
      </div>
    </Modal>
  );
}

// Asset Mapping — a separate action from creation, per the "assets are
// create-only" rule. Maps (or re-maps) any non-delisted asset to an employee.
function AssignAssetModal({ assets, employees, presetAssetId, onClose, onAssigned, flash }) {
  const [assetId, setAssetId] = useState(presetAssetId || assets[0]?.id || '');
  const [employeeId, setEmployeeId] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const { asset } = await InfraApi.assignAsset(assetId, employeeId);
      const employeeName = employees.find((e) => String(e.id) === String(employeeId))?.name;
      onAssigned(asset);
      flash(`${asset.serial} assigned to ${employeeName}.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Assign Asset" subtitle="Map an asset to an employee" onClose={onClose}>
      <div className="rct-modal-body">
        {assets.length === 0 ? (
          <EmptyState message="No assets available — add one under Company Assets first." />
        ) : (
          <div className="rct-field">
            <FieldLabel required>Asset</FieldLabel>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)} autoFocus>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.serial} — {a.category}
                  {a.make || a.model ? ` (${[a.make, a.model].filter(Boolean).join(' ')})` : ''}
                  {a.assignedEmployeeName ? ` · currently ${a.assignedEmployeeName}` : ' · unassigned'}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="rct-field">
          <FieldLabel required>Assign To</FieldLabel>
          <EmployeeSearchSelect employees={employees} value={employeeId} onChange={setEmployeeId} placeholder="Search employee by name…" />
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !assetId || !employeeId} onClick={submit}>
          Assign
        </button>
      </div>
    </Modal>
  );
}

function AddWifiModal({ onClose, onCreated, flash }) {
  const [form, setForm] = useState({ siteName: '', provider: '', plan: '', monthlyCost: '', bandwidth: '', contractEnd: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit() {
    setBusy(true);
    try {
      const { circuit } = await InfraApi.createWifi(form);
      onCreated(circuit);
      flash(`${circuit.siteName} added.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Add WiFi / Connectivity Circuit" onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-form-grid">
          <div className="rct-field">
            <FieldLabel required>Site Name</FieldLabel>
            <input value={form.siteName} onChange={set('siteName')} placeholder="e.g. HQ — Hyderabad" autoFocus />
          </div>
          <div className="rct-field">
            <FieldLabel required>Provider</FieldLabel>
            <input value={form.provider} onChange={set('provider')} placeholder="e.g. ACT Fibernet" />
          </div>
          <div className="rct-field">
            <FieldLabel>Plan</FieldLabel>
            <input value={form.plan} onChange={set('plan')} placeholder="e.g. Business 500" />
          </div>
          <div className="rct-field">
            <FieldLabel required>Monthly Cost (₹)</FieldLabel>
            <input type="number" min="0" value={form.monthlyCost} onChange={set('monthlyCost')} />
          </div>
          <div className="rct-field">
            <FieldLabel>Bandwidth</FieldLabel>
            <input value={form.bandwidth} onChange={set('bandwidth')} placeholder="e.g. 500 Mbps" />
          </div>
          <div className="rct-field">
            <FieldLabel>Contract End</FieldLabel>
            <input type="date" value={form.contractEnd} onChange={set('contractEnd')} />
          </div>
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !form.siteName.trim() || !form.provider.trim() || !form.monthlyCost} onClick={submit}>
          Add Circuit
        </button>
      </div>
    </Modal>
  );
}

function AddServerModal({ onClose, onCreated, flash, projects }) {
  const [form, setForm] = useState({ projectId: projects[0]?.id || '', name: '', provider: '', spec: '', environment: 'Production', monthlyCost: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit() {
    setBusy(true);
    try {
      const { server } = await InfraApi.createServer({ ...form, projectId: form.projectId || undefined });
      onCreated(server);
      flash(`${server.name} added.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Add Server" onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-form-grid">
          <div className="rct-field">
            <FieldLabel required>Server Name</FieldLabel>
            <input value={form.name} onChange={set('name')} placeholder="e.g. app-01" autoFocus />
          </div>
          <div className="rct-field">
            <FieldLabel>Project</FieldLabel>
            <select value={form.projectId} onChange={set('projectId')}>
              <option value="">Unassigned</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="rct-field">
            <FieldLabel>Provider</FieldLabel>
            <input value={form.provider} onChange={set('provider')} placeholder="e.g. DigitalOcean" />
          </div>
          <div className="rct-field">
            <FieldLabel>Environment</FieldLabel>
            <select value={form.environment} onChange={set('environment')}>
              <option>Production</option>
              <option>Staging</option>
              <option>QA</option>
            </select>
          </div>
          <div className="rct-field">
            <FieldLabel>Spec</FieldLabel>
            <input value={form.spec} onChange={set('spec')} placeholder="e.g. 4 vCPU / 8GB" />
          </div>
          <div className="rct-field">
            <FieldLabel required>Monthly Cost (₹)</FieldLabel>
            <input type="number" min="0" value={form.monthlyCost} onChange={set('monthlyCost')} />
          </div>
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !form.name.trim() || !form.monthlyCost} onClick={submit}>
          Add Server
        </button>
      </div>
    </Modal>
  );
}

function AddVendorModal({ onClose, onCreated, flash }) {
  const [form, setForm] = useState({ name: '', specialty: '', contactName: '', phone: '', email: '', notes: '' });
  const [createLogin, setCreateLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const loginReady = !createLogin || (loginEmail.trim() && loginPassword.length >= 8);

  async function submit() {
    setBusy(true);
    try {
      const { vendor, loginCreated } = await InfraApi.createVendor({
        ...form,
        ...(createLogin ? { loginEmail: loginEmail.trim(), loginPassword } : {}),
      });
      onCreated(vendor);
      flash(loginCreated ? `${vendor.name} added — hand ${loginEmail.trim()} / the password you set to the vendor to log in.` : `${vendor.name} added.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Add Vendor" onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-form-grid">
          <div className="rct-field">
            <FieldLabel required>Vendor Name</FieldLabel>
            <input value={form.name} onChange={set('name')} placeholder="e.g. Dell Tech Support" autoFocus />
          </div>
          <div className="rct-field">
            <FieldLabel>Specialty</FieldLabel>
            <input value={form.specialty} onChange={set('specialty')} placeholder="e.g. Laptop Repair, ISP, Cloud Hosting" />
          </div>
          <div className="rct-field">
            <FieldLabel>Contact Person</FieldLabel>
            <input value={form.contactName} onChange={set('contactName')} placeholder="Name" />
          </div>
          <div className="rct-field">
            <FieldLabel>Phone</FieldLabel>
            <input value={form.phone} onChange={set('phone')} placeholder="e.g. +91 98200 11223" />
          </div>
          <div className="rct-field">
            <FieldLabel>Email</FieldLabel>
            <input type="email" value={form.email} onChange={set('email')} placeholder="support@vendor.example" />
          </div>
          <div className="rct-field">
            <FieldLabel>Notes</FieldLabel>
            <input value={form.notes} onChange={set('notes')} placeholder="Optional" />
          </div>
        </div>

        <label className="rct-check-row" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={createLogin} onChange={(e) => setCreateLogin(e.target.checked)} />
          Create a login for this vendor
        </label>
        {createLogin && (
          <>
            <p className="rct-hint" style={{ margin: '4px 0 10px' }}>
              You'll need to hand this email and password to the vendor yourself — VISD does not email credentials.
            </p>
            <div className="rct-form-grid">
              <div className="rct-field">
                <FieldLabel required>Login Email</FieldLabel>
                <input type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} placeholder="vendor@example.com" />
              </div>
              <div className="rct-field">
                <FieldLabel required>Login Password</FieldLabel>
                <input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} placeholder="At least 8 characters" />
              </div>
            </div>
          </>
        )}
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !form.name.trim() || !loginReady} onClick={submit}>
          Add Vendor
        </button>
      </div>
    </Modal>
  );
}

// Step 1 — intake only. No device details yet: Network Admin follows up
// using the contact number to gather requirements, then resolves it either
// from inventory or via a vendor (see AssignRequestModal below for step 2).
function NewLaptopRequestModal({ onClose, onCreated, flash, employees }) {
  const [employeeId, setEmployeeId] = useState(employees[0]?.id || '');
  const [contactNumber, setContactNumber] = useState('');
  const [designation, setDesignation] = useState('');
  const [requestType, setRequestType] = useState('Functional');
  const [workLocation, setWorkLocation] = useState('');
  const [busy, setBusy] = useState(false);

  const canSubmit = employeeId && contactNumber.trim() && designation.trim() && workLocation.trim();

  async function submit() {
    setBusy(true);
    try {
      const { request } = await LaptopRequestsApi.create({
        assignedEmployeeId: employeeId,
        contactNumber: contactNumber.trim(),
        designation: designation.trim(),
        requestType,
        workLocation: workLocation.trim(),
      });
      onCreated(request);
      flash(`${request.id} logged — under assessment.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="New Laptop Request" subtitle="Log a laptop need — device details are decided once Network Admin follows up" onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-field">
          <FieldLabel required>Employee</FieldLabel>
          <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} autoFocus>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </div>
        <div className="rct-form-grid">
          <div className="rct-field">
            <FieldLabel required>Contact Number</FieldLabel>
            <input type="tel" value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} placeholder="e.g. 98765 43210" />
          </div>
          <div className="rct-field">
            <FieldLabel required>Designation</FieldLabel>
            <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="e.g. SDE II" />
          </div>
        </div>
        <div className="rct-field">
          <FieldLabel required>Type</FieldLabel>
          <div className="rct-tabs" style={{ display: 'inline-flex' }}>
            {['Functional', 'Technical'].map((t) => (
              <button
                key={t}
                type="button"
                className={`rct-tab${requestType === t ? ' active' : ''}`}
                onClick={() => setRequestType(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="rct-field">
          <FieldLabel required>Work Location Address</FieldLabel>
          <textarea value={workLocation} onChange={(e) => setWorkLocation(e.target.value)} placeholder="Where the laptop should reach them" />
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !canSubmit} onClick={submit}>
          Submit
        </button>
      </div>
    </Modal>
  );
}

// Step 2 — Network Admin has checked with the employee and now picks a
// resolution path: hand over an existing asset from inventory (closes the
// request immediately), or request a vendor dispatch a new one.
function AssignRequestModal({ request, vendors, availableAssets, onClose, onAssigned, flash }) {
  const [mode, setMode] = useState(availableAssets.length > 0 ? 'inventory' : 'vendor');
  const [assetId, setAssetId] = useState(availableAssets[0]?.id || '');
  const [vendorName, setVendorName] = useState(vendors[0]?.name || '');
  const [laptopDetails, setLaptopDetails] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitInventory() {
    setBusy(true);
    try {
      const { request: updated } = await LaptopRequestsApi.assignFromInventory(request.id, assetId);
      onAssigned(updated);
      flash(`${request.id} completed — ${updated.fulfilledAssetSerial} handed to ${request.employee}.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  async function submitVendor() {
    setBusy(true);
    try {
      const { request: updated } = await LaptopRequestsApi.assign(request.id, vendorName, laptopDetails);
      onAssigned(updated);
      flash(`${request.id} assigned to ${vendorName} for dispatch.`);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  const canSubmit = mode === 'inventory' ? Boolean(assetId) : Boolean(vendorName) && laptopDetails.trim();

  return (
    <Modal title={`Assign — ${request.id}`} subtitle={`${request.employee} — ${request.designation}`} onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-field">
          <FieldLabel required>Assign</FieldLabel>
          <select value={mode} onChange={(e) => setMode(e.target.value)} autoFocus>
            <option value="inventory">From Inventory</option>
            <option value="vendor">From Vendor</option>
          </select>
        </div>

        {mode === 'inventory' ? (
          availableAssets.length === 0 ? (
            <EmptyState message="No unassigned assets available — add one under Company Assets, or switch to From Vendor instead." />
          ) : (
            <div className="rct-field">
              <FieldLabel required>Available Asset</FieldLabel>
              <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
                {availableAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.serial} — {a.category}
                    {a.make || a.model ? ` (${[a.make, a.model].filter(Boolean).join(' ')})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )
        ) : (
          <>
            <div className="rct-field">
              <FieldLabel required>Vendor</FieldLabel>
              <select value={vendorName} onChange={(e) => setVendorName(e.target.value)}>
                {vendors.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="rct-field">
              <FieldLabel required>Laptop Details / Config</FieldLabel>
              <textarea
                value={laptopDetails}
                onChange={(e) => setLaptopDetails(e.target.value)}
                placeholder="e.g. Dell Latitude 5420, 16GB RAM, 512GB SSD"
              />
            </div>
          </>
        )}
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="rct-btn rct-btn-primary"
          disabled={busy || !canSubmit}
          onClick={mode === 'inventory' ? submitInventory : submitVendor}
        >
          {mode === 'inventory' ? 'Assign & Complete' : 'Submit'}
        </button>
      </div>
    </Modal>
  );
}

function LaptopRequestDetailModal({ request, onClose }) {
  return (
    <Modal title={request.id} subtitle={`${request.employee} — ${request.designation}`} onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-rel-meta" style={{ marginTop: 0 }}>
          <span>
            Contact <b className="mono">{request.contactNumber}</b>
          </span>
          <span>
            Type <b>{request.requestType}</b>
          </span>
        </div>
        <div className="rct-field">
          <FieldLabel>Work Location</FieldLabel>
          <p className="rct-hint" style={{ margin: 0 }}>
            {request.workLocation}
          </p>
        </div>

        {request.status === 'Assessment' && (
          <EmptyState message="Under assessment — Network Admin will follow up, then assign from inventory or a vendor." />
        )}

        {request.status !== 'Assessment' && request.laptopDetails && (
          <div className="rct-field">
            <FieldLabel>Laptop Details / Config</FieldLabel>
            <p className="rct-hint" style={{ margin: 0 }}>
              {request.laptopDetails}
            </p>
          </div>
        )}

        {request.vendor && (
          <div className="rct-field">
            <FieldLabel>Vendor</FieldLabel>
            <p className="rct-hint" style={{ margin: 0 }}>
              {request.vendor}
            </p>
          </div>
        )}

        {request.fulfilledAssetSerial && !request.vendor && (
          <div className="rct-field">
            <FieldLabel>Assigned From Inventory</FieldLabel>
            <p className="rct-hint" style={{ margin: 0 }}>
              {request.fulfilledAssetSerial}
            </p>
          </div>
        )}

        {(request.status === 'Fulfilled' || (request.status === 'Completed' && request.vendor)) && (
          <>
            <div className="rct-field">
              <FieldLabel>Delivery Tracking</FieldLabel>
              <p className="rct-hint" style={{ margin: 0 }}>
                {request.trackingDetails}
              </p>
            </div>
            {request.comments && (
              <div className="rct-field">
                <FieldLabel>Vendor Comments</FieldLabel>
                <p className="rct-hint" style={{ margin: 0 }}>
                  {request.comments}
                </p>
              </div>
            )}
            <div className="rct-field">
              <FieldLabel>Photos</FieldLabel>
              <div className="rct-photo-grid">
                {request.photos.map((p) => (
                  <AuthedImage
                    key={p.filename}
                    path={LaptopRequestsApi.photoPath(request.id, p.filename)}
                    alt={p.originalName}
                    className="rct-photo-thumb"
                  />
                ))}
              </div>
            </div>
          </>
        )}

        {request.status === 'Assigned' && <EmptyState message="Awaiting the vendor to dispatch and share tracking details." />}

        {request.status === 'Completed' && (
          <p className="rct-hint" style={{ marginTop: 12 }}>
            Completed by <b>{request.closedBy}</b> on <span className="mono">{request.closedAt?.slice(0, 16).replace('T', ' ')}</span>
          </p>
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

export function InfraPage({ embedded = false } = {}) {
  const [tab, setTab] = useState('assets');
  const [assets, setAssets] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [repairHistoryAsset, setRepairHistoryAsset] = useState(null);
  const [circuits, setCircuits] = useState([]);
  const [servers, setServers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [laptopRequests, setLaptopRequests] = useState([]);
  const [viewRequest, setViewRequest] = useState(null);
  const [assigningRequest, setAssigningRequest] = useState(null);
  const [mappingSearch, setMappingSearch] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const [showAssignAssetModal, setShowAssignAssetModal] = useState(false);
  const [assignAssetPreset, setAssignAssetPreset] = useState('');
  const [billVendorName, setBillVendorName] = useState('');
  const [reportTab, setReportTab] = useState('billing');
  const [billingMonth, setBillingMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [laptopRequestStatusFilter, setLaptopRequestStatusFilter] = useState('Assessment');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);
  const { banner, flash } = useBanner();

  async function handleImport(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const { inserted, updated, errors, assets } = await InfraApi.importAssets(file);
      setAssets(assets);
      if (errors.length) {
        flash(`Imported: ${inserted} added, ${updated} updated. ${errors.length} row(s) failed — see console.`, { error: true });
        console.warn('Asset import errors:', errors);
      } else {
        flash(`Imported: ${inserted} added, ${updated} updated.`);
      }
    } catch (err) {
      flash(err.message, { error: true });
    } finally {
      setImporting(false);
    }
  }

  function reload() {
    return Promise.all([
      InfraApi.assets(),
      InfraApi.wifi(),
      InfraApi.servers(),
      InfraApi.projects(),
      InfraApi.vendors(),
      InfraApi.employees(),
      LaptopRequestsApi.list(),
      ComplaintsApi.list(),
    ]).then(([a, w, s, p, v, e, lr, c]) => {
      setAssets(a.assets);
      setCircuits(w.circuits);
      setServers(s.servers);
      setProjects(p.projects);
      setVendors(v.vendors);
      setEmployees(e.employees);
      setLaptopRequests(lr.requests);
      setComplaints(c.complaints);
      setLoading(false);
    });
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Repair History (Network team request): how many Device Problem tickets
  // have been logged against each asset's serial number — a candidate for
  // proactive replacement, not just per-incident repair.
  const repairCountsBySerial = useMemo(() => {
    const map = new Map();
    for (const c of complaints) {
      if (!c.serial) continue;
      map.set(c.serial, (map.get(c.serial) || 0) + 1);
    }
    return map;
  }, [complaints]);

  const costByProject = useMemo(() => {
    const map = new Map();
    for (const s of servers) {
      const key = s.projectName || 'Unassigned';
      map.set(key, (map.get(key) || 0) + s.monthlyCost);
    }
    return [...map.entries()];
  }, [servers]);

  if (loading) return null;

  return (
    <>
      {!embedded && <PageHeader icon={<ServerIcon width="20" height="20" />} title="Asset Management" subtitle="Company assets, vendor master, and laptop dispatch" />}
      <Banner message={banner?.message} error={banner?.error} />

      <div className="rct-view-head">
        <Tabs tab={tab} setTab={setTab} />
        <div className="rct-actions-row" style={{ margin: 0 }}>
          <RefreshButton onRefresh={reload} title="Refresh" />
          {tab === 'assets' && (
            <>
              <div className="rct-filter-search">
                <SearchIcon />
                <input value={assetSearch} onChange={(e) => setAssetSearch(e.target.value)} placeholder="Search assets…" />
              </div>
              <button className="rct-btn-ghost" onClick={() => InfraApi.downloadAssetTemplate()}>
                Download Template
              </button>
              <button className="rct-btn" disabled={importing} onClick={() => fileInputRef.current?.click()}>
                {importing ? 'Importing…' : 'Import Excel'}
              </button>
              <input ref={fileInputRef} type="file" accept=".xlsx" hidden onChange={handleImport} />
            </>
          )}
          {tab !== 'assignAsset' && tab !== 'vendorBill' && tab !== 'reports' && (
            <button className="rct-btn rct-btn-dark" onClick={() => setModal(tab)}>
              {tab === 'laptopRequests' ? '+ New Laptop Request' : '+ Add'}
            </button>
          )}
        </div>
      </div>

      {tab === 'assignAsset' && (
        <>
          {(() => {
            const q = mappingSearch.trim().toLowerCase();
            const mappings = q
              ? assets.filter((a) =>
                  [a.serial, a.assignedEmployeeName, a.make, a.model, a.category].some((v) => v?.toLowerCase().includes(q))
                )
              : assets;
            // Only unassigned (available) assets are offered in the picker — so
            // reassigning someone's laptop can never accidentally pick a
            // different employee's active asset out of the dropdown. The one
            // exception is the asset currently being reassigned itself: it
            // must stay visible/preselected even though it's still assigned
            // to whoever the row's "Reassign" action was clicked for.
            // Some legacy/seed rows carry an assignedEmployeeName with no
            // matching assignedEmployeeId — check both so those still count
            // as "assigned" rather than slipping through as available.
            const availableAssets = assets.filter(
              (a) => a.status !== 'Delisted' && a.status !== 'Recovery Initiated' && !a.assignedEmployeeId && !a.assignedEmployeeName
            );
            const presetAsset = assignAssetPreset ? assets.find((a) => a.id === assignAssetPreset) : null;
            const assignableAssets =
              presetAsset && !availableAssets.some((a) => a.id === presetAsset.id) ? [presetAsset, ...availableAssets] : availableAssets;
            return (
              <>
                <div className="rct-view-head" style={{ marginTop: 0 }}>
                  <div className="rct-section-label" style={{ margin: 0 }}>
                    Asset Mappings — {mappings.length}
                  </div>
                  <div className="rct-actions-row" style={{ margin: 0 }}>
                    <div className="rct-filter-search">
                      <SearchIcon />
                      <input value={mappingSearch} onChange={(e) => setMappingSearch(e.target.value)} placeholder="Search employee or serial…" />
                    </div>
                    <button
                      className="rct-btn rct-btn-dark"
                      onClick={() => {
                        setAssignAssetPreset('');
                        setShowAssignAssetModal(true);
                      }}
                    >
                      + Assign Asset
                    </button>
                  </div>
                </div>
                <DataTable
                  columns={[
                    { key: 'serial', label: 'Serial', render: (r) => <span className="mono">{r.serial}</span> },
                    { key: 'category', label: 'Type' },
                    { key: 'model', label: 'Make / Model', render: (r) => `${r.make || '—'} ${r.model || ''}`.trim() },
                    { key: 'assignedEmployeeName', label: 'Employee', render: (r) => r.assignedEmployeeName || '—' },
                    { key: 'status', label: 'Status', render: (r) => <AssetStatusBadge status={r.status} /> },
                  ]}
                  rows={mappings}
                  rowActions={[
                    {
                      label: (r) => (r.assignedEmployeeId ? 'Reassign' : 'Assign'),
                      variant: 'button',
                      hide: (r) => r.status === 'Delisted' || r.status === 'Recovery Initiated',
                      onClick: (r) => {
                        setAssignAssetPreset(r.id);
                        setShowAssignAssetModal(true);
                      },
                    },
                    {
                      label: 'Initiate Recovery',
                      variant: 'button',
                      hide: (r) => r.status !== 'Active' || !r.assignedEmployeeId,
                      onClick: (r) =>
                        InfraApi.initiateRecovery(r.id).then(({ asset }) => {
                          setAssets((prev) => prev.map((x) => (x.id === asset.id ? asset : x)));
                          flash(`Recovery initiated for ${asset.serial}.`);
                        }),
                    },
                    {
                      label: 'Mark Recovered',
                      variant: 'button',
                      hide: (r) => r.status !== 'Recovery Initiated',
                      onClick: (r) =>
                        InfraApi.markRecovered(r.id).then(({ asset }) => {
                          setAssets((prev) => prev.map((x) => (x.id === asset.id ? asset : x)));
                          flash(`${asset.serial} marked recovered.`);
                        }),
                    },
                  ]}
                />
                {showAssignAssetModal && (
                  <AssignAssetModal
                    assets={assignableAssets}
                    employees={employees}
                    presetAssetId={assignAssetPreset}
                    onClose={() => setShowAssignAssetModal(false)}
                    onAssigned={(a) => setAssets((prev) => prev.map((x) => (x.id === a.id ? a : x)))}
                    flash={flash}
                  />
                )}
              </>
            );
          })()}
        </>
      )}

      {tab === 'vendorBill' && (
        <>
          {(() => {
            const period = billingPeriodFor(billingMonth);
            const activeAssets = assets.filter(
              (a) => a.status !== 'Delisted' && (!a.createdDate || a.createdDate.slice(0, 10) <= period.endIso)
            );
            const vendorNames = [...new Set(activeAssets.map((a) => a.vendorName).filter(Boolean))].sort();
            const selectedVendor = billVendorName || vendorNames[0] || '';
            const lineItems = activeAssets.filter((a) => a.vendorName === selectedVendor);
            const total = lineItems.reduce((s, a) => s + (a.monthlyRent || 0), 0);

            function exportVendorBillCsv() {
              const cols = [
                { key: 'serial', label: 'Serial' },
                { key: 'category', label: 'Type' },
                { key: 'assignedEmployeeName', label: 'Employee' },
                { key: 'monthlyRent', label: 'Monthly Rent' },
              ];
              const csvHeader = cols.map((c) => c.label).join(',');
              const lines = lineItems.map((a) =>
                cols
                  .map((c) => {
                    const v = c.key === 'assignedEmployeeName' ? a.assignedEmployeeName || '—' : c.key === 'monthlyRent' ? a.monthlyRent || 0 : a[c.key];
                    return `"${String(v ?? '').replace(/"/g, '""')}"`;
                  })
                  .join(',')
              );
              const csv = [
                `"${COMPANY_NAME}"`,
                ...(COMPANY_ADDRESS ? [`"${COMPANY_ADDRESS}"`] : []),
                `"Vendor: ${selectedVendor}"`,
                `"Billing Period: ${period.label}"`,
                '',
                csvHeader,
                ...lines,
                '',
                `"Total","","","${total}"`,
              ].join('\n');
              const blob = new Blob([csv], { type: 'text/csv' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `vendor-bill-${selectedVendor.replace(/\s+/g, '-').toLowerCase()}-${billingMonth}.csv`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
            }

            return (
              <>
                <div className="rct-view-head" style={{ marginTop: 0 }}>
                  <div>
                    <div className="rct-section-label" style={{ margin: 0 }}>Generate Vendor Bill</div>
                    <p className="rct-hint" style={{ margin: '4px 0 0' }}>Based on active assets only — delisted assets are excluded.</p>
                  </div>
                  <div className="rct-actions-row" style={{ margin: 0 }}>
                    <select value={selectedVendor} onChange={(e) => setBillVendorName(e.target.value)}>
                      {vendorNames.length === 0 && <option value="">No vendors on active assets</option>}
                      {vendorNames.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <MonthPicker value={billingMonth} onChange={setBillingMonth} />
                    <button className="rct-btn rct-btn-dark" disabled={lineItems.length === 0} onClick={exportVendorBillCsv}>
                      Export CSV
                    </button>
                  </div>
                </div>

                <div className="rct-card" style={{ padding: '16px 20px', marginBottom: 18 }}>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>{COMPANY_NAME}</div>
                  {COMPANY_ADDRESS && <div className="rct-hint" style={{ marginTop: 2 }}>{COMPANY_ADDRESS}</div>}
                  <div className="rct-hint" style={{ marginTop: 8 }}>
                    Billing Period: <b>{period.label}</b>
                  </div>
                </div>

                {selectedVendor && (
                  <div className="rct-card rct-instrument-strip" style={{ marginBottom: 18 }}>
                    <div className="rct-instrument rct-instrument-primary">
                      <div className="rct-k-label">Vendor</div>
                      <div className="rct-k-value" style={{ fontSize: 18 }}>{selectedVendor}</div>
                    </div>
                    <div className="rct-instrument">
                      <div className="rct-k-label">Billable Assets</div>
                      <div className="rct-k-value">{lineItems.length}</div>
                    </div>
                    <div className="rct-instrument">
                      <div className="rct-k-label">Total / Month</div>
                      <div className="rct-k-value">{money(total)}</div>
                    </div>
                  </div>
                )}

                <DataTable
                  columns={[
                    { key: 'serial', label: 'Serial', render: (r) => <span className="mono">{r.serial}</span> },
                    { key: 'category', label: 'Type' },
                    { key: 'model', label: 'Make / Model', render: (r) => `${r.make || '—'} ${r.model || ''}`.trim() },
                    { key: 'assignedEmployeeName', label: 'Employee', render: (r) => r.assignedEmployeeName || '—' },
                    { key: 'status', label: 'Status', render: (r) => <AssetStatusBadge status={r.status} /> },
                    { key: 'monthlyRent', label: 'Monthly Rent', render: (r) => (r.monthlyRent ? money(r.monthlyRent) : '—') },
                  ]}
                  rows={lineItems}
                />
              </>
            );
          })()}
        </>
      )}

      {tab === 'reports' && (
        <>
          <div className="rct-tabs" style={{ marginBottom: 18 }}>
            {[
              ['billing', 'Monthly Billing — Vendor Wise'],
              ['employeeAssets', 'Active Employees & Assets'],
              ['pendingRecovery', 'Pending Recovery'],
            ].map(([key, label]) => (
              <button key={key} className={`rct-tab${reportTab === key ? ' active' : ''}`} onClick={() => setReportTab(key)}>
                {label}
              </button>
            ))}
          </div>

          {reportTab === 'billing' &&
            (() => {
              const period = billingPeriodFor(billingMonth);
              const activeAssets = assets.filter(
                (a) => a.status !== 'Delisted' && (!a.createdDate || a.createdDate.slice(0, 10) <= period.endIso)
              );
              const byVendor = new Map();
              for (const a of activeAssets) {
                if (!a.vendorName) continue;
                const entry = byVendor.get(a.vendorName) || { vendor: a.vendorName, count: 0, total: 0 };
                entry.count += 1;
                entry.total += a.monthlyRent || 0;
                byVendor.set(a.vendorName, entry);
              }
              const rows = [...byVendor.values()].sort((a, b) => b.total - a.total);
              const grandTotal = rows.reduce((s, r) => s + r.total, 0);

              function exportBillingCsv() {
                const cols = [
                  { key: 'vendor', label: 'Vendor' },
                  { key: 'count', label: 'Billable Assets' },
                  { key: 'total', label: 'Total / Month' },
                ];
                const csvHeader = cols.map((c) => c.label).join(',');
                const lines = rows.map((r) => cols.map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(','));
                const csv = [
                  `"${COMPANY_NAME}"`,
                  ...(COMPANY_ADDRESS ? [`"${COMPANY_ADDRESS}"`] : []),
                  `"Billing Period: ${period.label}"`,
                  '',
                  csvHeader,
                  ...lines,
                  '',
                  `"Grand Total","","${grandTotal}"`,
                ].join('\n');
                const blob = new Blob([csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `monthly-billing-report-${billingMonth}.csv`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
              }

              return (
                <>
                  <div className="rct-view-head" style={{ marginTop: 0 }}>
                    <div className="rct-section-label" style={{ margin: 0 }}>Monthly Billing — {rows.length} vendors</div>
                    <div className="rct-actions-row" style={{ margin: 0 }}>
                      <MonthPicker value={billingMonth} onChange={setBillingMonth} />
                      <button className="rct-btn" disabled={rows.length === 0} onClick={exportBillingCsv}>
                        Export CSV
                      </button>
                    </div>
                  </div>

                  <div className="rct-card" style={{ padding: '16px 20px', marginBottom: 18 }}>
                    <div style={{ fontSize: 17, fontWeight: 700 }}>{COMPANY_NAME}</div>
                    {COMPANY_ADDRESS && <div className="rct-hint" style={{ marginTop: 2 }}>{COMPANY_ADDRESS}</div>}
                    <div className="rct-hint" style={{ marginTop: 8 }}>
                      Billing Period: <b>{period.label}</b>
                    </div>
                  </div>

                  <DataTable
                    columns={[
                      { key: 'vendor', label: 'Vendor', render: (r) => r.vendor },
                      { key: 'count', label: 'Billable Assets', render: (r) => r.count },
                      { key: 'total', label: 'Total / Month', render: (r) => money(r.total) },
                    ]}
                    rows={rows.map((r, i) => ({ id: i, ...r }))}
                  />
                  {rows.length > 0 && <p className="rct-hint" style={{ marginTop: 10 }}>Grand total across all vendors: <b>{money(grandTotal)}</b> / month</p>}
                </>
              );
            })()}

          {reportTab === 'employeeAssets' &&
            (() => {
              const activeAssets = assets.filter((a) => a.status !== 'Delisted' && a.assignedEmployeeId);
              const rows = [...activeAssets].sort((a, b) => (a.assignedEmployeeName || '').localeCompare(b.assignedEmployeeName || ''));
              return (
                <>
                  <div className="rct-view-head" style={{ marginTop: 0 }}>
                    <div className="rct-section-label" style={{ margin: 0 }}>
                      Active Employees &amp; Assets — {new Set(rows.map((r) => r.assignedEmployeeId)).size} employees, {rows.length} assets
                    </div>
                    <button
                      className="rct-btn"
                      disabled={rows.length === 0}
                      onClick={() =>
                        downloadCsv(
                          'employee-assets-report.csv',
                          [
                            { key: 'assignedEmployeeName', label: 'Employee' },
                            { key: 'serial', label: 'Serial' },
                            { key: 'category', label: 'Type' },
                            { key: 'status', label: 'Status' },
                          ],
                          rows
                        )
                      }
                    >
                      Export CSV
                    </button>
                  </div>
                  <DataTable
                    columns={[
                      { key: 'assignedEmployeeName', label: 'Employee' },
                      { key: 'serial', label: 'Serial', render: (r) => <span className="mono">{r.serial}</span> },
                      { key: 'category', label: 'Type' },
                      { key: 'model', label: 'Make / Model', render: (r) => `${r.make || '—'} ${r.model || ''}`.trim() },
                      { key: 'status', label: 'Status', render: (r) => <AssetStatusBadge status={r.status} /> },
                    ]}
                    rows={rows}
                  />
                </>
              );
            })()}

          {reportTab === 'pendingRecovery' &&
            (() => {
              const rows = assets
                .filter((a) => a.status === 'Recovery Initiated')
                .map((a) => ({
                  ...a,
                  ageDays: a.recoveryInitiatedDate ? Math.floor((Date.now() - new Date(a.recoveryInitiatedDate).getTime()) / 86400000) : 0,
                }))
                .sort((a, b) => b.ageDays - a.ageDays);
              return (
                <>
                  <div className="rct-view-head" style={{ marginTop: 0 }}>
                    <div className="rct-section-label" style={{ margin: 0 }}>Pending Recovery — {rows.length}</div>
                    <button
                      className="rct-btn"
                      disabled={rows.length === 0}
                      onClick={() =>
                        downloadCsv(
                          'pending-recovery-report.csv',
                          [
                            { key: 'serial', label: 'Serial' },
                            { key: 'assignedEmployeeName', label: 'Employee' },
                            { key: 'recoveryInitiatedBy', label: 'Initiated By' },
                            { key: 'recoveryInitiatedDate', label: 'Initiated Date' },
                            { key: 'ageDays', label: 'Lapsed Age (days)' },
                          ],
                          rows
                        )
                      }
                    >
                      Export CSV
                    </button>
                  </div>
                  <DataTable
                    columns={[
                      { key: 'serial', label: 'Serial', render: (r) => <span className="mono">{r.serial}</span> },
                      { key: 'category', label: 'Type' },
                      { key: 'assignedEmployeeName', label: 'Employee', render: (r) => r.assignedEmployeeName || '—' },
                      { key: 'recoveryInitiatedBy', label: 'Initiated By' },
                      { key: 'recoveryInitiatedDate', label: 'Initiated', render: (r) => r.recoveryInitiatedDate?.slice(0, 10) || '—' },
                      {
                        key: 'ageDays',
                        label: 'Lapsed Age',
                        render: (r) => <span className={r.ageDays >= 7 ? 'rct-badge rct-badge-sev-high' : ''}>{r.ageDays}d</span>,
                      },
                    ]}
                    rows={rows}
                  />
                </>
              );
            })()}
        </>
      )}

      {tab === 'assets' &&
        (() => {
          const q = assetSearch.trim().toLowerCase();
          const visibleAssets = q
            ? assets.filter((a) =>
                [a.serial, a.make, a.model, a.category, a.vendorName, a.assignedEmployeeName].some((v) => v?.toLowerCase().includes(q))
              )
            : assets;
          return (
            <>
              <div className="rct-section-label">Company Assets — {visibleAssets.length}</div>
              <DataTable
                columns={[
              {
                key: 'serial',
                label: 'Serial',
                render: (r) => (
                  <>
                    <span className="mono">{r.serial}</span>
                    {r.additionalSerials && (
                      <div className="rct-hint" style={{ marginTop: 2 }}>
                        {r.additionalSerials}
                      </div>
                    )}
                  </>
                ),
              },
              {
                key: 'model',
                label: 'Make / Model',
                render: (r) => {
                  const specs = assetSpecsSummary(r);
                  return (
                    <>
                      <div>{`${r.make || '—'} ${r.model || ''}`.trim()}</div>
                      {specs && (
                        <div className="rct-hint" style={{ marginTop: 2 }}>
                          {specs}
                        </div>
                      )}
                    </>
                  );
                },
              },
              { key: 'status', label: 'Status', render: (r) => <AssetStatusBadge status={r.status} /> },
              { key: 'vendorName', label: 'Service Vendor', render: (r) => r.vendorName || '—' },
              { key: 'createdDate', label: 'Asset Added On', render: (r) => formatDateTime(r.createdDate) },
              {
                key: 'age',
                label: 'In Use',
                render: (r) => {
                  const years = assetInUseYears(r);
                  return years == null ? '—' : `${years.toFixed(1)} yrs`;
                },
              },
              {
                key: 'repairHistory',
                label: 'Repair History',
                render: (r) => (
                  <RepairHistoryCell asset={r} count={repairCountsBySerial.get(r.serial) || 0} onView={setRepairHistoryAsset} />
                ),
              },
                ]}
                rows={visibleAssets}
                rowAction={{
                  label: 'Delist',
                  variant: 'danger-button',
                  hide: (r) => r.status === 'Delisted',
                  onClick: (r) => {
                    if (!window.confirm(`Delist ${r.serial}? This will hide it from active asset lists.`)) return;
                    InfraApi.delistAsset(r.id).then(({ asset }) => setAssets((prev) => prev.map((x) => (x.id === asset.id ? asset : x))));
                  },
                }}
              />
              {repairHistoryAsset && (
                <RepairHistoryModal
                  asset={repairHistoryAsset}
                  tickets={complaints.filter((c) => c.serial === repairHistoryAsset.serial)}
                  onClose={() => setRepairHistoryAsset(null)}
                />
              )}
            </>
          );
        })()}

      {/* WiFi & Connectivity and Server cost-record tabs removed per request —
          kept commented out (not deleted) in case they're needed again.
      {tab === 'wifi' && (
        <DataTable
          columns={[
            { key: 'siteName', label: 'Site' },
            { key: 'provider', label: 'Provider' },
            { key: 'plan', label: 'Plan', render: (r) => r.plan || '—' },
            { key: 'bandwidth', label: 'Bandwidth', render: (r) => r.bandwidth || '—' },
            { key: 'monthlyCost', label: 'Monthly Cost', render: (r) => money(r.monthlyCost) },
            { key: 'contractEnd', label: 'Contract End', render: (r) => r.contractEnd || '—' },
          ]}
          rows={circuits}
          onDelete={(id) => InfraApi.deleteWifi(id).then(() => setCircuits((c) => c.filter((x) => x.id !== id)))}
        />
      )}

      {tab === 'servers' && (
        <>
          {costByProject.length > 0 && <div className="rct-section-label">Cost by project</div>}
          {costByProject.length > 0 && (
            <DataTable
              columns={[
                { key: 'project', label: 'Project', render: (r) => r[0] },
                { key: 'cost', label: 'Monthly Cost', render: (r) => money(r[1]) },
              ]}
              rows={costByProject.map(([p, c], i) => ({ id: i, 0: p, 1: c }))}
            />
          )}
          <div className="rct-section-label">All servers — {servers.length}</div>
          <DataTable
            columns={[
              { key: 'name', label: 'Server', render: (r) => <span className="mono">{r.name}</span> },
              { key: 'projectName', label: 'Project', render: (r) => r.projectName || 'Unassigned' },
              { key: 'provider', label: 'Provider', render: (r) => r.provider || '—' },
              { key: 'environment', label: 'Environment' },
              { key: 'spec', label: 'Spec', render: (r) => r.spec || '—' },
              { key: 'monthlyCost', label: 'Monthly Cost', render: (r) => money(r.monthlyCost) },
            ]}
            rows={servers}
            onDelete={(id) => InfraApi.deleteServer(id).then(() => setServers((s) => s.filter((x) => x.id !== id)))}
          />
        </>
      )}
      */}

      {tab === 'vendors' && (
        <>
          <div className="rct-section-label">Vendor Master — {vendors.length}</div>
          <DataTable
            columns={[
              { key: 'name', label: 'Vendor' },
              { key: 'specialty', label: 'Specialty', render: (r) => r.specialty || '—' },
              { key: 'contactName', label: 'Contact', render: (r) => r.contactName || '—' },
              { key: 'phone', label: 'Phone', render: (r) => r.phone || '—' },
              { key: 'email', label: 'Email', render: (r) => r.email || '—' },
            ]}
            rows={vendors}
            onDelete={(id) => InfraApi.deleteVendor(id).then(() => setVendors((v) => v.filter((x) => x.id !== id)))}
          />
        </>
      )}

      {tab === 'laptopRequests' &&
        (() => {
          const filteredRequests =
            laptopRequestStatusFilter === 'All' ? laptopRequests : laptopRequests.filter((r) => r.status === laptopRequestStatusFilter);
          const availableAssetsForInventory = assets.filter((a) => !a.assignedEmployeeId && a.status !== 'Delisted');
          return (
            <>
              <div className="rct-view-head" style={{ marginTop: 0 }}>
                <div className="rct-section-label" style={{ margin: 0 }}>
                  Laptop Requests — {filteredRequests.length}
                </div>
                <select value={laptopRequestStatusFilter} onChange={(e) => setLaptopRequestStatusFilter(e.target.value)}>
                  <option value="Assessment">Needs Assessment</option>
                  <option value="Assigned">Assigned to Vendor</option>
                  <option value="Fulfilled">Fulfilled — Awaiting Close</option>
                  <option value="Completed">Completed</option>
                  <option value="All">All Statuses</option>
                </select>
              </div>
              <DataTable
                columns={[
                  { key: 'id', label: 'Request #', render: (r) => <span className="mono">{r.id}</span> },
                  { key: 'employee', label: 'Employee' },
                  { key: 'designation', label: 'Designation', render: (r) => r.designation || '—' },
                  { key: 'requestType', label: 'Type', render: (r) => r.requestType || '—' },
                  { key: 'vendor', label: 'Vendor', render: (r) => r.vendor || '—' },
                  { key: 'status', label: 'Status', render: (r) => <span className={`rct-badge ${r.status === 'Completed' ? 'rct-badge-resolved' : 'rct-badge-pending'}`}>{r.status}</span> },
                  { key: 'createdAt', label: 'Logged', render: (r) => r.createdAt.slice(0, 16).replace('T', ' ') },
                ]}
                rows={filteredRequests}
                rowActions={[
                  {
                    label: 'Assign',
                    variant: 'button',
                    hide: (r) => r.status !== 'Assessment',
                    onClick: (r) => setAssigningRequest(r),
                  },
                  {
                    label: 'Close',
                    hide: (r) => r.status !== 'Fulfilled',
                    onClick: (r) =>
                      LaptopRequestsApi.close(r.id).then(({ request }) => {
                        setLaptopRequests((prev) => prev.map((x) => (x.id === request.id ? request : x)));
                        flash(`${request.id} completed.`);
                      }),
                  },
                  {
                    label: 'View',
                    hide: (r) => r.status === 'Assessment',
                    onClick: (r) => setViewRequest(r),
                  },
                ]}
              />
              {assigningRequest && (
                <AssignRequestModal
                  request={assigningRequest}
                  vendors={vendors}
                  availableAssets={availableAssetsForInventory}
                  onClose={() => setAssigningRequest(null)}
                  onAssigned={(r) => {
                    setLaptopRequests((prev) => prev.map((x) => (x.id === r.id ? r : x)));
                    setAssets((prev) => prev.map((a) => (a.serial === r.fulfilledAssetSerial ? { ...a, assignedEmployeeId: r.employeeId, assignedEmployeeName: r.employee } : a)));
                  }}
                  flash={flash}
                />
              )}
            </>
          );
        })()}

      {modal === 'assets' && (
        <AddAssetModal vendors={vendors} onClose={() => setModal(null)} onCreated={(a) => setAssets((prev) => [a, ...prev])} flash={flash} />
      )}
      {/* WiFi & Connectivity and Server cost-record "Add" modals removed per
          request — kept commented out (not deleted) in case they're needed again.
      {modal === 'wifi' && <AddWifiModal onClose={() => setModal(null)} onCreated={(c) => setCircuits((prev) => [c, ...prev])} flash={flash} />}
      {modal === 'servers' && (
        <AddServerModal projects={projects} onClose={() => setModal(null)} onCreated={(s) => setServers((prev) => [s, ...prev])} flash={flash} />
      )}
      */}
      {modal === 'vendors' && (
        <AddVendorModal onClose={() => setModal(null)} onCreated={(v) => setVendors((prev) => [...prev, v].sort((a, b) => a.name.localeCompare(b.name)))} flash={flash} />
      )}
      {modal === 'laptopRequests' && (
        <NewLaptopRequestModal
          employees={employees}
          onClose={() => setModal(null)}
          onCreated={(r) => setLaptopRequests((prev) => [r, ...prev])}
          flash={flash}
        />
      )}
      {viewRequest && <LaptopRequestDetailModal request={viewRequest} onClose={() => setViewRequest(null)} />}
    </>
  );
}
