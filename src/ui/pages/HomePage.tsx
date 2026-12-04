import { useState } from 'react';
import { ArrowRight, AlertTriangle, Clock, Sparkles } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { OrgLogo, PersonAvatar } from '../components/AvatarsAndLogos.tsx';
import { DonutChart, LineChart, Sparkline } from '../components/Charts.tsx';
import {
  DeltaChip,
  GRADE_COLORS,
  GradeBadge,
  SkeletonCard,
  StatCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function HomePage() {
  const summary = useAppStore((s) => s.summary);
  const settings = useAppStore((s) => s.settings);
  const navigate = useAppStore((s) => s.navigate);
  const [chartRange, setChartRange] = useState<'13w' | '52w' | 'all'>(settings.chartRange);

  if (!summary) {
    return (
      <div className="space-y-4">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={3} />
      </div>
    );
  }

  const a = summary.activeOrg;
  const compact = settings.compactNumbers;
  const fmt = (m: number) => formatCR(m, compact);

  const rawSeries = summary.netWorthSeries;
  const slicedSeries =
    chartRange === '13w'
      ? rawSeries.slice(-13)
      : chartRange === '52w'
        ? rawSeries.slice(-52)
        : rawSeries;

  const flow = summary.weeklyCashFlow;
  const inflowsTotal = flow.salesRevenue + flow.repaymentsReceived + flow.shareProceeds;
  const outflowsTotal = flow.wagesPaid + flow.inputsPaid + flow.debtServicePaid + flow.feesAndTaxes + flow.claimPurchases;

  const nwPct =
    a.netWorth - a.netWorthDelta !== 0
      ? ((a.netWorthDelta / Math.abs(a.netWorth - a.netWorthDelta)) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Row 1: Net Worth Hero + KPI Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                Net Worth · {a.name}
              </div>
              <div className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight mt-1">
                {formatCR(a.netWorth, false)}
              </div>
            </div>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">{summary.dateLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <DeltaChip delta={a.netWorthDelta} compact={false} />
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              ({nwPct >= 0 ? '+' : ''}{nwPct.toFixed(1)}% this week)
            </span>
          </div>
          <Sparkline values={rawSeries.slice(-52).map((p) => p.netWorth)} height={42} />
        </div>

        {/* Swipeable on phone, grid on desktop */}
        <div className="lg:col-span-7 flex lg:grid lg:grid-cols-3 gap-2.5 overflow-x-auto no-scrollbar snap-x pb-1 lg:pb-0">
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Cash"
              value={fmt(a.cash)}
              delta={a.cashDelta}
              onClick={() => navigate('/finance')}
            />
          </div>
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Claims (Face)"
              value={fmt(a.claimsHeldFace)}
              sub={`${a.claimsHeldCount} active claims`}
              onClick={() => navigate('/portfolio')}
            />
          </div>
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Claims (Est. Value)"
              value={fmt(a.claimsHeldEst)}
              sub="Recoverable PV"
              onClick={() => navigate('/portfolio')}
            />
          </div>
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Weekly Profit"
              value={fmt(a.weeklyProfit)}
              accent={a.weeklyProfit >= 0 ? 'var(--positive)' : 'var(--negative)'}
              onClick={() => navigate(`/my-business/${a.id}`)}
            />
          </div>
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Workforce"
              value={String(a.workforceCount)}
              sub="Assigned workers"
              onClick={() => navigate(`/my-business/${a.id}`)}
            />
          </div>
          <div className="min-w-[148px] snap-start flex-1">
            <StatCard
              label="Overdue Exposure"
              value={fmt(a.overdueAmount)}
              accent={a.overdueAmount > 0 ? 'var(--warning)' : undefined}
              sub={`Shares ${formatShortCR(a.shareHoldingsValue)}`}
              onClick={() => navigate('/portfolio')}
            />
          </div>
        </div>
      </div>

      {/* Row 2: Cash & Net Worth Chart + Needs Attention */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Cash &amp; Net Worth</h2>
            <div className="inline-flex rounded-lg bg-[var(--surface-2)] p-0.5 border border-[var(--border)] text-xs">
              {(['13w', '52w', 'all'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setChartRange(r)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    chartRange === r ? 'bg-[var(--surface)] text-[var(--accent)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <LineChart
            labels={slicedSeries.map((p) => formatWeekShort(p.week, summary.baseYear))}
            series={[
              { name: 'Net Worth', color: 'var(--accent)', values: slicedSeries.map((p) => p.netWorth) },
              { name: 'Cash', color: 'var(--info)', values: slicedSeries.map((p) => p.cash) },
            ]}
          />
        </section>

        <section className="lg:col-span-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Needs Your Attention ({summary.alerts.length})
            </h2>
          </div>
          <div className="space-y-2">
            {summary.alerts.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-6 text-center">
                Operations stable. Advance a week or inspect the Debt Market for opportunities.
              </div>
            ) : (
              summary.alerts.map((al) => {
                const Icon =
                  al.priority === 'critical'
                    ? AlertTriangle
                    : al.priority === 'decision'
                      ? Clock
                      : Sparkles;
                const col =
                  al.priority === 'critical'
                    ? 'var(--negative)'
                    : al.priority === 'decision'
                      ? 'var(--warning)'
                      : 'var(--accent)';
                return (
                  <div
                    key={al.id}
                    className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: col }} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{al.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                          {al.detail}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(al.route)}
                      className="shrink-0 px-2.5 min-h-[34px] rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[11px] font-medium hover:border-[var(--accent)] cursor-pointer"
                    >
                      {al.ctaLabel}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Row 3: Cash Flow + Portfolio by Grade + Portfolio by Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Cash Flow This Week</h2>
            <button
              type="button"
              onClick={() => navigate('/finance')}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              Ledger →
            </button>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--positive)] font-medium">Inflows</span>
              <span className="tabular-nums font-semibold">{fmt(inflowsTotal)}</span>
            </div>
            <div className="space-y-1 pl-2 border-l-2 border-[var(--positive)]/40 text-[11px]">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Goods &amp; Input Sales</span>
                <span className="tabular-nums">{fmt(flow.salesRevenue)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Debt Repayments Recv.</span>
                <span className="tabular-nums">{fmt(flow.repaymentsReceived)}</span>
              </div>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-[var(--negative)] font-medium">Outflows</span>
              <span className="tabular-nums font-semibold">{fmt(outflowsTotal)}</span>
            </div>
            <div className="space-y-1 pl-2 border-l-2 border-[var(--negative)]/40 text-[11px]">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Wages Paid</span>
                <span className="tabular-nums">{fmt(flow.wagesPaid)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Inputs &amp; Supplies</span>
                <span className="tabular-nums">{fmt(flow.inputsPaid)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Debt Service &amp; Fees</span>
                <span className="tabular-nums">{fmt(flow.debtServicePaid + flow.feesAndTaxes)}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Debt Portfolio by Grade</h2>
            <button
              type="button"
              onClick={() => navigate('/portfolio')}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              Portfolio →
            </button>
          </div>
          <div className="space-y-2">
            {summary.portfolioByGrade.map((row) => {
              const pct =
                a.claimsHeldFace > 0
                  ? Math.round((row.face / a.claimsHeldFace) * 100)
                  : 0;
              return (
                <div key={row.grade} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <GradeBadge grade={row.grade} />
                      <span className="text-[var(--text-muted)]">{row.count} claims</span>
                    </div>
                    <span className="tabular-nums font-medium">
                      {formatShortCR(row.face)} · Est {formatShortCR(row.est)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: GRADE_COLORS[row.grade] }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <h2 className="text-sm font-semibold">Portfolio Status &amp; Top Exposures</h2>
          <DonutChart
            slices={summary.portfolioByStatus.map((s) => ({
              label: s.status,
              value: s.face,
              color:
                s.status === 'CURRENT'
                  ? 'var(--positive)'
                  : s.status === 'LATE'
                    ? 'var(--warning)'
                    : s.status === 'DEFAULT'
                      ? 'var(--negative)'
                      : 'var(--info)',
              sub: `${s.count} · ${formatShortCR(s.face)}`,
            }))}
          />
          <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
            {summary.topExposures.map((ex) => (
              <button
                key={ex.personId}
                type="button"
                onClick={() => navigate(`/person/${ex.personId}`)}
                className="w-full flex items-center justify-between text-xs py-1 hover:text-[var(--accent)] cursor-pointer"
              >
                <span className="flex items-center gap-2 truncate">
                  <PersonAvatar
                    personId={ex.personId}
                    sex={ex.sex}
                    age={ex.age}
                    grade={ex.grade}
                    size="xs"
                  />
                  <GradeBadge grade={ex.grade} />
                  <span className="truncate">{ex.name}</span>
                </span>
                <span className="tabular-nums text-[var(--text-muted)] shrink-0">
                  {formatShortCR(ex.face)}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Row 4: My Businesses + Markets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">My Businesses</h2>
            <button
              type="button"
              onClick={() => navigate(`/my-business/${a.id}`)}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              Manage →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {summary.ownedOrgs.map((org) => (
              <button
                key={org.id}
                type="button"
                onClick={() => navigate(`/my-business/${org.id}`)}
                className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--accent)] p-3.5 text-left space-y-1.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <OrgLogo
                      orgId={org.id}
                      name={org.name}
                      kind="business"
                      sector="food_processing"
                      hue={172}
                      size="sm"
                    />
                    <span className="text-sm font-semibold truncate">{org.name}</span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </div>
                <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  <span>Equity: {fmt(org.equity)}</span>
                  <span>Cash: {fmt(org.cash)}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Markets Snapshot</h2>
            <button
              type="button"
              onClick={() => navigate('/debt-market')}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              Debt Market →
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-center">
            {(['A', 'B', 'C', 'D', 'E'] as const).map((g) => (
              <div
                key={g}
                className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-2"
              >
                <GradeBadge grade={g} />
                <div className="text-xs font-semibold tabular-nums mt-1">
                  {summary.marketSnapshot.debtPriceIndexByGrade[g]}%
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-1">
            <span>
              Open Auctions: <strong className="text-[var(--text)]">{summary.marketSnapshot.openAuctionsCount}</strong>
            </span>
            <button
              type="button"
              onClick={() => navigate('/shares')}
              className="text-[var(--accent)] cursor-pointer"
            >
              Share Index {summary.marketSnapshot.shareIndex} →
            </button>
          </div>
        </section>
      </div>

      {/* Row 5: World Pulse + Recent Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">World Pulse</h2>
            <button
              type="button"
              onClick={() => navigate('/insights')}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              Insights →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[var(--text-muted)]">Default Rate</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {(summary.worldPulse.defaultRate * 100).toFixed(1)}%
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[var(--text-muted)]">Neg. Amortization</div>
              <div className="text-base font-semibold tabular-nums mt-0.5 text-[var(--warning)]">
                {(summary.worldPulse.negAmortShare * 100).toFixed(1)}%
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[var(--text-muted)]">Wealth Gini</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {summary.worldPulse.giniWealth.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[var(--text-muted)]">Active Communities</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {summary.worldPulse.activeCommunities}
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent Events</h2>
            <button
              type="button"
              onClick={() => navigate('/events')}
              className="text-xs text-[var(--accent)] cursor-pointer"
            >
              All Events →
            </button>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {summary.recentEvents.map((ev) => (
              <div key={ev.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium truncate">{ev.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{ev.detail}</div>
                </div>
                <span className="shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums">
                  W{ev.week}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Unused StatusBadge import guard for clean tree-shaking */}
      <span className="hidden"><StatusBadge status="CURRENT" /></span>
    </div>
  );
}
