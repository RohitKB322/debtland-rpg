import { useEffect, useState } from 'react';
import { ArrowLeft, HeartHandshake, Scale } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import type {
  CommunityDetail,
  CommunityRow,
  PageResult,
  ShareMarketView,
} from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { OrgLogo } from '../components/AvatarsAndLogos.tsx';
import { LineChart } from '../components/Charts.tsx';
import {
  BottomSheet,
  DeltaChip,
  EntityChip,
  GradeBadge,
  SkeletonCard,
  StatCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function CommunitiesPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const [data, setData] = useState<PageResult<CommunityRow> | null>(null);

  useEffect(() => {
    gameBridge.call('getCommunitiesPage', { page: 1, pageSize: 50 }).then(setData);
  }, [summary?.week]);

  if (!data) return <SkeletonCard lines={4} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Community Organizations</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Cooperatives &amp; mutual-aid groups pooling savings (≥ 20 members + starting fund to buy debt)
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.rows.map((c) => {
          const memPct = Math.min(100, Math.round((c.memberCount / c.minMembers) * 100));
          const fundPct = Math.min(100, Math.round((c.fundTotal / Math.max(1, c.minFund)) * 100));
          return (
            <div
              key={c.orgId}
              onClick={() => navigate(`/community/${c.orgId}`)}
              className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] p-4 space-y-3 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <OrgLogo
                    orgId={c.orgId}
                    name={c.name}
                    kind="community"
                    hue={145}
                    size="sm"
                  />
                  <div>
                    <div className="font-semibold text-sm">{c.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">{c.districtName}</div>
                  </div>
                </div>
                <StatusBadge status={c.status} />
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-muted)]">Members</span>
                    <span className="tabular-nums font-medium">{c.memberCount} / {c.minMembers}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${memPct}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-muted)]">Starting Fund</span>
                    <span className="tabular-nums font-medium">{formatShortCR(c.fundTotal)} / {formatShortCR(c.minFund)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div className="h-full rounded-full bg-[var(--positive)]" style={{ width: `${fundPct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex justify-between text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                <span>Claims held: <strong className="text-[var(--text)]">{c.claimsHeldCount}</strong></span>
                <span>Harshness: <strong className="text-[var(--text)]">{Math.round((c.harshness / 255) * 100)}%</strong></span>
                <span>Trust: <strong className="text-[var(--text)]">{Math.round((c.trust / 255) * 100)}%</strong></span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CommunityDetailPage({ orgId }: { orgId: number }) {
  const summary = useAppStore((s) => s.summary);
  const goBack = useAppStore((s) => s.goBack);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [comm, setComm] = useState<CommunityDetail | null>(null);
  const [grantCr, setGrantCr] = useState(10_000);
  const [grantOpen, setGrantOpen] = useState(false);

  const load = async () => {
    const res = await gameBridge.call('getCommunityDetail', orgId);
    setComm(res);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, summary?.week]);

  if (!comm) return <SkeletonCard lines={6} />;

  const handleDonate = async () => {
    const res = await gameBridge.call('donateToCommunity', comm.orgId, grantCr);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Grant sent');
      setGrantOpen(false);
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
          <OrgLogo
            orgId={comm.orgId}
            name={comm.name}
            kind="community"
            hue={145}
            size="lg"
          />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold">{comm.name}</h1>
              <StatusBadge status={comm.status} />
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">
              {comm.districtName} · Governance: {comm.governanceModel} · Disputes: {comm.disputes}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setGrantOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl font-semibold text-xs cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <HeartHandshake className="w-4 h-4" /> Fund Grant
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard label="Total Fund" value={formatCR(comm.fundTotal, true)} sub={`Min ${formatShortCR(comm.minFund)}`} />
        <StatCard label="Members" value={`${comm.memberCount} / ${comm.minMembers}`} />
        <StatCard label="Claims Held" value={String(comm.claimsHeldCount)} />
        <StatCard label="Member Trust" value={`${Math.round((comm.trust / 255) * 100)}%`} />
      </div>

      {/* Policy Mirror */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Scale className="w-4 h-4 text-[var(--accent)]" />
          <span>Creditor Policy Mirror</span>
        </div>
        <p className="text-[var(--text-muted)]">
          Communities that acquire debt gain the same employment authority as corporate creditors. Under financial pressure, even cooperatives can harden their terms.
        </p>
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className="rounded-xl bg-[var(--surface-2)] p-2.5">
            <div className="text-[var(--text-muted)]">Wage Allocation</div>
            <div className="font-semibold text-sm tabular-nums">{(comm.policy.defaultAllocationBp / 100).toFixed(0)}%</div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)] p-2.5">
            <div className="text-[var(--text-muted)]">Harshness</div>
            <div className="font-semibold text-sm tabular-nums">{Math.round((comm.policy.harshness / 255) * 100)}%</div>
          </div>
          <div className="rounded-xl bg-[var(--surface-2)] p-2.5">
            <div className="text-[var(--text-muted)]">Debt Buying</div>
            <div className="font-semibold text-sm">{comm.canBuyDebt ? 'Authorized' : 'Pending Threshold'}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
          <h2 className="text-sm font-semibold">Fund &amp; Membership Trend</h2>
          <LineChart
            labels={comm.history.weeks.map((w) => formatWeekShort(w, summary?.baseYear ?? 17))}
            series={[{ name: 'Fund CR', color: 'var(--positive)', values: comm.history.fund }]}
          />
        </div>
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
          <h2 className="text-sm font-semibold">Members ({comm.memberCount})</h2>
          <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border)]">
            {comm.members.map((m) => (
              <div key={m.personId} className="py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <EntityChip label={m.name} route={`/person/${m.personId}`} />
                  <GradeBadge grade={m.grade} />
                </div>
                <span className="tabular-nums text-[var(--text-muted)]">
                  Contrib {formatShortCR(m.contribution)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <BottomSheet open={grantOpen} onClose={() => setGrantOpen(false)} title={`Grant Funds to ${comm.name}`}>
        <div className="space-y-3 text-xs">
          <p className="text-[var(--text-muted)]">
            Grants transfer CR from your active company account directly to the community&apos;s starting/operating fund, helping them meet registration or acquire members&apos; claims.
          </p>
          <input
            type="number"
            min={500}
            value={grantCr}
            onChange={(e) => setGrantCr(Math.max(100, Number(e.target.value) || 100))}
            className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums text-sm"
          />
          <button
            type="button"
            onClick={handleDonate}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Send {grantCr.toLocaleString()} CR Grant
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}

export function SharesMarketPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [tab, setTab] = useState<'shares' | 'goods'>('shares');
  const [data, setData] = useState<ShareMarketView | null>(null);
  const [buyTarget, setBuyTarget] = useState<ShareMarketView['companies'][number] | null>(null);
  const [sharesToBuy, setSharesToBuy] = useState(100);

  const load = async () => {
    const res = await gameBridge.call('getShareMarketView');
    setData(res);
  };

  useEffect(() => {
    load();
  }, [summary?.week]);

  if (!data) return <SkeletonCard lines={5} />;

  const handleBuy = async () => {
    if (!buyTarget) return;
    const res = await gameBridge.call('buyShares', buyTarget.orgId, sharesToBuy);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Shares purchased');
      setBuyTarget(null);
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Purchase failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Public Market</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Dynamic corporate share valuations (Index {data.shareIndex}) &amp; regional goods prices
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('shares')}
            className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
              tab === 'shares' ? 'bg-[var(--surface-2)] text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            Company Shares
          </button>
          <button
            type="button"
            onClick={() => setTab('goods')}
            className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
              tab === 'goods' ? 'bg-[var(--surface-2)] text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            Goods Prices
          </button>
        </div>
      </div>

      {tab === 'shares' ? (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]">
          {data.companies.map((c) => (
            <div key={c.orgId} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <OrgLogo
                    orgId={c.orgId}
                    name={c.name}
                    kind="business"
                    sector={c.sector}
                    hue={c.colorHue}
                    size="sm"
                  />
                  <EntityChip label={c.name} route={`/org/${c.orgId}`} hue={c.colorHue} />
                  {c.isPlayerCompany && (
                    <span className="text-[10px] font-semibold text-[var(--accent)]">YOUR CO.</span>
                  )}
                </div>
                <div className="text-xs text-[var(--text-muted)] tabular-nums">
                  Cap {formatShortCR(c.marketCap)} · Equity Est {formatShortCR(c.equityEstimate)} · You hold {c.playerPct}%
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <div className="text-sm font-semibold tabular-nums">{formatCR(c.sharePrice, false)}</div>
                  <DeltaChip delta={c.changePct} pct={c.changePct} />
                </div>
                {c.isPlayerCompany ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/my-business/${c.orgId}`)}
                    className="px-3 min-h-[36px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
                  >
                    Issue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setBuyTarget(c);
                      setSharesToBuy(100);
                    }}
                    className="px-3 min-h-[36px] rounded-xl text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    Buy
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-2)] text-[var(--text-muted)] uppercase text-[10px]">
              <tr>
                <th className="p-3">Good / Resource</th>
                <th className="p-3">Base</th>
                {data.goodsPrices[0]?.districtPrices.map((d) => (
                  <th key={d.districtId} className="p-3 text-right">{d.districtName.split(' ')[0]}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.goodsPrices.map((gp) => (
                <tr key={gp.good}>
                  <td className="p-3 font-medium">{gp.name}</td>
                  <td className="p-3 tabular-nums text-[var(--text-muted)]">{formatCR(gp.basePrice, false)}</td>
                  {gp.districtPrices.map((dp) => (
                    <td key={dp.districtId} className="p-3 text-right tabular-nums font-semibold">
                      {formatCR(dp.price, false)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BottomSheet
        open={!!buyTarget}
        onClose={() => setBuyTarget(null)}
        title={`Buy Shares · ${buyTarget?.name ?? ''}`}
      >
        {buyTarget && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[var(--surface-2)] p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Price per Share:</span>
                <span className="font-semibold tabular-nums">{formatCR(buyTarget.sharePrice, false)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Open Primary Shares:</span>
                <span className="tabular-nums">{buyTarget.openListingShares.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Current Ownership:</span>
                <span className="tabular-nums">{buyTarget.playerPct}%</span>
              </div>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Shares to Purchase</label>
              <input
                type="number"
                min={10}
                step={10}
                value={sharesToBuy}
                onChange={(e) => setSharesToBuy(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums text-sm"
              />
            </div>
            <div className="flex justify-between font-semibold">
              <span>Total Cost:</span>
              <span className="tabular-nums">{formatCR(sharesToBuy * buyTarget.sharePrice, false)}</span>
            </div>
            <button
              type="button"
              onClick={handleBuy}
              className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Execute Share Purchase
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
