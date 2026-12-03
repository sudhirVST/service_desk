import { CheckIcon } from './icons.jsx';

// Compact: a small dot rail + one-line summary — used in the ticket list,
// where five real steps used to collide into unreadable overlapping labels.
// Full detail (every stage + timestamp) lives in the detail view instead.
function CompactTimeline({ steps }) {
  const isDone = steps.every((s) => s.state === 'done');
  const activeIndex = steps.findIndex((s) => s.state === 'active');
  const currentIndex = isDone ? steps.length - 1 : activeIndex >= 0 ? activeIndex : steps.length - 1;
  const current = steps[currentIndex];

  return (
    <div className="rct-progress-compact">
      <div className="rct-progress-dots">
        {steps.map((s, i) => (
          <span key={i} className={`rct-progress-mini-dot ${s.state}`} />
        ))}
      </div>
      <span className="rct-progress-summary">
        {current?.label}
        {!isDone && (
          <>
            {' '}
            &middot; step {currentIndex + 1} of {steps.length}
          </>
        )}
      </span>
    </div>
  );
}

// Vertical: one row per stage, generous spacing — used in the detail modal
// where there's room to show every checkpoint with its real timestamp.
function VerticalTimeline({ steps }) {
  return (
    <div className="rct-progress-vertical">
      {steps.map((s, i) => (
        <div key={i} className={`rct-progress-vstep ${s.state}`}>
          <div className="rct-progress-vnode">
            <div className="rct-progress-dot">{s.state === 'done' ? <CheckIcon /> : null}</div>
            {i < steps.length - 1 && <div className="rct-progress-vline" />}
          </div>
          <div className="rct-progress-text">
            <div className="rct-progress-label">{s.label}</div>
            <div className="rct-progress-time">{s.time || (s.state === 'pending' ? 'Pending' : '')}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProgressTimeline({ steps, loading, variant = 'compact' }) {
  if (loading) {
    return <div className="rct-progress-loading">Loading progress…</div>;
  }
  if (!steps.length) return null;

  return variant === 'vertical' ? <VerticalTimeline steps={steps} /> : <CompactTimeline steps={steps} />;
}
