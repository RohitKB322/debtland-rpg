import React, { useEffect, useRef, useState } from 'react';
import { Download, Save, Trash2, Upload } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { EventCategory } from '../../engine/domain/enums.ts';
import type { WorldEvent } from '../../engine/domain/types.ts';
import type { SaveMeta, SerializedSnapshot } from '../../engine/persistence/snapshot.ts';
import type {
  DistrictOverview,
  FinanceView,
  InsightsView,
  LedgerRow,
  PageResult,
} from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { DEFAULT_TAB_ORDER, useAppStore } from '../store/useAppStore.ts';
import { LineChart } from '../components/Charts.tsx';
import {
  EntityChip,
  Pagination,
  SkeletonCard,
  StatCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function FinancePage() {
  const summary = useAppStore((s) => s.summary);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);
  const [fin, setFin] = useState<FinanceView | null>(null);
  const [ledger, setLedger] = useState<PageResult<LedgerRow> | null>(null);
  const [page, setPage] = useState(1);

  const loadFin = () => {
    gameBridge.call('getFinanceView').then(setFin);
  };

  useEffect(() => {
    loadFin();
  }, [summary?.week]);

  const handleQuickPay = async (claimId: number, amountCr: number) => {
    const res = await gameBridge.call('payDownCorporateDebt', claimId, amountCr);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Liability paid down');
      loadFin();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  useEffect(() => {
    gameBridge.call('getLedgerPage', { page, pageSize: 25 }).then(setLedger);
  }, [page, summary?.week]);

  if (!fin) return <SkeletonCard lines={6} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Finance &amp; Central Registry Ledger</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Cash runway, 13-week uncertainty forecast, corporate obligations, and traceable CR transactions
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Cash Balance" value={formatCR(fin.cash, true)} />
        <StatCard label="Weekly Revenue" value={formatCR(fin.weeklyRevenue, true)} accent="var(--positive)" />
        <StatCard label="Weekly Expenses" value={formatCR(fin.weeklyExpenses, true)} />
        <StatCard
          label="Cash Runway"
          value={fin.runwayWeeks !== null ? `${fin.runwayWeeks}w` : 'Positive'}
          accent={fin.runwayWeeks !== null && fin.runwayWeeks < 6 ? 'var(--negative)' : 'var(--positive)'}
        />
      </div>

      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
        <h2 className="text-sm font-semibold">13-Week Cash Forecast (with Uncertainty Band)</h2>
        <LineChart
          labels={fin.forecast13w.map((f) => formatWeekShort(f.week, summary?.baseYear ?? 17))}
          series={[{ name: 'Projected Cash', color: 'var(--accent)', values: fin.forecast13w.map((f) => f.projectedCash) }]}
          band={{
            low: fin.forecast13w.map((f) => f.lowBand),
            high: fin.forecast13w.map((f) => f.highBand),
          }}
        />
      </div>

      {fin.corporateDebts.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
          <h2 className="text-sm font-semibold">Corporate Debt Obligations</h2>
          <div className="divide-y divide-[var(--border)]">
            {fin.corporateDebts.map((cd) => (
              <div key={cd.claimId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <EntityChip label={cd.creditor.name} route={`/org/${cd.creditor.id}`} hue={cd.creditor.colorHue} />
                  <StatusBadge status={cd.status} />
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right tabular-nums">
                    <div className="font-semibold">{formatCR(cd.balance, false)}</div>
                    <div className="text-[var(--text-muted)]">
                      {(cd.rateBp / 100).toFixed(2)}% APR · {formatShortCR(cd.scheduledWeekly)}/wk
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQuickPay(cd.claimId, Math.min(25_000, Math.round(cd.balance / 100)))}
                    className="px-2.5 min-h-[34px] rounded-xl font-semibold text-xs cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    Pay 25k
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] text-sm font-semibold">
          Recent CR Transactions
        </div>
        {!ledger ? (
          <SkeletonCard lines={4} />
        ) : (
          <>
            <div className="divide-y divide-[var(--border)] text-xs">
              {ledger.rows.map((tx) => (
                <div key={tx.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {tx.direction === 'in' ? `From ${tx.fromLabel}` : `To ${tx.toLabel}`}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {tx.reason} {tx.note ? `· ${tx.note}` : ''} · W{tx.week}
                    </div>
                  </div>
                  <span
                    className="font-semibold tabular-nums shrink-0"
                    style={{ color: tx.direction === 'in' ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {tx.direction === 'in' ? '+' : '−'}
                    {formatCR(tx.amount, false)}
                  </span>
                </div>
              ))}
            </div>
            <div className="px-3 border-t border-[var(--border)]">
              <Pagination
                page={ledger.page}
                pageSize={ledger.pageSize}
                total={ledger.total}
                weekStamp={ledger.weekStamp}
                onPageChange={setPage}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function DistrictsPage() {
  const summary = useAppStore((s) => s.summary);
  const [districts, setDistricts] = useState<DistrictOverview[]>([]);
  const [overlay, setOverlay] = useState<'debt' | 'wage' | 'prices' | 'unrest' | 'communities'>('debt');
  const [selectedId, setSelectedId] = useState<number>(0);

  useEffect(() => {
    gameBridge.call('getDistrictsOverview').then(setDistricts);
  }, [summary?.week]);

  if (districts.length === 0) return <SkeletonCard lines={5} />;

  const selected = districts[selectedId] ?? districts[0];

  const getOverlayMetric = (d: DistrictOverview) => {
    if (overlay === 'debt') return { val: formatShortCR(d.totalDebt), heat: Math.min(1, d.totalDebt / 2_500_000_00) };
    if (overlay === 'wage') return { val: `${formatShortCR(d.avgWage)}/wk`, heat: Math.min(1, d.avgWage / 90_000) };
    if (overlay === 'prices') return { val: `Idx ${d.priceIndex}`, heat: Math.min(1, (d.priceIndex - 80) / 60) };
    if (overlay === 'unrest') return { val: `${d.unrestLevel}%`, heat: d.unrestLevel / 100 };
    return { val: `${d.communitiesCount} org(s)`, heat: Math.min(1, d.communitiesCount / 3) };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Districts Map</h1>
          <p className="text-xs text-[var(--text-muted)]">Tap a district sector to inspect debt density, wages, prices, and unrest</p>
        </div>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar text-xs">
          {(
            [
              ['debt', 'Debt Density'],
              ['wage', 'Avg Wage'],
              ['prices', 'Prices'],
              ['unrest', 'Unrest'],
              ['communities', 'Communities'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setOverlay(id)}
              className={`px-3 min-h-[34px] rounded-xl border font-medium cursor-pointer whitespace-nowrap ${
                overlay === id ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--surface-2)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4">
          <svg viewBox="0 0 400 330" className="w-full h-auto rounded-xl bg-[var(--bg)] border border-[var(--border)]">
            {/* Transport links */}
            <line x1="110" y1="100" x2="290" y2="100" stroke="var(--border)" strokeWidth="3" strokeDasharray="6 4" />
            <line x1="110" y1="100" x2="200" y2="240" stroke="var(--border)" strokeWidth="3" strokeDasharray="6 4" />
            <line x1="290" y1="100" x2="200" y2="240" stroke="var(--border)" strokeWidth="3" strokeDasharray="6 4" />

            {districts.map((d) => {
              const { val, heat } = getOverlayMetric(d);
              const isSel = d.id === selected.id;
              const fillColor =
                overlay === 'unrest'
                  ? `rgba(248, 113, 113, ${0.15 + heat * 0.45})`
                  : overlay === 'wage' || overlay === 'communities'
                    ? `rgba(52, 211, 153, ${0.15 + heat * 0.45})`
                    : `rgba(45, 212, 191, ${0.15 + heat * 0.45})`;

              return (
                <g
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  className="cursor-pointer"
                >
                  <rect
                    x={d.svgCoords.x}
                    y={d.svgCoords.y}
                    width={d.svgCoords.w}
                    height={d.svgCoords.h}
                    rx={14}
                    fill={fillColor}
                    stroke={isSel ? 'var(--accent)' : 'var(--border)'}
                    strokeWidth={isSel ? 3 : 1.5}
                  />
                  <text
                    x={d.svgCoords.x + 12}
                    y={d.svgCoords.y + 24}
                    fontSize="11"
                    fontWeight="700"
                    fill="var(--text)"
                  >
                    {d.name}
                  </text>
                  <text
                    x={d.svgCoords.x + 12}
                    y={d.svgCoords.y + 42}
                    fontSize="10"
                    fill="var(--text-muted)"
                  >
                    Pop {d.population} · {val}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
          <div>
            <h2 className="text-base font-bold">{selected.name}</h2>
            <p className="text-[var(--text-muted)] mt-0.5">{selected.description}</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <StatCard label="Population" value={String(selected.population)} />
            <StatCard label="Debt Density" value={formatCR(selected.totalDebt, true)} />
            <StatCard label="Avg Wage" value={`${formatCR(selected.avgWage, false)}/wk`} />
            <StatCard label="Unrest" value={`${selected.unrestLevel}%`} accent={selected.unrestLevel > 40 ? 'var(--warning)' : undefined} />
          </div>
          <div>
            <div className="text-[var(--text-muted)] uppercase font-semibold mb-1.5">Key Organizations</div>
            <div className="flex flex-wrap gap-1.5">
              {selected.topOrgs.map((o) => (
                <EntityChip key={o.id} label={o.name} route={`/org/${o.id}`} hue={o.colorHue} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function EventsPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const [category, setCategory] = useState<'all' | EventCategory>('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<WorldEvent> | null>(null);

  useEffect(() => {
    gameBridge
      .call('getEventsPage', { page, pageSize: 25, filters: { category } })
      .then(setData);
  }, [category, page, summary?.week]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">World Events Feed</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Emergent history across debt auctions, inheritance, communities, and markets
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {(['all', 'debt', 'markets', 'family', 'community', 'world'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setCategory(cat);
              setPage(1);
            }}
            className={`px-3 min-h-[36px] rounded-xl border text-xs font-medium capitalize cursor-pointer ${
              category === cat ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--surface-2)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {!data ? (
        <SkeletonCard lines={5} />
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]">
          {data.rows.map((ev) => (
            <div key={ev.id} className="p-3.5 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{ev.title}</span>
                <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                  {formatWeekShort(ev.week, summary?.baseYear ?? 17)}
                </span>
              </div>
              <p className="text-[var(--text-muted)]">{ev.detail}</p>
              <div className="flex gap-2 pt-1 flex-wrap">
                {ev.personId !== undefined && (
                  <button
                    type="button"
                    onClick={() => navigate(`/person/${ev.personId}`)}
                    className="text-[var(--accent)] underline cursor-pointer"
                  >
                    Open Person →
                  </button>
                )}
                {ev.orgId !== undefined && (
                  <button
                    type="button"
                    onClick={() => navigate(`/org/${ev.orgId}`)}
                    className="text-[var(--accent)] underline cursor-pointer"
                  >
                    Open Org →
                  </button>
                )}
                {ev.listingId !== undefined && (
                  <button
                    type="button"
                    onClick={() => navigate(`/auction/${ev.listingId}`)}
                    className="text-[var(--accent)] underline cursor-pointer"
                  >
                    Open Auction →
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="px-3">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              weekStamp={data.weekStamp}
              onPageChange={setPage}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function InsightsPage() {
  const summary = useAppStore((s) => s.summary);
  const [data, setData] = useState<InsightsView | null>(null);

  useEffect(() => {
    gameBridge.call('getInsightsView').then(setData);
  }, [summary?.week]);

  if (!data) return <SkeletonCard lines={5} />;

  const m = data.current;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Systemic Insights</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Tracking wealth concentration, negative amortization, and creditor power across DEBTLAND
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Total Debt Owed" value={formatCR(m.totalDebtBalance, true)} />
        <StatCard label="Debt-to-Money Ratio" value={`${m.debtToMoneyRatio}x`} accent="var(--warning)" />
        <StatCard label="Neg. Amortization" value={`${(m.negAmortShare * 100).toFixed(1)}%`} accent="var(--warning)" />
        <StatCard label="Top Creditor Share" value={`${(m.topCreditorShare * 100).toFixed(1)}%`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
          <h2 className="text-sm font-semibold">Total Debt vs Money Supply</h2>
          <LineChart
            labels={data.history.map((h) => formatWeekShort(h.week, summary?.baseYear ?? 17))}
            series={[
              { name: 'Total Debt', color: 'var(--warning)', values: data.history.map((h) => h.totalDebtBalance) },
              { name: 'Money Supply', color: 'var(--accent)', values: data.history.map((h) => h.totalMoneySupply) },
            ]}
          />
        </div>
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
          <h2 className="text-sm font-semibold">Default Rate &amp; Negative Amortization (%)</h2>
          <LineChart
            labels={data.history.map((h) => formatWeekShort(h.week, summary?.baseYear ?? 17))}
            formatVal={(v) => `${v.toFixed(1)}%`}
            series={[
              { name: 'Neg. Amort %', color: 'var(--warning)', values: data.history.map((h) => h.negAmortShare * 100) },
              { name: 'Default %', color: 'var(--negative)', values: data.history.map((h) => h.defaultRate * 100) },
            ]}
          />
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
        <h2 className="text-sm font-semibold">Creditor Concentration</h2>
        <div className="space-y-2.5">
          {data.creditorShares.map((cs) => (
            <div key={cs.org.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <EntityChip label={cs.org.name} route={`/org/${cs.org.id}`} hue={cs.org.colorHue} />
                <span className="tabular-nums">
                  <strong>{cs.sharePct}%</strong> ({formatShortCR(cs.balance)}) · Harshness {Math.round((cs.harshness / 255) * 100)}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${cs.sharePct}%`, backgroundColor: `hsl(${cs.org.colorHue} 78% 58%)` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SavesPage() {
  const summary = useAppStore((s) => s.summary);
  const setSummary = useAppStore((s) => s.setSummary);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);

  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [slotName, setSlotName] = useState('Manual Save');
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    const list = await gameBridge.call('listSaves');
    setSaves(list);
  };

  useEffect(() => {
    refresh();
  }, [summary?.week]);

  const handleSaveNew = async () => {
    const id = `manual-${Date.now()}`;
    await gameBridge.call('saveToSlot', id, slotName.trim() || 'Manual Save');
    pushToast('success', 'World saved to IndexedDB.');
    await refresh();
  };

  const handleLoad = async (slotId: string) => {
    try {
      const res = await gameBridge.call('loadSlot', slotId);
      setSummary(res.summary);
      pushToast('success', res.usedFallback ?? 'Save loaded.');
      navigate('/home');
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Failed to load save');
    }
  };

  const handleDelete = async (slotId: string) => {
    const next = await gameBridge.call('deleteSlot', slotId);
    setSaves(next);
    pushToast('info', 'Save deleted.');
  };

  const handleExport = async () => {
    const snap = await gameBridge.call('exportSnapshot');
    const blob = new Blob([JSON.stringify(snap)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `debtland-w${snap.meta.week}.debtland.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Exported .debtland snapshot file.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snap = JSON.parse(text) as SerializedSnapshot;
      const nextSummary = await gameBridge.call('importSnapshot', snap);
      setSummary(nextSummary);
      pushToast('success', 'Imported world snapshot.');
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Invalid save file');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Saves &amp; Settings</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Checksummed IndexedDB slots, rolling 3-generation autosaves, and .debtland file export/import
        </p>
      </div>

      {/* Save & Export Bar */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
        <div className="flex flex-wrap gap-2">
          <input
            value={slotName}
            onChange={(e) => setSlotName(e.target.value)}
            placeholder="Save slot name…"
            className="flex-1 min-w-[180px] px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm"
          />
          <button
            type="button"
            onClick={handleSaveNew}
            className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <Save className="w-4 h-4" /> Save World
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export .debtland File
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
          >
            <Upload className="w-4 h-4" /> Import .debtland File
          </button>
          <input ref={fileRef} type="file" accept=".json,.debtland" onChange={handleImport} className="hidden" />
        </div>
      </div>

      {/* Save List */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)] text-xs">
        {saves.length === 0 ? (
          <div className="p-6 text-center text-[var(--text-muted)]">
            No saved slots yet. Autosaves occur every 4 weeks or click Save World above.
          </div>
        ) : (
          saves.map((s) => (
            <div key={s.slotId} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  <span>{s.name}</span>
                  {s.isAutosave && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--surface-2)] text-[var(--text-muted)]">
                      AUTO
                    </span>
                  )}
                </div>
                <div className="text-[var(--text-muted)] tabular-nums mt-0.5">
                  {s.playerOrgName} · W{s.week} · Net Worth {formatCR(s.netWorth, true)} · {s.population} NPCs
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleLoad(s.slotId)}
                  className="px-3 min-h-[36px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--accent)] font-medium cursor-pointer"
                >
                  Load
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(s.slotId)}
                  aria-label="Delete save"
                  className="p-2 min-h-[36px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--negative)] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Tab Order Reset */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 flex items-center justify-between text-xs">
        <div>
          <div className="font-semibold">Bottom Bar Tab Order</div>
          <div className="text-[var(--text-muted)]">Customize display preferences from the top-right Menu ⋮</div>
        </div>
        <button
          type="button"
          onClick={() => {
            updateSettings({ tabOrder: DEFAULT_TAB_ORDER });
            pushToast('info', 'Tab order reset to default.');
          }}
          className="px-3 min-h-[36px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
        >
          Reset Tabs
        </button>
      </div>
    </div>
  );
}
