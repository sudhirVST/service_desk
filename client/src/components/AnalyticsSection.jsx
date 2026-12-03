import { useEffect, useState } from 'react';
import { DashboardApi, AuditApi, InfraApi, SoftwareApi, ComplaintsApi, LaptopRequestsApi } from '../api/resources.js';
import { StackedBarChart } from './charts/StackedBarChart.jsx';
import { BarChart } from './charts/BarChart.jsx';
import { Sparkline } from './charts/Sparkline.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RefreshButton } from './RefreshButton.jsx';
import { downloadCsv } from '../lib/csv.js';

// Illustrative only — there's no real historical billing to draw a budget
// trend from yet. Kept separate from every other chart on this page, which
// is computed from real ticket records.
const BUDGET_TREND_YEARS = ['2022', '2023', '2024', '2025', '2026'];
const BUDGET_TREND_SERIES = [
  { key: 'laptop', label: 'Laptop Rental', color: 'var(--series-1)', values: [38000, 42000, 47000, 51000, 56000] },
  // WiFi/Connectivity and Server cost series removed per request — kept
  // commented out (not deleted) in case they're needed again.
  // { key: 'wifi', label: 'WiFi & Connectivity', color: 'var(--series-2)', values: [76000, 82000, 88000, 94000, 100000] },
  // { key: 'servers', label: 'Servers', color: 'var(--series-3)', values: [84000, 96000, 112000, 124000, 138000] },
];

function money(n) {
  return `₹${Math.round(n / 1000)}k`;
}

function DistributionBar({ segments, total }) {
  return (
    <div className="rct-dist-bar">
      {segments.map((d) => (
        <div key={d.label} className="rct-dist-seg" style={{ width: `${(d.count / total) * 100}%`, background: d.color }} />
      ))}
    </div>
  );
}

