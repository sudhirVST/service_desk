const SLA_LABEL = { 'on-track': 'On Track', 'at-risk': 'At Risk', breached: 'Breached', met: 'Met', missed: 'Missed' };

export function slaLabel(state) {
  return SLA_LABEL[state] || state;
}

export function formatSlaDuration(ms) {
  const abs = Math.abs(ms);
  const hours = abs / (1000 * 60 * 60);
  if (hours < 1) return `${Math.max(1, Math.round(abs / (1000 * 60)))}m`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
}

// e.g. "3h left", "Overdue 2d", "Met with 5h to spare", "Missed by 1d"
export function slaSummary(sla) {
  if (!sla) return '—';
  const dur = formatSlaDuration(sla.remainingMs);
  if (sla.state === 'met') return `Met, ${dur} to spare`;
  if (sla.state === 'missed') return `Missed by ${dur}`;
  return sla.remainingMs < 0 ? `Overdue ${dur}` : `${dur} left`;
}
