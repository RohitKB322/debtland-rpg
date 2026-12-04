import { useEffect, useState } from 'react';
import { ArrowLeft, Lock, Search, Tag } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { cr, formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { ClaimDetail, PageResult, PortfolioClaimRow } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { LineChart } from '../components/Charts.tsx';
import {
  BottomSheet,
  ConfirmSheet,
  EmptyState,
  EntityChip,
  GradeBadge,
  Pagination,
  SkeletonCard,
  StatCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function PortfolioPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [data, setData] = useState<PageResult<PortfolioClaimRow> | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // 3-step List for Sale wizard state
  const [listWizardOpen, setListWizardOpen] = useState(false);
  const [durationWeeks, setDurationWeeks] = useState(2);
  const [isFireSale, setIsFireSale] = useState(false);
  const [reserveCr, setReserveCr] = useState(10_000);
  const [confirmListOpen, setConfirmListOpen] = useState(false);

  const load = async () => {
    const res = await gameBridge.call('getPortfolioPage', {
      page,
      pageSize,
      search,
      filters: { status: statusFilter || undefined },
    });
    setData(res);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, search, statusFilter, summary?.week]);

  const active = summary?.activeOrg;

  const toggleSelect = (row: PortfolioClaimRow) => {
    if (row.listingId !== undefined || row.inCoolOff) return;
    setSelectedIds((prev) =>
      prev.includes(row.id) ? prev.filter((x) => x !== row.id) : [...prev, row.id]
    );
  };

  const openListWizard = () => {
    if (!data) return;
    const chosen = data.rows.filter((r) => selectedIds.includes(r.id));
    const estSum = chosen.reduce((s, r) => s + r.estValue, 0);
    setReserveCr(Math.max(100, Math.round((estSum / 100) * (isFireSale ? 0.65 : 0.85))));
    setListWizardOpen(true);
  };

  const handleConfirmListing = async () => {
    const res = await gameBridge.call(
      'listClaimsForSale',
      selectedIds,
      'AUCTION',
      durationWeeks,
      cr(reserveCr),
      isFireSale
    );
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Listed on Debt Market');
      setSelectedIds([]);
      setListWizardOpen(false);
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Could not list claims');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Debt Portfolio</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Claims owned by {active?.name} · Balance (face) vs recoverable value
          </p>
        </div>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={openListWizard}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <Tag className="w-3.5 h-3.5" /> List {selectedIds.length} for Sale
          </button>
        )}
      </div>

      {active && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <StatCard label="Active Claims" value={String(active.claimsHeldCount)} />
          <StatCard label="Total Face Value" value={formatCR(active.claimsHeldFace, true)} />
          <StatCard label="Estimated Value" value={formatCR(active.claimsHeldEst, true)} />
          <StatCard
            label="Overdue"
            value={formatCR(active.overdueAmount, true)}
            accent={active.overdueAmount > 0 ? 'var(--warning)' : undefined}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by debtor name…"
            className="w-full pl-9 pr-3 min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm"
          />
        </div>
        <select
          aria-label="Filter status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="min-h-[40px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
        >
          <option value="">All Statuses</option>
          <option value="CURRENT">Current</option>
          <option value="LATE">Late</option>
          <option value="DEFAULT">Default</option>
          <option value="RESTRUCTURED">Restructured</option>
          <option value="WRITTEN_OFF">Written Off</option>
        </select>
      </div>

      {!data ? (
        <SkeletonCard lines={5} />
      ) : data.rows.length === 0 ? (
        <EmptyState
          title="No Claims Match"
          hint="Browse the Debt Market to acquire distressed or performing debt portfolios."
          actionLabel="Browse Debt Market"
          onAction={() => navigate('/debt-market')}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
          <div className="divide-y divide-[var(--border)]">
            {data.rows.map((r) => {
              const checked = selectedIds.includes(r.id);
              const locked = r.listingId !== undefined || r.inCoolOff;
              return (
                <div
                  key={r.id}
                  onClick={() => navigate(`/claim/${r.id}`)}
                  className="p-3.5 hover:bg-[var(--surface-2)]/50 transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(r);
                      }}
                      title={
                        r.listingId !== undefined
                          ? 'Listed on Debt Market'
                          : r.inCoolOff
                            ? 'In 4-week transfer cool-off'
                            : 'Select for listing'
                      }
                      className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 ${
                        checked
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--border)] bg-[var(--surface-2)]'
                      }`}
                    >
                      {locked ? <Lock className="w-3 h-3" /> : checked ? '✓' : ''}
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold truncate">{r.debtorName}</span>
                        <GradeBadge grade={r.grade} />
                        <StatusBadge status={r.status} />
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5">
                        Claim #{r.id} · {(r.rateBp / 100).toFixed(1)}% APR · {r.workplaceName}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold tabular-nums">
                      {formatShortCR(r.balance)}{' '}
                      <span className="text-[10px] text-[var(--text-muted)] font-normal">face</span>
                    </div>
                    <div className="text-xs text-[var(--accent)] tabular-nums">
                      Est {formatShortCR(r.estValue)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="px-3 border-t border-[var(--border)]">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              weekStamp={data.weekStamp}
              onPageChange={setPage}
              onPageSizeChange={(ps) => {
                setPageSize(ps);
                setPage(1);
              }}
            />
          </div>
        </div>
      )}

      <BottomSheet
        open={listWizardOpen}
        onClose={() => setListWizardOpen(false)}
        title={`List ${selectedIds.length} Claim(s) on Debt Market`}
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[var(--text-muted)] mb-1">Auction Duration (Weeks)</label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setDurationWeeks(w)}
                  className={`min-h-[38px] rounded-xl border font-medium cursor-pointer ${
                    durationWeeks === w ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)]'
                  }`}
                >
                  {w}w
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium">Fire Sale Urgency</div>
              <div className="text-[var(--text-muted)]">Lower reserve for faster liquidation</div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !isFireSale;
                setIsFireSale(next);
                setReserveCr((r) => Math.max(100, Math.round(r * (next ? 0.78 : 1.25))));
              }}
              className={`px-3 min-h-[36px] rounded-xl border font-medium cursor-pointer ${
                isFireSale ? 'border-[var(--warning)] text-[var(--warning)]' : 'border-[var(--border)]'
              }`}
            >
              {isFireSale ? 'Fire Sale ON' : 'Standard'}
            </button>
          </div>
          <div>
            <label className="block text-[var(--text-muted)] mb-1">Minimum Reserve (CR)</label>
            <input
              type="number"
              value={reserveCr}
              onChange={(e) => setReserveCr(Math.max(100, Number(e.target.value) || 100))}
              className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setConfirmListOpen(true)}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Review &amp; Confirm Listing
          </button>
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmListOpen}
        onClose={() => setConfirmListOpen(false)}
        onConfirm={handleConfirmListing}
        title="Confirm Debt Market Listing"
        description={`You are listing ${selectedIds.length} claim(s) for ${durationWeeks} week(s) at a minimum reserve of ${reserveCr.toLocaleString()} CR.`}
        consequences={[
          'Listed claims are locked until the auction resolves or is cancelled.',
          'Upon sale, employment control and wage allocation authority transfer immediately to the winning creditor.',
          'A 1.5% Central Registry settlement fee applies to the final sale price.',
        ]}
        confirmLabel="Publish Listing"
      />
    </div>
  );
}

export function ClaimDetailPage({ claimId }: { claimId: number }) {
  const summary = useAppStore((s) => s.summary);
  const goBack = useAppStore((s) => s.goBack);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [restructureOpen, setRestructureOpen] = useState(false);
  const [forgiveCr, setForgiveCr] = useState(0);
  const [cycleCr, setCycleCr] = useState(800);
  const [allocPct, setAllocPct] = useState(35);

  const load = async () => {
    const res = await gameBridge.call('getClaimDetail', claimId);
    setClaim(res);
    if (res) {
      setCycleCr(Math.round(res.scheduledPerCycle / 100));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimId, summary?.week]);

  if (!claim) return <SkeletonCard lines={6} />;

  const handleRestructure = async () => {
    const res = await gameBridge.call('restructureClaim', claim.id, forgiveCr, cycleCr, allocPct * 100);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Restructured');
      setRestructureOpen(false);
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  const handleWriteOff = async () => {
    const res = await gameBridge.call('writeOffClaim', claim.id);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('info', res.result.message ?? 'Written off');
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  const handleQuickList = async () => {
    const reserve = Math.max(cr(100), Math.round(claim.valuation.estimatedValue * 0.85));
    const res = await gameBridge.call('listClaimsForSale', [claim.id], 'AUCTION', 2, reserve, false);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Listed');
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={goBack}
            className="p-2 min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold">Claim #{claim.id}</h1>
              <StatusBadge status={claim.status} />
            </div>
            <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-1 flex-wrap">
              <span>Debtor:</span>
              <EntityChip
                label={claim.debtorName}
                route={claim.debtorKind === 'person' ? `/person/${claim.debtorId}` : `/org/${claim.debtorId}`}
              />
              <span>· Creditor:</span>
              <EntityChip
                label={claim.creditor.name}
                route={`/org/${claim.creditor.id}`}
                hue={claim.creditor.colorHue}
              />
            </div>
          </div>
        </div>

        {claim.isOwnedByPlayer && claim.status !== 'SETTLED' && (
          <div className="flex flex-wrap gap-2">
            {claim.listingId === undefined && !claim.inCoolOff && (
              <button
                type="button"
                onClick={handleQuickList}
                className="px-3 min-h-[38px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
              >
                List for Sale
              </button>
            )}
            {claim.listingId !== undefined && (
              <button
                type="button"
                onClick={() => navigate(`/auction/${claim.listingId}`)}
                className="px-3 min-h-[38px] rounded-xl bg-[var(--surface-2)] border border-[var(--accent)] text-xs font-medium text-[var(--accent)] cursor-pointer"
              >
                View Auction #{claim.listingId}
              </button>
            )}
            <button
              type="button"
              onClick={() => setRestructureOpen(true)}
              className="px-3 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Restructure
            </button>
            {claim.status !== 'WRITTEN_OFF' && (
              <button
                type="button"
                onClick={handleWriteOff}
                className="px-3 min-h-[38px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-muted)] cursor-pointer"
              >
                Write Off
              </button>
            )}
          </div>
        )}
      </div>

      {/* Honest numbers: Balance vs Estimated Value */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Balance (Face)" value={formatCR(claim.balance, false)} />
        <StatCard
          label="Your Est. Value"
          value={formatCR(claim.valuation.estimatedValue, false)}
          sub={`${Math.round(claim.valuation.ratioToBalance * 100)}% of balance`}
          accent="var(--accent)"
        />
        <StatCard
          label="Frozen Rate"
          value={`${(claim.rateBp / 100).toFixed(2)}% APR`}
          sub="Immutable at collapse"
        />
        <StatCard
          label="Overdue"
          value={formatCR(claim.overdue, false)}
          accent={claim.overdue > 0 ? 'var(--warning)' : undefined}
        />
      </div>

      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
        <div className="font-semibold text-sm">Valuation Assumptions</div>
        <div className="text-[var(--text-muted)]">{claim.valuation.assumptions}</div>
        <div className="text-[var(--text-muted)]">
          Band: {formatCR(claim.valuation.lowBand, false)} – {formatCR(claim.valuation.highBand, false)} ·
          Projected payoff: {claim.valuation.projectedPayoffWeeks ? `~${claim.valuation.projectedPayoffWeeks}w` : '> 104w (negative amortization risk)'}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
          <h2 className="text-sm font-semibold">Balance History</h2>
          <LineChart
            labels={claim.balanceHistory.map((b) => formatWeekShort(b.week, summary?.baseYear ?? 17))}
            series={[{ name: 'Balance', color: 'var(--warning)', values: claim.balanceHistory.map((b) => b.balance) }]}
          />
        </div>
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
          <h2 className="text-sm font-semibold">Ownership Chain</h2>
          <div className="divide-y divide-[var(--border)]">
            {claim.ownerHistory.map((oh, idx) => (
              <div key={idx} className="py-2 flex items-center justify-between">
                <EntityChip label={oh.org.name} route={`/org/${oh.org.id}`} hue={oh.org.colorHue} />
                <span className="text-[var(--text-muted)] tabular-nums">
                  From W{oh.fromWeek} · Paid {formatCR(oh.pricePaid, false)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <BottomSheet open={restructureOpen} onClose={() => setRestructureOpen(false)} title={`Restructure Claim #${claim.id}`}>
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-2)] p-3 text-[var(--text-muted)]">
            Frozen interest rate (<strong>{(claim.rateBp / 100).toFixed(2)}% APR</strong>) cannot be modified, per Central Registry rules. You may adjust principal forgiveness, cycle payment, or wage allocation.
          </div>
          <div>
            <label className="block text-[var(--text-muted)] mb-1">Principal Forgiveness (CR)</label>
            <input
              type="number"
              min={0}
              value={forgiveCr}
              onChange={(e) => setForgiveCr(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 min-h-[40px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-muted)] mb-1">New 4-Week Cycle Installment (CR)</label>
            <input
              type="number"
              min={50}
              value={cycleCr}
              onChange={(e) => setCycleCr(Math.max(50, Number(e.target.value) || 50))}
              className="w-full px-3 min-h-[40px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums"
            />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">Wage Allocation</span>
              <span className="font-semibold tabular-nums">{allocPct}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={75}
              step={5}
              value={allocPct}
              onChange={(e) => setAllocPct(Number(e.target.value))}
              className="w-full accent-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={handleRestructure}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Apply Restructuring
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