function DistributionRows({ segments, total }) {
  return (
    <div className="rct-dist-rows">
      {segments.map((d) => (
        <div key={d.label} className="rct-dist-row">
          <div className="rct-dist-row-head">
            <span className="rct-dist-row-label">
              <span className="sw" style={{ background: d.color }} />
              {d.label}
            </span>
            <span className="rct-dist-row-value">
              {d.count} <span className="pct">({total ? Math.round((d.count / total) * 100) : 0}%)</span>
            </span>
          </div>
          <div className="rct-dist-track">
            <div className="rct-dist-fill" style={{ width: `${total ? (d.count / total) * 100 : 0}%`, background: d.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function DistributionBlock({ title, segments }) {
  const total = segments.reduce((s, d) => s + d.count, 0);
  return (
    <div className="rct-dist-block">
      <h4>{title}</h4>
      {total === 0 ? (
        <div className="rct-empty-state">Nothing to show yet.</div>
      ) : (
        <>
          <DistributionBar segments={segments} total={total} />
          <DistributionRows segments={segments} total={total} />
        </>
      )}
    </div>
  );
}

function BudgetTrendCard() {
  const total = BUDGET_TREND_YEARS.map((_, i) => BUDGET_TREND_SERIES.reduce((s, ser) => s + ser.values[i], 0));
  return (
    <div className="rct-card rct-panel rct-viz" style={{ gridColumn: '1 / -1' }}>
      <h3>Infrastructure Budget Trend</h3>
      <StackedBarChart categories={BUDGET_TREND_YEARS} series={BUDGET_TREND_SERIES} valueFormatter={money} />
      <div className="rct-viz-legend">
        {BUDGET_TREND_SERIES.map((s) => (
          <span key={s.key} className="rct-viz-legend-item">
            <span className="rct-viz-swatch" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <table className="rct-viz-table">
        <thead>
          <tr>
            <th>Year</th>
            {BUDGET_TREND_SERIES.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {BUDGET_TREND_YEARS.map((y, i) => (
            <tr key={y}>
              <td>{y}</td>
              {BUDGET_TREND_SERIES.map((s) => (
                <td key={s.key} className="mono">
                  {money(s.values[i])}
                </td>
              ))}
              <td className="mono">
                <b>{money(total[i])}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="rct-viz-note">Sample data for illustration — no historical billing is recorded yet to chart a real trend.</p>
    </div>
  );
}

function MonthlyTicketsCard({ data }) {
  const total = data.reduce((s, d) => s + d.count, 0);
  return (
    <div className="rct-card rct-panel rct-viz">
      <h3>Monthly Tickets</h3>
      {total === 0 ? (
        <EmptyState message="No complaints logged in the last 6 months." />
      ) : (
        <BarChart categories={data.map((d) => d.month)} values={data.map((d) => d.count)} />
      )}
      <p className="rct-viz-note">Device complaints logged per month, last 6 months.</p>
    </div>
  );
}

function ClosureTimeCard({ data }) {
  const withData = data.filter((d) => d.avgHours != null);
  const latest = [...withData].pop();
  const prior = withData.length > 1 ? withData[withData.length - 2] : null;
  const delta = latest && prior ? latest.avgHours - prior.avgHours : null;

  return (
    <div className="rct-card rct-panel rct-viz">
      <h3>Average Ticket Closure Time</h3>
      {!latest ? (
        <EmptyState message="No resolved tickets yet to measure closure time." />
      ) : (
        <div className="rct-sparkline-wrap">
          <div>
            <div className="rct-stat-hero">{latest.avgHours}h</div>
            <div className="rct-stat-label">{latest.month}</div>
            {delta != null && (
              <div className={`rct-stat-delta ${delta <= 0 ? 'good' : 'bad'}`}>
                {delta <= 0 ? '▼' : '▲'} {Math.abs(Math.round(delta * 10) / 10)}h vs {prior.month}
              </div>
            )}
          </div>
          <Sparkline values={withData.map((d) => d.avgHours)} />
        </div>
      )}
      <p className="rct-viz-note">Average hours from logged to resolved, by the month each ticket was resolved.</p>
    </div>
  );
}

function RecurringAssetsCard({ data }) {
  return (
    <div className="rct-card rct-panel rct-viz" style={{ gridColumn: '1 / -1' }}>
      <h3>Repeat Complaints — Same Device, Same Month</h3>
      {data.length === 0 ? (
        <EmptyState message="No asset has had more than one complaint in the same month." />
      ) : (
        <table className="rct-viz-table" style={{ textAlign: 'left' }}>
          <thead>
            <tr>
              <th>Asset</th>
              <th>Month</th>
              <th># Complaints</th>
              <th>Tickets</th>
            </tr>
          </thead>
          <tbody>
            {data.map((g) => (
              <tr key={`${g.serial}-${g.month}`}>
                <td className="mono">{g.serial}</td>
                <td>{g.month}</td>
                <td className="mono">{g.count}</td>
                <td>{g.tickets.map((t) => t.id).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="rct-viz-note">Two or more complaints for the same device within a calendar month — a candidate for replacement instead of repeat repair.</p>
    </div>
  );
}

function MultiLaptopHoldersCard({ data }) {
  return (
    <div className="rct-card rct-panel rct-viz" style={{ gridColumn: '1 / -1' }}>
      <h3>Employees Holding More Than One Laptop</h3>
      {data.length === 0 ? (
        <EmptyState message="No employee currently holds more than one laptop." />
      ) : (
        <table className="rct-viz-table" style={{ textAlign: 'left' }}>
          <thead>
            <tr>
              <th>Employee</th>
              <th># Laptops</th>
              <th>Serials</th>
            </tr>
          </thead>
          <tbody>
            {data.map((e) => (
              <tr key={e.employee}>
                <td>{e.employee}</td>
                <td className="mono">{e.serials.length}</td>
                <td className="mono">{e.serials.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="rct-viz-note">Worth a quick check — a spare or unreturned laptop that should probably be recovered.</p>
    </div>
  );
}

export function AnalyticsSection() {
  const [analytics, setAnalytics] = useState(null);
  const [summary, setSummary] = useState(null);
  const [audit, setAudit] = useState(null);
  const [assetCounts, setAssetCounts] = useState(null);
  const [multiLaptopHolders, setMultiLaptopHolders] = useState(null);

  function reload() {
    return Promise.all([
      DashboardApi.analytics().then(setAnalytics),
      DashboardApi.summary().then(setSummary),
      AuditApi.list().then(({ entries }) => setAudit(entries)),
      Promise.all([InfraApi.assets(), SoftwareApi.list(), ComplaintsApi.list(), LaptopRequestsApi.list()]).then(
        ([{ assets }, { requests }, { complaints }, { requests: laptopRequests }]) => {
          const activeAssets = assets.filter((a) => a.status !== 'Delisted');
          setAssetCounts({
            totalAssets: activeAssets.length,
            available: activeAssets.filter((a) => !a.assignedEmployeeId).length,
            allocated: activeAssets.filter((a) => a.assignedEmployeeId).length,
            pendingSoftware: requests.filter((r) => r.status === 'Requested').length,
            pendingCost: complaints.filter((t) => t.status === 'Cost Approval Pending').length,
            laptopRequestsInProgress: laptopRequests.filter((r) => r.status !== 'Completed').length,
            pendingRecovery: assets.filter((a) => a.status === 'Recovery Initiated').length,
          });

          const byEmployee = new Map();
          for (const a of activeAssets) {
            if (a.category !== 'Laptop' || !a.assignedEmployeeId) continue;
            const entry = byEmployee.get(a.assignedEmployeeId) || { employee: a.assignedEmployeeName, serials: [] };
            entry.serials.push(a.serial);
            byEmployee.set(a.assignedEmployeeId, entry);
          }
          setMultiLaptopHolders([...byEmployee.values()].filter((e) => e.serials.length > 1));
        }
      ),
    ]);
  }

  useEffect(() => {
    reload();
  }, []);

  const c = summary?.complaints;
  const activity = summary?.activity || [];
  const statusDist = c
    ? [
        { label: 'Logged / Review', count: c.loggedOrReview, color: 'var(--rct-st-review-fg)' },
        { label: 'Escalated / Repair', count: c.escalated, color: 'var(--rct-st-escalated-fg)' },
        { label: 'Resolved', count: c.resolved, color: 'var(--rct-st-resolved-fg)' },
      ]
    : [];
  const severityDist = c
    ? [
        { label: 'High', count: c.bySeverity?.High || 0, color: 'var(--rct-sev-high-fg)' },
        { label: 'Medium', count: c.bySeverity?.Medium || 0, color: 'var(--rct-sev-med-fg)' },
        { label: 'Low', count: c.bySeverity?.Low || 0, color: 'var(--rct-sev-low-fg)' },
      ]
    : [];

  return (
    <div>
      <div className="rct-view-head" style={{ marginTop: 0, marginBottom: 10 }}>
        <div />
        <RefreshButton onRefresh={reload} title="Refresh analytics" />
      </div>
      {c && (
        <div className="rct-card rct-instrument-strip" style={{ marginBottom: 18 }}>
          <div className="rct-instrument rct-instrument-primary">
            <div className="rct-k-label">Open Complaints</div>
            <div className="rct-k-value large">{c.open}</div>
            <div className={`rct-k-sub ${c.escalated ? 'up' : 'flat'}`}>{c.escalated} escalated to vendor</div>
          </div>
          <div className="rct-instrument">
            <div className="rct-k-label">Resolved</div>
            <div className="rct-k-value">{c.resolved}</div>
            <div className={`rct-k-sub ${c.slaBreached ? 'up' : 'down'}`}>
              {c.slaBreached} SLA breach{c.slaBreached === 1 ? '' : 'es'}
            </div>
          </div>
          {assetCounts && (
            <>
              <div className="rct-instrument">
                <div className="rct-k-label">Total Assets</div>
                <div className="rct-k-value">{assetCounts.totalAssets}</div>
                <div className="rct-k-sub flat">{assetCounts.available} available</div>
              </div>
              <div className="rct-instrument">
                <div className="rct-k-label">Allocated Assets</div>
                <div className="rct-k-value">{assetCounts.allocated}</div>
                <div className="rct-k-sub flat">of {assetCounts.totalAssets} total</div>
              </div>
              <div className="rct-instrument">
                <div className="rct-k-label">Pending Software Approvals</div>
                <div className="rct-k-value">{assetCounts.pendingSoftware}</div>
                <div className="rct-k-sub flat">awaiting a decision</div>
              </div>
              <div className="rct-instrument">
                <div className="rct-k-label">Pending Cost Approvals</div>
                <div className="rct-k-value">{assetCounts.pendingCost}</div>
                <div className="rct-k-sub flat">hardware repair costs</div>
              </div>
              <div className="rct-instrument">
                <div className="rct-k-label">Laptop Requests In Progress</div>
                <div className="rct-k-value">{assetCounts.laptopRequestsInProgress}</div>
                <div className="rct-k-sub flat">not yet completed</div>
              </div>
              <div className="rct-instrument">
                <div className="rct-k-label">Assets Pending Recovery</div>
                <div className="rct-k-value">{assetCounts.pendingRecovery}</div>
                <div className="rct-k-sub flat">recovery initiated, not yet returned</div>
              </div>
            </>
          )}
        </div>
      )}

      {c && (
        <div className="rct-dash-cols" style={{ marginBottom: 18 }}>
          <div className="rct-card rct-panel">
            <h3>Complaint Status Distribution</h3>
            <DistributionBlock title="By status" segments={statusDist} />
            <div className="rct-panel-divider" />
            <DistributionBlock title="By severity" segments={severityDist} />
          </div>
          <div className="rct-card rct-panel">
            <h3>Recent activity</h3>
            <div className="rct-feed">
              {activity.length === 0 && <div className="rct-empty-state">No recent activity.</div>}
              {activity.map((a, i) => (
                <div key={i} className="rct-feed-item">
                  <span className="rct-feed-dot" />
                  <div>
                    <div className="rct-feed-text" dangerouslySetInnerHTML={{ __html: a.text }} />
                    <div className="rct-feed-time">{a.ts.slice(0, 16).replace('T', ' ')}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="rct-dash-cols" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {/* Infrastructure Budget Trend removed per request (was sample/illustrative
            data only, no real historical billing behind it) — kept commented out
            rather than deleted in case it's needed again.
        <BudgetTrendCard />
        */}
        {analytics ? <MonthlyTicketsCard data={analytics.monthlyTickets} /> : null}
        {analytics ? <ClosureTimeCard data={analytics.avgClosureTime} /> : null}
        {analytics ? <RecurringAssetsCard data={analytics.recurringAssets} /> : null}
        {multiLaptopHolders ? <MultiLaptopHoldersCard data={multiLaptopHolders} /> : null}
      </div>

      <div className="rct-card rct-panel" style={{ marginBottom: 18 }}>
        <div className="rct-view-head" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Audit Log</h3>
          <button
            className="rct-btn-ghost"
            disabled={!audit || audit.length === 0}
            onClick={() =>
              downloadCsv(
                `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
                [
                  { key: 'ts', label: 'Timestamp' },
                  { key: 'actorName', label: 'Actor' },
                  { key: 'actorRole', label: 'Role' },
                  { key: 'text', label: 'Event' },
                ],
                audit.map((a) => ({ ...a, text: a.text.replace(/<[^>]+>/g, '') }))
              )
            }
          >
            Export CSV
          </button>
        </div>
        {audit === null ? (
          <p className="rct-hint">Loading…</p>
        ) : audit.length === 0 ? (
          <div className="rct-empty-state">No audit history yet.</div>
        ) : (
          <div className="rct-feed">
            {audit.slice(0, 20).map((a) => (
              <div key={a.id} className="rct-feed-item">
                <span className="rct-feed-dot" />
                <div>
                  <div className="rct-feed-text">
                    {a.actorName && (
                      <>
                        <b>{a.actorName}</b> ({a.actorRole}) &mdash;{' '}
                      </>
                    )}
                    <span dangerouslySetInnerHTML={{ __html: a.text }} />
                  </div>
                  <div className="rct-feed-time">{a.ts.slice(0, 16).replace('T', ' ')}</div>
                </div>
              </div>
            ))}
            {audit.length > 20 && (
              <p className="rct-hint" style={{ marginTop: 8 }}>
                Showing latest 20 of {audit.length} — export CSV for the full history.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
