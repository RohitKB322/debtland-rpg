import { useEffect, useState } from 'react';
import { ArrowLeft, Bell, BellOff, Plus, Search, UserMinus, UserPlus } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { GoodId } from '../../engine/domain/enums.ts';
import type { OrgDetail, OrgRow, PageResult, PersonRow } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { OrgLogo, PersonAvatar } from '../components/AvatarsAndLogos.tsx';
import { LineChart } from '../components/Charts.tsx';
import {
  BottomSheet,
  ConfirmSheet,
  DeltaChip,
  EntityChip,
  GradeBadge,
  Pagination,
  SkeletonCard,
  StatCard,
} from '../components/Primitives.tsx';

const PRODUCTION_OPTIONS: { good: GoodId; label: string; desc: string }[] = [
  { good: 'bread', label: 'Artisan Bread', desc: 'High volume, steady district household demand' },
  { good: 'packaged_food', label: 'Packaged Food', desc: 'Strong margin, wholesale & household staple' },
  { good: 'flour', label: 'Milled Flour', desc: 'Essential B2B input for bakeries' },
  { good: 'tools', label: 'Industrial Tools', desc: 'High unit price for workshops & trade' },
  { good: 'water', label: 'Purified Water', desc: 'Low input cost, reliable utility demand' },
];

