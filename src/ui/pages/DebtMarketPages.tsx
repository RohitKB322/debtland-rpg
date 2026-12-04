import { useEffect, useState } from 'react';
import { ArrowLeft, Flame, Gavel, Lock, ShieldCheck } from 'lucide-react';
import { cr, formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { AuctionDetail, AuctionRow, PageResult } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import {
  BottomSheet,
  ConfirmSheet,
  EmptyState,
  EntityChip,
  GradeBadge,
  Pagination,
  SkeletonCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function DebtMarketPage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [tab, setTab] = useState<'browse' | 'my_listings' | 'my_bids' | 'results'>('browse');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<AuctionRow> | null>(null);

  const load = async () => {
    const res = await gameBridge.call('getDebtMarketPage', tab, { page, pageSize: 25 });
    setData(res);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, page, summary?.week]);

  const handleCancel = async (listingId: number) => {
    const res = await gameBridge.call('cancelListing', listingId);
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('info', res.result.message ?? 'Cancelled');
      await load();
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Debt Market</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Sealed weekly auctions · Only registered organizations may acquire debt claims
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {(
          [
            ['browse', 'Browse'],
            ['my_listings', 'My Listings'],
            ['my_bids', 'My Bids'],
            ['results', 'Results'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setPage(1);
            }}
            className={`px-3.5 min-h-[38px] rounded-xl text-xs font-medium border cursor-pointer whitespace-nowrap ${
              tab === id
                ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!data ? (
        <SkeletonCard lines={5} />
      ) : data.rows.length === 0 ? (
        <EmptyState
          title="No Auctions Here"
          hint={
            tab === 'my_listings'
              ? 'Select claims in your Portfolio to list them for sale.'
              : 'Advance a week for organizations to post new listings.'
          }
          actionLabel={tab === 'my_listings' ? 'Go to Portfolio' : undefined}
          onAction={() => navigate('/portfolio')}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
          <div className="divide-y divide-[var(--border)]">
            {data.rows.map((a) => (
              <div
                key={a.id}
                onClick={() => navigate(`/auction/${a.id}`)}
                className="p-3.5 hover:bg-[var(--surface-2)]/50 transition space-y-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">
                        Auction #{a.id} · {a.primaryDebtorName}
                      </span>
                      {a.grades.map((g) => (
                        <GradeBadge key={g} grade={g} />
                      ))}
                      {a.isFireSale && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--negative)]/15 text-[var(--negative)] border border-[var(--negative)]/40">
                          <Flame className="w-3 h-3" /> FIRE SALE
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-1 flex-wrap">
                      <span>Seller:</span>
                      <EntityChip label={a.seller.name} route={`/org/${a.seller.id}`} hue={a.seller.colorHue} />
                      <span>· {a.bidCount} sealed bid(s)</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {a.status === 'OPEN' ? (
                      <span className="text-xs font-semibold text-[var(--warning)] tabular-nums">
                        {a.weeksLeft === 0 ? 'Closes this turn' : `${a.weeksLeft}w left`}
                      </span>
                    ) : (
                      <StatusBadge status={a.status} />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                  <div>
                    <div className="text-[var(--text-muted)]">Balance (Face)</div>
                    <div className="font-semibold tabular-nums">{formatShortCR(a.totalBalance)}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Your Valuation</div>
                    <div className="font-semibold tabular-nums text-[var(--accent)]">
                      {formatShortCR(a.playerValuation)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">
                      {a.status === 'SOLD' ? 'Final Price' : 'Reserve'}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatShortCR(a.status === 'SOLD' && a.finalPrice ? a.finalPrice : a.reserve)}
                    </div>
                  </div>
                </div>

                {a.playerBidAmount !== undefined && (
                  <div className="text-xs text-[var(--accent)] font-medium">
                    Your sealed bid: {formatCR(a.playerBidAmount, false)}
                  </div>
                )}

                {tab === 'my_listings' && a.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancel(a.id);
                    }}
                    className="px-3 min-h-[32px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs cursor-pointer"
                  >
                    Cancel Listing
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="px-3 border-t border-[var(--border)]">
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

export function AuctionDetailPage({ listingId }: { listingId: number }) {
  const summary = useAppStore((s) => s.summary);
  const goBack = useAppStore((s) => s.goBack);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [auction, setAuction] = useState<AuctionDetail | null>(null);
  const [bidSheetOpen, setBidSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [bidCr, setBidCr] = useState(0);

  const load = async () => {
    const res = await gameBridge.call('getAuctionDetail', listingId);
    setAuction(res);
    if (res) {
      const suggested = Math.max(res.reserve, Math.round(res.playerValuation * 0.96));
      setBidCr(Math.round(suggested / 100));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId, summary?.week]);

  if (!auction) return <SkeletonCard lines={6} />;

  const handleSubmitBid = async () => {
    const res = await gameBridge.call('placeBid', auction.id, cr(bidCr));
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Bid placed');
      setBidSheetOpen(false);
      await load();
    } else {
      pushToast('error', res.result.error ?? 'Bid rejected');
    }
  };

  const marketRef = Math.round((auction.totalBalance * auction.marketIndexPct) / 100);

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
              <h1 className="text-xl font-bold">Auction #{auction.id}</h1>
              {auction.isFireSale && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--negative)]/15 text-[var(--negative)]">
                  FIRE SALE
                </span>
              )}
              <StatusBadge status={auction.status} />
            </div>
            <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-1">
              <span>Seller:</span>
              <EntityChip label={auction.seller.name} route={`/org/${auction.seller.id}`} hue={auction.seller.colorHue} />
              <span>· {auction.claimCount} claim(s) · Face {formatCR(auction.totalBalance, false)}</span>
            </div>
          </div>
        </div>

        {auction.status === 'OPEN' && (
          <button
            type="button"
            disabled={!auction.playerCanBid}
            onClick={() => setBidSheetOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl font-semibold text-xs disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <Gavel className="w-4 h-4" />
            <span>{auction.playerBidAmount ? 'Update Bid' : 'Place Sealed Bid'}</span>
          </button>
        )}
      </div>

      {auction.ineligibleReason && auction.status === 'OPEN' && (
        <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--warning)] p-3 text-xs text-[var(--warning)]">
          {auction.ineligibleReason}
        </div>
      )}

      {/* Valuation comparison card */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <div className="text-[var(--text-muted)]">Your Valuation</div>
          <div className="text-base font-bold tabular-nums text-[var(--accent)] mt-0.5">
            {formatCR(auction.playerValuation, false)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">Market Index ({auction.marketIndexPct}%)</div>
          <div className="text-base font-semibold tabular-nums mt-0.5">
            {formatCR(marketRef, false)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">Minimum Reserve</div>
          <div className="text-base font-semibold tabular-nums mt-0.5">
            {formatCR(auction.reserve, false)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">Sealed Bids</div>
          <div className="text-base font-semibold tabular-nums mt-0.5 flex items-center gap-1">
            <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>{auction.bidCount} (hidden)</span>
          </div>
        </div>
      </div>

      {/* What You Get */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 text-xs flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-[var(--text)]">What winning transfers</div>
          <div className="text-[var(--text-muted)] mt-0.5">
            Claim ownership + direct authority over debtor employment, workplace assignment, wage allocation %, and freedom level. Family members&apos; separate creditors are unaffected.
          </div>
        </div>
      </div>

      {/* Claims in lot */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Included Claim(s)
        </div>
        {auction.claims.map((cl) => (
          <div key={cl.id} className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <EntityChip label={cl.debtorName} route={`/person/${cl.debtorId}`} />
                <GradeBadge grade={cl.grade} />
                <StatusBadge status={cl.status} />
              </div>
              <span className="text-[var(--text-muted)]">Reliability: {cl.reliability}%</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div>
                <div className="text-[var(--text-muted)]">Balance (Face)</div>
                <div className="font-semibold tabular-nums">{formatCR(cl.balance, false)}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Frozen Rate</div>
                <div className="font-semibold tabular-nums">{(cl.rateBp / 100).toFixed(2)}% APR</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Current Workplace</div>
                <div className="font-semibold">{cl.workplaceName}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Your Valuation Band</div>
                <div className="font-semibold tabular-nums text-[var(--accent)]">
                  {formatShortCR(cl.lowBand)} – {formatShortCR(cl.highBand)}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{cl.assumptions}</div>
          </div>
        ))}
      </div>

      <BottomSheet open={bidSheetOpen} onClose={() => setBidSheetOpen(false)} title={`Place Sealed Bid · Auction #${auction.id}`}>
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-2)] p-3 space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Your Valuation:</span>
              <span className="font-semibold text-[var(--accent)] tabular-nums">
                {formatCR(auction.playerValuation, false)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Minimum Reserve:</span>
              <span className="tabular-nums">{formatCR(auction.reserve, false)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Available Cash:</span>
              <span className="tabular-nums">{formatCR(auction.playerCash, false)}</span>
            </div>
          </div>
          <div>
            <label className="block text-[var(--text-muted)] mb-1">Bid Amount (CR)</label>
            <input
              type="number"
              min={Math.ceil(auction.reserve / 100)}
              value={bidCr}
              onChange={(e) => setBidCr(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 min-h-[44px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-base font-semibold tabular-nums"
            />
          </div>
          <div className="flex justify-between text-[var(--text-muted)]">
            <span>Cash Remaining if Won:</span>
            <span className="tabular-nums font-semibold text-[var(--text)]">
              {formatCR(auction.playerCash - cr(bidCr), false)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Review &amp; Submit Bid
          </button>
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleSubmitBid}
        title="Confirm Sealed Bid"
        description={`Place a sealed bid of ${bidCr.toLocaleString()} CR on Auction #${auction.id}.`}
        consequences={[
          'Bids are sealed and resolved at the end of the auction week.',
          'Winning transfers claim ownership + employment control of the debtor(s).',
          'Ensure sufficient cash remains in your account when the auction clears.',
        ]}
        confirmLabel="Submit Sealed Bid"
      />
    </div>
  );
}
