export function KpiStrip({ items }) {
  return (
    <div className="rct-kpi-strip">
      {items.map((it) => (
        <button
          key={it.label}
          className={`rct-kpi-card${it.tone ? ` tone-${it.tone}` : ''}${it.active ? ' active' : ''}`}
          onClick={it.onClick}
          disabled={!it.onClick}
        >
          <div className="n">{it.value}</div>
          <div className="l">{it.label}</div>
        </button>
      ))}
    </div>
  );
}
