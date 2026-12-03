import { useId } from 'react';

// Plain-SVG stacked bar chart. No dependency — the dataviz method this
// follows treats a chart as a few fixed marks + two spacers, cheap to hand-roll.
// categories: string[] (x-axis groups, e.g. years)
// series: [{ key, label, color, values: number[] }] — values align with categories
export function StackedBarChart({ categories, series, height = 220, valueFormatter = (v) => v }) {
  const uid = useId();
  const width = 640;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const totals = categories.map((_, i) => series.reduce((s, ser) => s + (ser.values[i] || 0), 0));
  const maxTotal = Math.max(...totals, 1);
  // Round the axis ceiling to a clean step above the max.
  const niceMax = Math.ceil(maxTotal / 50000) * 50000 || maxTotal;

  const barGap = 2; // surface gap between adjacent bars
  const segGap = 2; // surface gap between stacked segments
  const barSlot = plotW / categories.length;
  const barWidth = Math.min(40, barSlot - barGap * 2);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));

  return (
    <svg className="rct-viz-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Stacked bar chart">
      {/* gridlines */}
      {yTicks.map((t, i) => {
        const y = padTop + plotH - (t / niceMax) * plotH;
        return (
          <g key={i}>
            <line x1={padLeft} x2={width - padRight} y1={y} y2={y} className="rct-viz-axis-line" strokeDasharray={t === 0 ? '0' : '0'} />
            <text x={padLeft - 8} y={y + 3} textAnchor="end" className="rct-viz-bar-label">
              {valueFormatter(t)}
            </text>
          </g>
        );
      })}

      {categories.map((cat, ci) => {
        const x = padLeft + ci * barSlot + (barSlot - barWidth) / 2;
        let yCursor = padTop + plotH;
        const segs = series.map((ser, si) => {
          const val = ser.values[ci] || 0;
          const segH = Math.max(0, (val / niceMax) * plotH - segGap);
          yCursor -= segH + (si > 0 ? segGap : 0);
          const isTop = si === series.length - 1;
          return { key: ser.key, color: ser.color, label: ser.label, val, y: yCursor, h: segH, isTop };
        });
        return (
          <g key={cat}>
            {segs.map((s) => (
              <rect
                key={s.key}
                x={x}
                y={s.y}
                width={barWidth}
                height={Math.max(s.h, 0)}
                rx={s.isTop ? 4 : 0}
                fill={s.color}
              >
                <title>
                  {cat} — {s.label}: {valueFormatter(s.val)}
                </title>
              </rect>
            ))}
            <text x={x + barWidth / 2} y={padTop + plotH + 18} textAnchor="middle" className="rct-viz-bar-label">
              {cat}
            </text>
          </g>
        );
      })}
      <line x1={padLeft} x2={width - padRight} y1={padTop + plotH} y2={padTop + plotH} stroke="var(--rct-border-strong)" strokeWidth="1" />
    </svg>
  );
}