export function MyBusinessPage({ orgId }: { orgId?: number }) {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const targetId = orgId ?? summary?.activeOrg.id ?? 1;
  const [tab, setTab] = useState<'overview' | 'departments' | 'workforce' | 'production' | 'policy' | 'ownership'>('overview');
  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [workforce, setWorkforce] = useState<PageResult<PersonRow> | null>(null);
  const [wfPage, setWfPage] = useState(1);

  // Production Controls state
  const [prodGood, setProdGood] = useState<GoodId>('bread');
  const [intensityPct, setIntensityPct] = useState(100);
  const [markupPct, setMarkupPct] = useState(100);

  // Hire Workers modal
  const [hireOpen, setHireOpen] = useState(false);
  const [hireDeptId, setHireDeptId] = useState(0);
  const [hireSearch, setHireSearch] = useState('');
  const [candidates, setCandidates] = useState<PersonRow[]>([]);

  // Pay Down Liability modal
  const [payDebtTarget, setPayDebtTarget] = useState<OrgDetail['corporateDebts'][number] | null>(null);
  const [payAmountCr, setPayAmountCr] = useState(25_000);

  // Policy Editor state
  const [allocPct, setAllocPct] = useState(40);
  const [freedom, setFreedom] = useState(140);
  const [harshness, setHarshness] = useState(85);
  const [policyPreview, setPolicyPreview] = useState<{
    avgClaimValueBefore: number;
    avgClaimValueAfter: number;
    projectedStressDelta: number;
    projectedProductivityDeltaPct: number;
  } | null>(null);

  // Share Issue modal
  const [issueOpen, setIssueOpen] = useState(false);
  const [newShares, setNewShares] = useState(1500);
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false);

  const loadOrg = async () => {
    const res = await gameBridge.call('getOrgDetail', targetId);
    setOrg(res);
    if (res) {
      setAllocPct(Math.round(res.policy.defaultAllocationBp / 100));
      setFreedom(res.policy.defaultFreedom);
      setHarshness(res.policy.harshness);
      setProdGood(res.recipe?.outputGood ?? 'bread');
      setIntensityPct(Math.round(res.productionIntensityBp / 100));
      setMarkupPct(Math.round(res.priceMarkupBp / 100));
      if (res.departments[0]) setHireDeptId(res.departments[0].id);
    }
  };

  useEffect(() => {
    loadOrg();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, summary?.week]);

  const loadWorkforce = () => {
    gameBridge
      .call('getPeoplePage', { page: wfPage, pageSize: 25, filters: { workplaceOrgId: targetId } })
      .then(setWorkforce);
  };

  useEffect(() => {
    if (tab !== 'workforce') return;
    loadWorkforce();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, wfPage, targetId, summary?.week]);

  useEffect(() => {
    if (!hireOpen) return;
    gameBridge.call('getAvailableWorkers', hireSearch).then(setCandidates);
  }, [hireOpen, hireSearch, summary?.week]);

  useEffect(() => {
    if (tab !== 'policy' || !org) return;
    gameBridge
      .call('previewPolicyImpact', org.id, allocPct * 100, freedom, harshness)
      .then(setPolicyPreview);
  }, [tab, org, allocPct, freedom, harshness]);

  if (!org) return <SkeletonCard lines={6} />;

  const handleSaveProduction = async () => {
    const res = await gameBridge.call(
      'setProductionPlan',
      org.id,
      prodGood,
      intensityPct * 100,
      markupPct * 100
    );
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Production plan updated');
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  const handleHire = async (personId: number) => {
    const res = await gameBridge.call('hireWorker', personId, org.id, hireDeptId);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Worker hired');
      await loadOrg();
      loadWorkforce();
      const nextCand = await gameBridge.call('getAvailableWorkers', hireSearch);
      setCandidates(nextCand);
    } else {
      pushToast('error', res.result.error ?? 'Cannot hire');
    }
  };

  const handleRelease = async (personId: number) => {
    const res = await gameBridge.call('releaseWorker', personId);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('info', res.result.message ?? 'Worker released');
      await loadOrg();
      loadWorkforce();
    } else {
      pushToast('error', res.result.error ?? 'Cannot release');
    }
  };

  const handleMoveDept = async (personId: number, deptId: number) => {
    const res = await gameBridge.call('moveWorkerDepartment', personId, org.id, deptId);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Moved');
      await loadOrg();
      loadWorkforce();
    } else {
      pushToast('error', res.result.error ?? 'Move failed');
    }
  };

  const handleExpandDept = async (deptId: number) => {
    const res = await gameBridge.call('expandDepartment', org.id, deptId, 5);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Expanded');
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Expansion failed');
    }
  };

  const handleWageStep = async (deptId: number, currentWageCenti: number, deltaCr: number) => {
    const nextCr = Math.round(currentWageCenti / 100) + deltaCr;
    const res = await gameBridge.call('setDepartmentWage', org.id, deptId, nextCr);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('info', res.result.message ?? 'Wage updated');
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  const handlePayDebt = async () => {
    if (!payDebtTarget) return;
    const res = await gameBridge.call('payDownCorporateDebt', payDebtTarget.claimId, payAmountCr);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Debt reduced');
      setPayDebtTarget(null);
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Payment failed');
    }
  };

  const handleSavePolicy = async () => {
    const res = await gameBridge.call('setCreditorPolicy', org.id, {
      defaultAllocationBp: allocPct * 100,
      defaultFreedom: freedom,
      harshness,
    });
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Policy updated');
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  const handleIssueShares = async () => {
    const res = await gameBridge.call('issueNewShares', newShares);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Shares issued');
      setIssueOpen(false);
      await loadOrg();
    } else {
      pushToast('error', res.result.error ?? 'Issue failed');
    }
  };

  const reg = org.shareRegister;
  const estIssuePrice = reg ? Math.max(500, Math.round(reg.lastSharePrice * 0.94)) : 1000;
  const estProceeds = newShares * estIssuePrice;
  const currentTotalShares = reg?.totalShares ?? 10000;
  const playerHolding = reg?.holdings.find((h) => h.holderKind === 'org' && h.holderId === org.id);
  const currentOwnPct = playerHolding ? (playerHolding.shares / currentTotalShares) * 100 : 75;
  const dilutedOwnPct = playerHolding ? (playerHolding.shares / (currentTotalShares + newShares)) * 100 : 60;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <OrgLogo
            orgId={org.id}
            name={org.name}
            kind={org.kind}
            sector={org.sector}
            hue={org.colorHue}
            size="lg"
          />
          <div>
            <h1 className="text-lg font-bold">{org.name}</h1>
            <p className="text-xs text-[var(--text-muted)] capitalize">
              {org.sector.replace('_', ' ')} · {org.districtName}
            </p>
          </div>
        </div>
        {summary && summary.ownedOrgs.length > 1 && (
          <select
            aria-label="Switch company"
            value={org.id}
            onChange={(e) => navigate(`/my-business/${e.target.value}`)}
            className="min-h-[38px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
          >
            {summary.ownedOrgs.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Worth Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Equity Value" value={formatCR(org.equityValue, true)} />
        <StatCard label="Cash" value={formatCR(org.cash, true)} />
        <StatCard
          label="Weekly Profit"
          value={formatCR(org.weeklyProfit, true)}
          accent={org.weeklyProfit >= 0 ? 'var(--positive)' : 'var(--negative)'}
        />
        <StatCard label="Workforce" value={String(org.workforceCount)} sub={`${org.controlledDebtorsCount} debt-controlled`} />
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['overview', 'Overview'],
            ['production', 'Production & Pricing'],
            ['departments', 'Departments'],
            ['workforce', 'Workforce'],
            ['policy', 'Creditor Policy'],
            ['ownership', 'Ownership'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`shrink-0 px-3.5 min-h-[38px] rounded-xl text-xs font-medium border cursor-pointer ${
              tab === id
                ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
              <h2 className="text-sm font-semibold">Equity &amp; Cash History</h2>
              <LineChart
                labels={org.history.weeks.map((w) => formatWeekShort(w, summary?.baseYear ?? 17))}
                series={[
                  { name: 'Equity', color: 'var(--accent)', values: org.history.equity },
                  { name: 'Cash', color: 'var(--info)', values: org.history.cash },
                ]}
              />
            </div>
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2.5 text-xs">
              <h2 className="text-sm font-semibold">Weekly P&amp;L Breakdown</h2>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Revenue (Sales + Collections)</span>
                <span className="font-semibold tabular-nums text-[var(--positive)]">{formatCR(org.weeklyRevenue, false)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Payroll</span>
                <span className="tabular-nums">{formatCR(org.weeklyPayroll, false)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Input Purchases</span>
                <span className="tabular-nums">{formatCR(org.weeklyInputCost, false)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Corporate Liabilities</span>
                <span className="tabular-nums text-[var(--warning)]">{formatCR(org.liabilities, false)}</span>
              </div>
              <div className="flex justify-between pt-1 text-sm font-semibold">
                <span>Net Weekly Profit</span>
                <span className="tabular-nums" style={{ color: org.weeklyProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  {formatCR(org.weeklyProfit, false)}
                </span>
              </div>
            </div>
          </div>

          {org.corporateDebts.length > 0 && (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
              <div>
                <h2 className="text-sm font-semibold">Corporate Liabilities (Pay Down to Reduce Drain)</h2>
                <p className="text-[var(--text-muted)]">
                  Use surplus cash to reduce principal and cut weekly interest &amp; debt service.
                </p>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {org.corporateDebts.map((cd) => (
                  <div key={cd.claimId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <EntityChip label={cd.creditor.name} route={`/org/${cd.creditor.id}`} hue={cd.creditor.colorHue} />
                      <div className="text-[var(--text-muted)] tabular-nums">
                        Balance {formatCR(cd.balance, false)} · {(cd.rateBp / 100).toFixed(2)}% APR · {formatShortCR(cd.scheduledWeekly)}/wk
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPayDebtTarget(cd);
                        setPayAmountCr(Math.min(Math.round(org.cash / 100 * 0.5), Math.round(cd.balance / 100)));
                      }}
                      className="px-3.5 min-h-[38px] rounded-xl font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      Pay Down Liability
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'production' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Production Focus &amp; Pricing Strategy</h2>
              <p className="text-[var(--text-muted)]">
                Choose what your workforce produces, throttle output capacity, and tune your selling price vs district market rates.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {PRODUCTION_OPTIONS.map((opt) => (
                <button
                  key={opt.good}
                  type="button"
                  onClick={() => setProdGood(opt.good)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    prodGood === opt.good
                      ? 'border-[var(--accent)] bg-[var(--surface-2)]'
                      : 'border-[var(--border)] bg-[var(--bg)]'
                  }`}
                >
                  <div className="font-semibold text-sm">{opt.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-muted)]">Production Intensity</span>
                  <strong className="tabular-nums">{intensityPct}% of capacity</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={intensityPct}
                  onChange={(e) => setIntensityPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Lower intensity saves input costs during shortages.
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-muted)]">Price Strategy</span>
                  <strong className="tabular-nums">{markupPct}% of market price</strong>
                </div>
                <input
                  type="range"
                  min={85}
                  max={120}
                  step={5}
                  value={markupPct}
                  onChange={(e) => setMarkupPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Discounting (85–95%) captures higher sales volume; 110%+ boosts margin per unit.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveProduction}
              className="px-4 min-h-[42px] rounded-xl font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Apply Production &amp; Price Plan
            </button>
          </div>

          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
            <h2 className="text-sm font-semibold">Current Stock &amp; Inputs</h2>
            {org.inventory.length === 0 ? (
              <div className="text-[var(--text-muted)]">No inventory stocked.</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {org.inventory.map((inv) => (
                  <div key={inv.good} className="rounded-xl bg-[var(--surface-2)] p-2.5 flex justify-between">
                    <span>{inv.name}</span>
                    <strong className="tabular-nums">{inv.qty.toLocaleString()}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'departments' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {org.departments.map((d) => (
            <div key={d.id} className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm">{d.name}</span>
                <span className="tabular-nums font-medium">
                  {d.headcount} / {d.capacity} slots
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((d.headcount / Math.max(1, d.capacity)) * 100))}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Base Wage: <strong className="text-[var(--text)]">{formatCR(d.baseWage, false)}/wk</strong></span>
                <span>Avg Stress: {d.unrestAvg}%</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => handleWageStep(d.id, d.baseWage, -40)}
                  className="px-2.5 min-h-[34px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
                >
                  Wage −40 CR
                </button>
                <button
                  type="button"
                  onClick={() => handleWageStep(d.id, d.baseWage, 40)}
                  className="px-2.5 min-h-[34px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
                >
                  Wage +40 CR
                </button>
                <button
                  type="button"
                  onClick={() => handleExpandDept(d.id)}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-[var(--surface-2)] border border-[var(--accent)]/60 text-[var(--accent)] font-medium cursor-pointer ml-auto"
                >
                  <Plus className="w-3.5 h-3.5" /> +5 Slots (22.5k)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'workforce' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-[var(--text-muted)]">
              Hire free-market workers, reassign staff between departments, or release excess payroll.
            </div>
            <button
              type="button"
              onClick={() => setHireOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <UserPlus className="w-3.5 h-3.5" /> Hire Workers
            </button>
          </div>

          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
            {!workforce ? (
              <SkeletonCard lines={4} />
            ) : (
              <>
                <div className="divide-y divide-[var(--border)]">
                  {workforce.rows.map((w) => (
                    <div
                      key={w.id}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[var(--surface-2)]/40"
                    >
                      <div
                        onClick={() => navigate(`/person/${w.id}`)}
                        className="flex items-center gap-2.5 min-w-0 cursor-pointer"
                      >
                        <PersonAvatar
                          personId={w.id}
                          sex={w.sex}
                          age={w.age}
                          alive={w.alive}
                          stress={w.stress}
                          creditorHue={w.creditor?.colorHue}
                          grade={w.grade}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm flex items-center gap-2">
                            <span className="truncate">{w.name}</span>
                            <GradeBadge grade={w.grade} />
                          </div>
                          <div className="text-[var(--text-muted)]">
                            Eff {Math.round((w.efficiency / 255) * 100)}% · Stress {Math.round((w.stress / 255) * 100)}% · {formatCR(w.weeklyWage, false)}/wk
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {org.departments.length > 1 && (
                          <select
                            aria-label={`Department for ${w.name}`}
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value !== '') {
                                handleMoveDept(w.id, Number(e.target.value));
                                e.target.value = '';
                              }
                            }}
                            className="min-h-[34px] px-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px]"
                          >
                            <option value="">Move Dept…</option>
                            {org.departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} ({d.headcount}/{d.capacity})
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRelease(w.id)}
                          title="Release from post"
                          className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[var(--negative)] cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Release</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-3 border-t border-[var(--border)]">
                  <Pagination
                    page={workforce.page}
                    pageSize={workforce.pageSize}
                    total={workforce.total}
                    weekStamp={workforce.weekStamp}
                    onPageChange={setWfPage}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'policy' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Creditor Policy Editor</h2>
              <p className="text-[var(--text-muted)]">
                Controls wage allocation, freedom, and harshness for debtors you control.
              </p>
            </div>
            <div className="flex gap-1.5">
              {[
                { label: 'Lenient', a: 25, f: 210, h: 45 },
                { label: 'Balanced', a: 40, f: 140, h: 85 },
                { label: 'Extractive', a: 65, f: 55, h: 190 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setAllocPct(p.a);
                    setFreedom(p.f);
                    setHarshness(p.h);
                  }}
                  className="px-2.5 min-h-[32px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between mb-1">
                <span>Wage Allocation to Debt</span>
                <strong className="tabular-nums">{allocPct}% ({100 - allocPct}% permitted)</strong>
              </div>
              <input
                type="range"
                min={10}
                max={80}
                step={5}
                value={allocPct}
                onChange={(e) => setAllocPct(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span>Permitted Freedom</span>
                <strong className="tabular-nums">{Math.round((freedom / 255) * 100)}%</strong>
              </div>
              <input
                type="range"
                min={10}
                max={255}
                value={freedom}
                onChange={(e) => setFreedom(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span>Enforcement Harshness</span>
                <strong className="tabular-nums">{Math.round((harshness / 255) * 100)}%</strong>
              </div>
              <input
                type="range"
                min={10}
                max={255}
                value={harshness}
                onChange={(e) => setHarshness(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
          </div>

          {policyPreview && (
            <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <div className="text-[var(--text-muted)]">Expected Stress Δ</div>
                <div
                  className="font-semibold text-sm tabular-nums"
                  style={{ color: policyPreview.projectedStressDelta > 0 ? 'var(--warning)' : 'var(--positive)' }}
                >
                  {policyPreview.projectedStressDelta >= 0 ? '+' : ''}
                  {policyPreview.projectedStressDelta}%
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Productivity Δ</div>
                <div
                  className="font-semibold text-sm tabular-nums"
                  style={{ color: policyPreview.projectedProductivityDeltaPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {policyPreview.projectedProductivityDeltaPct >= 0 ? '+' : ''}
                  {policyPreview.projectedProductivityDeltaPct}%
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Avg Claim Value Preview</div>
                <div className="font-semibold text-sm tabular-nums text-[var(--accent)]">
                  {formatShortCR(policyPreview.avgClaimValueBefore)} → {formatShortCR(policyPreview.avgClaimValueAfter)}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleSavePolicy}
            className="px-4 min-h-[42px] rounded-xl font-semibold text-xs cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Apply Policy to Portfolio
          </button>
        </div>
      )}

      {tab === 'ownership' && reg && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-semibold">Cap Table &amp; Shares</h2>
              <div className="text-[var(--text-muted)]">
                {reg.totalShares.toLocaleString()} shares @ {formatCR(reg.lastSharePrice, false)} / share
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIssueOpen(true)}
              className="px-3.5 min-h-[38px] rounded-xl font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Issue New Shares
            </button>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {reg.holdings.map((h, i) => (
              <div key={i} className="py-2 flex items-center justify-between">
                <EntityChip label={h.holderName} route={`/org/${h.holderId}`} />
                <div className="tabular-nums">
                  <strong>{h.shares.toLocaleString()}</strong> ({h.pct}%)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hire Workers Sheet */}
      <BottomSheet open={hireOpen} onClose={() => setHireOpen(false)} title="Hire Workers">
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <input
              value={hireSearch}
              onChange={(e) => setHireSearch(e.target.value)}
              placeholder="Search available residents…"
              className="flex-1 min-w-[160px] px-3 min-h-[38px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
            />
            <select
              aria-label="Target department"
              value={hireDeptId}
              onChange={(e) => setHireDeptId(Number(e.target.value))}
              className="min-h-[38px] px-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
            >
              {org.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.headcount}/{d.capacity})
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
            {candidates.length === 0 ? (
              <div className="py-6 text-center text-[var(--text-muted)]">
                No eligible free-market workers found. Acquire claims on the Debt Market to gain debtor workforce!
              </div>
            ) : (
              candidates.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <PersonAvatar personId={c.id} sex={c.sex} age={c.age} grade={c.grade} size="sm" />
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{c.name}</div>
                      <div className="text-[var(--text-muted)]">
                        Skill {Math.round((c.skill / 255) * 100)}% · Eff {Math.round((c.efficiency / 255) * 100)}% · {c.workplace ? 'Employed' : 'Unemployed'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleHire(c.id)}
                    className="px-3 min-h-[34px] rounded-xl font-semibold shrink-0 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    Hire
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Pay Down Corporate Debt Sheet */}
      <BottomSheet
        open={!!payDebtTarget}
        onClose={() => setPayDebtTarget(null)}
        title={`Pay Down Liability · Claim #${payDebtTarget?.claimId ?? ''}`}
      >
        {payDebtTarget && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[var(--surface-2)] p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Outstanding Balance:</span>
                <strong className="tabular-nums">{formatCR(payDebtTarget.balance, false)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Frozen APR:</span>
                <span className="tabular-nums">{(payDebtTarget.rateBp / 100).toFixed(2)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Your Cash:</span>
                <span className="tabular-nums">{formatCR(org.cash, false)}</span>
              </div>
            </div>
            <div className="flex gap-2">
              {[0.25, 0.5, 1.0].map((frac) => (
                <button
                  key={frac}
                  type="button"
                  onClick={() =>
                    setPayAmountCr(
                      Math.min(
                        Math.round(org.cash / 100),
                        Math.round((payDebtTarget.balance / 100) * frac)
                      )
                    )
                  }
                  className="flex-1 min-h-[34px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
                >
                  {frac === 1 ? 'Pay Full' : `${frac * 100}%`}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={100}
              value={payAmountCr}
              onChange={(e) => setPayAmountCr(Math.max(1, Number(e.target.value) || 0))}
              className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums text-sm"
            />
            <button
              type="button"
              onClick={handlePayDebt}
              className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Pay {payAmountCr.toLocaleString()} CR Toward Principal
            </button>
          </div>
        )}
      </BottomSheet>

      <BottomSheet open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue Primary Shares">
        <div className="space-y-3 text-xs">
          <p className="text-[var(--text-muted)]">
            Primary issuance mints new shares sold to institutional investors. Your company receives CR cash directly, while existing ownership percentages are diluted.
          </p>
          <div>
            <label className="block text-[var(--text-muted)] mb-1">New Shares to Issue</label>
            <input
              type="number"
              min={100}
              max={25000}
              step={100}
              value={newShares}
              onChange={(e) => setNewShares(Math.max(100, Number(e.target.value) || 100))}
              className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums text-sm"
            />
          </div>
          <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Estimated Issue Price:</span>
              <span className="tabular-nums">{formatCR(estIssuePrice, false)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Cash Raised:</span>
              <span className="font-semibold text-[var(--positive)] tabular-nums">{formatCR(estProceeds, false)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Dilution (Your Share %):</span>
              <span className="tabular-nums">
                {currentOwnPct.toFixed(1)}% → <strong className="text-[var(--warning)]">{dilutedOwnPct.toFixed(1)}%</strong>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConfirmIssueOpen(true)}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Review Issuance
          </button>
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmIssueOpen}
        onClose={() => setConfirmIssueOpen(false)}
        onConfirm={handleIssueShares}
        title="Confirm Primary Share Issue"
        description={`Issue ${newShares.toLocaleString()} new shares to raise ~${formatCR(estProceeds, false)}.`}
        consequences={[
          `Total shares will rise from ${currentTotalShares.toLocaleString()} to ${(currentTotalShares + newShares).toLocaleString()}.`,
          `Existing shareholder percentages will be diluted proportionally.`,
        ]}
        confirmLabel="Issue Shares"
      />
    </div>
  );
}

export function BusinessesPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [data, setData] = useState<PageResult<OrgRow> | null>(null);

  useEffect(() => {
    gameBridge
      .call('getOrgsPage', { page, pageSize: 25, search, filters: { kind: kindFilter || undefined } })
      .then(setData);
  }, [page, search, kindFilter, summary?.week]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Organizations &amp; Businesses</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Corporations, financial creditors, utilities, and civic authorities
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search organizations…"
            className="w-full pl-9 pr-3 min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm"
          />
        </div>
        <select
          aria-label="Organization kind"
          value={kindFilter}
          onChange={(e) => {
            setKindFilter(e.target.value);
            setPage(1);
          }}
          className="min-h-[40px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
        >
          <option value="">All Kinds</option>
          <option value="business">Business</option>
          <option value="financial">Financial</option>
          <option value="authority">Authority</option>
        </select>
      </div>

      {!data ? (
        <SkeletonCard lines={5} />
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]">
          {data.rows.map((o) => (
            <div
              key={o.id}
              onClick={() => navigate(`/org/${o.id}`)}
              className="p-3.5 hover:bg-[var(--surface-2)]/50 transition flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <OrgLogo
                  orgId={o.id}
                  name={o.name}
                  kind={o.kind}
                  sector={o.sector}
                  hue={o.colorHue}
                  size="md"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold truncate">{o.name}</span>
                    <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)]">
                      {o.kind}
                    </span>
                    {o.isPlayerControlled && (
                      <span className="text-[10px] font-semibold text-[var(--accent)]">YOU</span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {o.districtName} · {o.workforceCount} workers · Debt held {formatShortCR(o.claimsFace)}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-semibold tabular-nums">{formatShortCR(o.equityValue)}</div>
                <DeltaChip delta={o.equityChange13wPct} pct={o.equityChange13wPct} />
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

export function OrgDetailPage({ orgId }: { orgId: number }) {
  const summary = useAppStore((s) => s.summary);
  const goBack = useAppStore((s) => s.goBack);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [tab, setTab] = useState<'overview' | 'financials' | 'relationships' | 'timeline'>('overview');

  const load = async () => {
    const res = await gameBridge.call('getOrgDetail', orgId);
    setOrg(res);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, summary?.week]);

  if (!org) return <SkeletonCard lines={6} />;

  const handleFollow = async () => {
    const res = await gameBridge.call('toggleFollowOrg', org.id);
    setSummary(res.summary);
    pushToast('info', res.result.message ?? 'Updated');
    await load();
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
          <OrgLogo
            orgId={org.id}
            name={org.name}
            kind={org.kind}
            sector={org.sector}
            hue={org.colorHue}
            size="lg"
          />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold">{org.name}</h1>
              <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">
                {org.kind}
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5 capitalize">
              {org.sector.replace('_', ' ')} · {org.districtName}
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          {org.isPlayerControlled && (
            <button
              type="button"
              onClick={() => navigate(`/my-business/${org.id}`)}
              className="px-3 min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Manage Internally
            </button>
          )}
          <button
            type="button"
            onClick={handleFollow}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs cursor-pointer"
          >
            {org.followedByPlayer ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>{org.followedByPlayer ? 'Following' : 'Follow'}</span>
          </button>
        </div>
      </div>

      {/* Adaptive Worth Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Equity Value" value={formatCR(org.equityValue, true)} />
        {org.kind === 'financial' ? (
          <>
            <StatCard
              label="Claims Held (Face)"
              value={formatCR(org.claimsHeldFace, true)}
              sub={`Est ${formatShortCR(org.claimsHeldEst)}`}
            />
            <StatCard label="Default Rate" value={`${org.defaultRatePct}%`} />
            <StatCard label="People Controlled" value={String(org.controlledDebtorsCount)} />
          </>
        ) : (
          <>
            <StatCard label="Cash Reserves" value={formatCR(org.cash, true)} />
            <StatCard label="Weekly Profit" value={formatCR(org.weeklyProfit, true)} />
            <StatCard label="Workforce" value={String(org.workforceCount)} />
          </>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {(['overview', 'financials', 'relationships', 'timeline'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3.5 min-h-[38px] rounded-xl text-xs font-medium capitalize border cursor-pointer ${
              tab === t
                ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
            <h2 className="text-sm font-semibold">Equity Trajectory</h2>
            <LineChart
              labels={org.history.weeks.map((w) => formatWeekShort(w, summary?.baseYear ?? 17))}
              series={[{ name: 'Equity', color: 'var(--accent)', values: org.history.equity }]}
            />
          </div>
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2.5 text-xs">
            <h2 className="text-sm font-semibold">Creditor Policy Posture</h2>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Default Wage Allocation</span>
              <strong>{(org.policy.defaultAllocationBp / 100).toFixed(0)}%</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Permitted Freedom</span>
              <strong>{Math.round((org.policy.defaultFreedom / 255) * 100)}%</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Harshness</span>
              <strong>{Math.round((org.policy.harshness / 255) * 100)}%</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Debt Market Eligibility</span>
              <strong>{org.canBuyDebt ? 'Eligible' : 'Ineligible'}</strong>
            </div>
          </div>
        </div>
      )}

      {tab === 'financials' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
          <h2 className="text-sm font-semibold">Financial Summary</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div><span className="text-[var(--text-muted)]">Weekly Revenue:</span> <div className="font-semibold tabular-nums">{formatCR(org.weeklyRevenue, false)}</div></div>
            <div><span className="text-[var(--text-muted)]">Weekly Expenses:</span> <div className="font-semibold tabular-nums">{formatCR(org.weeklyExpenses, false)}</div></div>
            <div><span className="text-[var(--text-muted)]">Collections:</span> <div className="font-semibold tabular-nums">{formatCR(org.weeklyCollections, false)}</div></div>
          </div>
        </div>
      )}

      {tab === 'relationships' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
          <div>
            <div className="text-[var(--text-muted)] uppercase font-semibold mb-1.5">Allies</div>
            <div className="flex flex-wrap gap-2">
              {org.allies.length ? org.allies.map((a) => <EntityChip key={a.id} label={a.name} route={`/org/${a.id}`} hue={a.colorHue} />) : <span className="text-[var(--text-muted)]">None recorded</span>}
            </div>
          </div>
          <div>
            <div className="text-[var(--text-muted)] uppercase font-semibold mb-1.5">Rivals</div>
            <div className="flex flex-wrap gap-2">
              {org.rivals.length ? org.rivals.map((r) => <EntityChip key={r.id} label={r.name} route={`/org/${r.id}`} hue={r.colorHue} />) : <span className="text-[var(--text-muted)]">None recorded</span>}
            </div>
          </div>
        </div>
      )}

      {tab === 'timeline' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 divide-y divide-[var(--border)] text-xs">
          {org.events.length === 0 ? (
            <div className="text-[var(--text-muted)] py-4 text-center">No recent organization events.</div>
          ) : (
            org.events.map((ev, i) => (
              <div key={i} className="py-2 flex justify-between gap-2">
                <div>
                  <div className="font-semibold">{ev.title}</div>
                  <div className="text-[var(--text-muted)]">{ev.detail}</div>
                </div>
                <span className="text-[var(--text-muted)] tabular-nums shrink-0">W{ev.week}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
