import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ComplaintsApi, SoftwareApi, InfraApi } from '../api/resources.js';
import { ComplaintsPage, CATEGORIES, DESC_MAX, SeverityPicker } from './ComplaintsPage.jsx';
import { SoftwareRequestsPage, JUSTIFICATION_MAX } from './SoftwareRequestsPage.jsx';
import { InfraPage } from './InfraPage.jsx';
import { AnalyticsSection } from '../components/AnalyticsSection.jsx';
import { Banner } from '../components/Banner.jsx';
import { Modal, FieldLabel } from '../components/Modal.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { TicketStackIcon, PlusIcon } from '../components/icons.jsx';
import { EmployeeSearchSelect } from '../components/EmployeeSearchSelect.jsx';
import { useBanner } from '../hooks/useBanner.js';

const BASE_TABS = [
  { key: 'hardware', label: 'Device Problems' },
  { key: 'software', label: 'Software Requests' },
];
const ADMIN_TABS = [
  ...BASE_TABS,
  { key: 'analytics', label: 'Analytics' },
  { key: 'infrastructure', label: 'Asset Management' },
];

const TYPE_META = {
  hardware: { label: 'Device Problem', desc: "Laptop, peripheral, connectivity, or software/OS issue on your device that's blocking you." },
  software: { label: 'Software Request', desc: 'A paid tool or license you need provisioned.' },
};

