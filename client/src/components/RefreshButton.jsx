import { useState } from 'react';
import { RefreshIcon } from './icons.jsx';

// Manual reload for a listing screen — added per an explicit "screen refresh
// issue" report, since none of these lists auto-poll and a stale view
// otherwise required a full page reload to clear.
export function RefreshButton({ onRefresh, title = 'Refresh' }) {
  const [spinning, setSpinning] = useState(false);

  async function handleClick() {
    setSpinning(true);
    try {
      await onRefresh();
    } finally {
      setSpinning(false);
    }
  }

  return (
    <button className="rct-btn rct-btn-sm rct-refresh-btn" onClick={handleClick} disabled={spinning} title={title} aria-label={title}>
      <RefreshIcon className={spinning ? 'rct-spin' : ''} />
    </button>
  );
}
