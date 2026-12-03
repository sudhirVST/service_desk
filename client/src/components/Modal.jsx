import { useEffect } from 'react';

export function Modal({ title, subtitle, onClose, children }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="rct-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rct-modal">
        <div className="rct-modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p className="rct-modal-sub">{subtitle}</p>}
          </div>
          <button className="rct-modal-close" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FieldLabel({ children, required, count, max }) {
  return (
    <div className="rct-field-label-row">
      <label>
        {children}
        {required && <span className="req"> *</span>}
      </label>
      {count !== undefined && (
        <span className="rct-field-count">
          {count}/{max}
        </span>
      )}
    </div>
  );
}