function NewServiceRequestModal({ initialType, onClose, onCreated, flash }) {
  const { user } = useAuth();
  const isAdmin = user.role === 'RCT_NETWORK_ADMIN';
  const [type, setType] = useState(initialType);
  const [busy, setBusy] = useState(false);

  // Network Admin can log a ticket for themself or on behalf of an employee.
  const [onBehalfOfId, setOnBehalfOfId] = useState(''); // '' = myself
  const [employees, setEmployees] = useState([]);
  useEffect(() => {
    if (isAdmin) InfraApi.employees().then(({ employees }) => setEmployees(employees));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  // Hardware fields
  const [serial, setSerial] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [severity, setSeverity] = useState('Medium');
  const [description, setDescription] = useState('');
  const [allAssets, setAllAssets] = useState(null); // admin: every asset, filtered client-side below
  const [myAssets, setMyAssets] = useState(null); // employee: null = still loading

  // Auto-load the devices allocated to the requester (me, or whoever the
  // admin picked "on behalf of") so the right one can be picked instead of
  // typing a serial number from memory.
  useEffect(() => {
    if (isAdmin) {
      InfraApi.assets()
        .then(({ assets }) => setAllAssets(assets))
        .catch(() => setAllAssets([]));
    } else {
      InfraApi.myAssets()
        .then(({ assets }) => {
          setMyAssets(assets);
          if (assets.length > 0) setSerial(assets[0].serial);
        })
        .catch(() => setMyAssets([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const targetAssets = isAdmin
    ? (allAssets || []).filter(
        (a) => a.status !== 'Delisted' && (onBehalfOfId ? a.assignedEmployeeId === Number(onBehalfOfId) : a.assignedEmployeeId === user.id)
      )
    : myAssets;

  useEffect(() => {
    if (isAdmin && targetAssets && targetAssets.length > 0) setSerial(targetAssets[0].serial);
    else if (isAdmin && targetAssets && targetAssets.length === 0) setSerial('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, onBehalfOfId, allAssets]);

  // Software fields
  const [softwareName, setSoftwareName] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [justification, setJustification] = useState('');

  // Optional screenshot(s)/photo(s) — same field for both request types.
  const [photos, setPhotos] = useState([]);

  const canSubmit = type === 'hardware' ? !!serial.trim() : !!softwareName.trim() && !!justification.trim();

  function buildPayload(fields) {
    const onBehalfOfPayload = isAdmin && onBehalfOfId ? { onBehalfOfId } : {};
    const merged = { ...fields, ...onBehalfOfPayload };
    if (photos.length === 0) return merged;
    const form = new FormData();
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v !== '') form.set(k, v);
    }
    for (const file of photos) form.append('photos', file);
    return form;
  }

  async function submit() {
    setBusy(true);
    try {
      let created;
      if (type === 'hardware') {
        const { complaint } = await ComplaintsApi.create(buildPayload({ serial, category, severity, description }));
        created = complaint;
      } else {
        const { request } = await SoftwareApi.create(
          buildPayload({ softwareName, justification, estimatedCost: estimatedCost || undefined })
        );
        created = request;
      }
      flash(`${created.id} submitted.`);
      onCreated(type);
      onClose();
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="New Request" subtitle={TYPE_META[type].desc} onClose={onClose}>
      <div className="rct-modal-body">
        <div className="rct-field">
          <FieldLabel required>Request Type</FieldLabel>
          <div className="rct-tabs">
            {BASE_TABS.map((t) => (
              <button key={t.key} type="button" className={`rct-tab${type === t.key ? ' active' : ''}`} onClick={() => setType(t.key)}>
                {TYPE_META[t.key].label}
              </button>
            ))}
          </div>
        </div>

        {isAdmin && (
          <div className="rct-field">
            <FieldLabel>Assign To</FieldLabel>
            <EmployeeSearchSelect employees={employees} value={onBehalfOfId} onChange={setOnBehalfOfId} emptyOption={{ label: 'Myself' }} />
          </div>
        )}

        {type === 'hardware' && (
          <>
            <div className="rct-field">
              <FieldLabel required>Device Serial #</FieldLabel>
              {targetAssets && targetAssets.length > 0 ? (
                <select value={serial} onChange={(e) => setSerial(e.target.value)} autoFocus>
                  {targetAssets.map((a) => (
                    <option key={a.id} value={a.serial}>
                      {a.serial}
                      {a.make || a.model ? ` — ${[a.make, a.model].filter(Boolean).join(' ')}` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="e.g. DELL-LAT5420-88213" autoFocus />
              )}
            </div>
            <div className="rct-form-grid">
              <div className="rct-field">
                <FieldLabel required>Category</FieldLabel>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="rct-field">
                <FieldLabel required>Severity</FieldLabel>
                <SeverityPicker value={severity} onChange={setSeverity} />
              </div>
            </div>
            <div className="rct-field">
              <FieldLabel count={description.length} max={DESC_MAX}>
                Description
              </FieldLabel>
              <textarea
                value={description}
                maxLength={DESC_MAX}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What's happening, and when did it start?"
              />
            </div>
          </>
        )}

        {type === 'software' && (
          <>
            <div className="rct-field">
              <FieldLabel required>Software Name</FieldLabel>
              <input value={softwareName} onChange={(e) => setSoftwareName(e.target.value)} placeholder="e.g. Adobe Photoshop" autoFocus />
            </div>
            <div className="rct-field">
              <FieldLabel>Estimated Cost (₹, optional)</FieldLabel>
              <input type="number" min="0" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} placeholder="e.g. 1675" />
            </div>
            <div className="rct-field">
              <FieldLabel required count={justification.length} max={JUSTIFICATION_MAX}>
                Justification
              </FieldLabel>
              <textarea
                value={justification}
                maxLength={JUSTIFICATION_MAX}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="What do you need it for, and why this tool?"
              />
            </div>
          </>
        )}

        <div className="rct-field">
          <FieldLabel>Attach Screenshot / Photo (optional)</FieldLabel>
          <input type="file" accept="image/*" multiple onChange={(e) => setPhotos([...e.target.files].slice(0, 3))} />
          {photos.length > 0 && <p className="rct-hint" style={{ margin: '6px 0 0' }}>{photos.length} file{photos.length === 1 ? '' : 's'} attached</p>}
        </div>
      </div>
      <div className="rct-modal-foot">
        <button className="rct-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="rct-btn rct-btn-primary" disabled={busy || !canSubmit} onClick={submit}>
          Submit Request
        </button>
      </div>
    </Modal>
  );
}

export function ServiceDeskPage() {
  const { user } = useAuth();
  const isAdmin = user.role === 'RCT_NETWORK_ADMIN';
  const TABS = isAdmin ? ADMIN_TABS : BASE_TABS;
  const [searchParams, setSearchParams] = useSearchParams();
  const [showNew, setShowNew] = useState(false);
  const { banner, flash } = useBanner();
  const complaintsRef = useRef(null);
  const softwareRef = useRef(null);

  const requestedTab = searchParams.get('tab');
  const tab = TABS.some((t) => t.key === requestedTab) ? requestedTab : 'hardware';

  function setTab(key) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', key);
        return next;
      },
      { replace: true }
    );
  }

  function handleCreated(type) {
    if (type === 'hardware') complaintsRef.current?.refresh();
    else softwareRef.current?.refresh();
    setTab(type);
  }

  return (
    <>
      <PageHeader
        icon={<TicketStackIcon width="20" height="20" />}
        title="Service Desk"
        subtitle="Raise and track device and software requests"
        action={
          (user.role === 'RCT_EMPLOYEE' || (user.role === 'RCT_NETWORK_ADMIN' && (tab === 'hardware' || tab === 'software'))) && (
            <button className="rct-btn rct-btn-primary" onClick={() => setShowNew(true)}>
              <PlusIcon /> New Request
            </button>
          )
        }
      />
      <Banner message={banner?.message} error={banner?.error} />

      <div style={{ display: tab === 'hardware' ? 'block' : 'none' }}>
        <ComplaintsPage embedded ref={complaintsRef} />
      </div>
      <div style={{ display: tab === 'software' ? 'block' : 'none' }}>
        <SoftwareRequestsPage ref={softwareRef} />
      </div>
      {isAdmin && (
        <>
          <div style={{ display: tab === 'analytics' ? 'block' : 'none' }}>
            <AnalyticsSection />
          </div>
          <div style={{ display: tab === 'infrastructure' ? 'block' : 'none' }}>
            <InfraPage embedded />
          </div>
        </>
      )}

      {showNew && <NewServiceRequestModal initialType={tab} onClose={() => setShowNew(false)} onCreated={handleCreated} flash={flash} />}
    </>
  );
}
