// Single-series bar chart — no legend needed per dataviz spec (one color,
// the card title already names it).
export function BarChart({ categories, values, color = 'var(--series-1)', height = 180, valueFormatter = (v) => v }) {
  const width = 640;
  const padLeft = 40;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(...values, 1);
  const niceMax = Math.ceil(maxVal / 5) * 5 || maxVal;
  const barGap = 3;
  const barSlot = plotW / categories.length;
  const barWidth = Math.min(36, barSlot - barGap * 2);

  const yTicks = [0, 0.5, 1].map((f) => Math.round(niceMax * f));

  return (
    <svg className="rct-viz-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Bar chart">
      {yTicks.map((t, i) => {
        const y = padTop + plotH - (t / niceMax) * plotH;
        return (
          <g key={i}>
            <line x1={padLeft} x2={width - padRight} y1={y} y2={y} className="rct-viz-axis-line" />
            <text x={padLeft - 8} y={y + 3} textAnchor="end" className="rct-viz-bar-label">
              {t}
            </text>
          </g>
        );
      })}
      {categories.map((cat, i) => {
        const x = padLeft + i * barSlot + (barSlot - barWidth) / 2;
        const val = values[i] || 0;
        const h = Math.max(0, (val / niceMax) * plotH);
        const y = padTop + plotH - h;
        return (
          <g key={cat}>
            <rect x={x} y={y} width={barWidth} height={h} rx={4} fill={color}>
              <title>
                {cat}: {valueFormatter(val)}
              </title>
            </rect>
            <text x={x + barWidth / 2} y={padTop + plotH + 16} textAnchor="middle" className="rct-viz-bar-label">
              {cat}
            </text>
          </g>
        );
      })}
      <line x1={padLeft} x2={width - padRight} y1={padTop + plotH} y2={padTop + plotH} stroke="var(--rct-border-strong)" strokeWidth="1" />
    </svg>
  );
}
