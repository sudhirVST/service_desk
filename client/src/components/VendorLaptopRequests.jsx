import { useEffect, useState } from 'react';
import { LaptopRequestsApi } from '../api/resources.js';
import { EmptyState } from './EmptyState.jsx';
import { AuthedImage } from './AuthedImage.jsx';
import { Modal } from './Modal.jsx';
import { RefreshButton } from './RefreshButton.jsx';
import { useBanner } from '../hooks/useBanner.js';
import { Banner } from './Banner.jsx';

function FulfillForm({ request, onFulfilled, flash }) {
  const [trackingDetails, setTrackingDetails] = useState('');
  const [comments, setComments] = useState('');
  const [photos, setPhotos] = useState([]);
  const [makeModel, setMakeModel] = useState('');
  const [ram, setRam] = useState('');
  const [ssd, setSsd] = useState('');
  const [processor, setProcessor] = useState('');
  const [generation, setGeneration] = useState('');
  const [adaptor, setAdaptor] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const { request: updated } = await LaptopRequestsApi.fulfill(request.id, {
        trackingDetails,
        comments,
        photos,
        makeModel,
        ram,
        ssd,
        processor,
        generation,
        adaptor,
      });
      onFulfilled(updated);
      flash(`${request.id} — dispatch confirmed.`);
    } catch (err) {
      flash(err.message, { error: true });
      setBusy(false);
    }
  }

  return (
    <div className="rct-inline-form">
      <label>Make &amp; Model <span className="req">*</span></label>
      <input value={makeModel} onChange={(e) => setMakeModel(e.target.value)} placeholder="e.g. DELL INSPIRON 2234" />
      <label>RAM <span className="req">*</span></label>
      <input value={ram} onChange={(e) => setRam(e.target.value)} placeholder="e.g. 16GB" />
      <label>SSD <span className="req">*</span></label>
      <input value={ssd} onChange={(e) => setSsd(e.target.value)} placeholder="e.g. 512GB" />
      <label>Processor <span className="req">*</span></label>
      <input value={processor} onChange={(e) => setProcessor(e.target.value)} placeholder="e.g. Intel i5" />
      <label>Generation <span className="req">*</span></label>
      <input value={generation} onChange={(e) => setGeneration(e.target.value)} placeholder="e.g. 12th Gen" />
      <label>Adaptor <span className="req">*</span></label>
      <input value={adaptor} onChange={(e) => setAdaptor(e.target.value)} placeholder="e.g. 65W Type-C" />
      <label>Photos (laptop + packaging)</label>
      <input type="file" accept="image/*" multiple onChange={(e) => setPhotos([...e.target.files])} />
      <label>Delivery Tracking Details</label>
      <textarea rows={2} value={trackingDetails} onChange={(e) => setTrackingDetails(e.target.value)} placeholder="Courier, AWB/tracking number, expected delivery date" />
      <label>Additional Comments (optional)</label>
      <textarea rows={2} value={comments} onChange={(e) => setComments(e.target.value)} />
      <div className="rct-actions-row">
        <button
          className="rct-btn rct-btn-primary rct-btn-sm"
          disabled={
            busy ||
            !trackingDetails.trim() ||
            photos.length === 0 ||
            !makeModel.trim() ||
            !ram.trim() ||
            !ssd.trim() ||
            !processor.trim() ||
            !generation.trim() ||
            !adaptor.trim()
          }
          onClick={submit}
        >
          Submit Dispatch Details
        </button>
      </div>
    </div>
  );
}

function statusBadgeClass(status) {
  return status === 'Fulfilled' || status === 'Completed' ? 'rct-badge-resolved' : 'rct-badge-pending';
}

// Single-line summary row — the full card (form for Assigned, tracking +
// photos for Fulfilled/Completed) only renders on demand via "View", since
// showing every request fully expanded made the list too long to scan.
function RequestRow({ request, onView }) {
  return (
    <div className="rct-card" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 16px' }}>
      <span className="mono" style={{ minWidth: 90 }}>{request.id}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{request.employee}</div>
        {request.laptopDetails && (
          <div className="rct-hint" style={{ marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {request.laptopDetails}
          </div>
        )}
      </div>
      <span className={`rct-badge ${statusBadgeClass(request.status)}`}>{request.status}</span>
      <button className="rct-btn rct-btn-sm" onClick={onView}>
        View
      </button>
    </div>
  );
}

function RequestDetailModal({ request, onChanged, flash, onClose }) {
  return (
    <Modal title={request.id} subtitle={request.employee} onClose={onClose}>
      <div className="rct-modal-body">
        <p className="rct-hint">
          <b>Config from Network Team:</b> {request.laptopDetails || '—'}
        </p>

        {request.status === 'Fulfilled' || request.status === 'Completed' ? (
          <>
            <p className="rct-hint" style={{ marginTop: 10 }}>
              <b>Tracking:</b> {request.trackingDetails}
            </p>
            {request.comments && (
              <p className="rct-hint" style={{ margin: '4px 0 0' }}>
                <b>Comments:</b> {request.comments}
              </p>
            )}
            <div className="rct-photo-grid" style={{ marginTop: 10 }}>
              {request.photos.map((p) => (
                <AuthedImage key={p.filename} path={LaptopRequestsApi.photoPath(request.id, p.filename)} alt={p.originalName} className="rct-photo-thumb" />
              ))}
            </div>
          </>
        ) : (
          <FulfillForm
            request={request}
            onFulfilled={(updated) => {
              onChanged(updated);
              onClose();
            }}
            flash={flash}
          />
        )}
      </div>
    </Modal>
  );
}

export function VendorLaptopRequests() {
  const [requests, setRequests] = useState(null);
  const [viewing, setViewing] = useState(null);
  const { banner, flash } = useBanner();

  function reload() {
    return LaptopRequestsApi.list().then(({ requests }) => setRequests(requests));
  }

  useEffect(() => {
    reload();
  }, []);

  function replace(updated) {
    setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setViewing((v) => (v && v.id === updated.id ? updated : v));
  }

  if (requests === null) return null;

  return (
    <>
      <Banner message={banner?.message} error={banner?.error} />
      <div className="rct-view-head" style={{ marginTop: 0 }}>
        <div className="rct-section-label" style={{ margin: 0 }}>
          Laptop Requests — {requests.length}
        </div>
        <RefreshButton onRefresh={reload} title="Refresh laptop requests" />
      </div>
      {requests.length === 0 ? (
        <EmptyState message="No laptop requests assigned to you yet." />
      ) : (
        <div className="rct-stack">
          {requests.map((r) => (
            <RequestRow key={r.id} request={r} onView={() => setViewing(r)} />
          ))}
        </div>
      )}

      {viewing && <RequestDetailModal request={viewing} onChanged={replace} flash={flash} onClose={() => setViewing(null)} />}
    </>
  );
}
