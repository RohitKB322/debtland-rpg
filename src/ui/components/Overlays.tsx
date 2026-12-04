import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCheck,
  HardDrive,
  Moon,
  PlusCircle,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR } from '../../engine/core/money.ts';
import type { GlobalSearchResult } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { BottomSheet, DeltaChip } from './Primitives.tsx';

export function Overlays() {
  return (
    <>
      <WeekSummaryModal />
      <FastForwardOverlay />
      <GlobalSearchSheet />
      <AlertTraySheet />
      <FinanceQuickSheet />
      <CalendarSheet />
      <MenuSheet />
      <NewGameSheet />
      <ToastContainer />
    </>
  );
}

function WeekSummaryModal() {
  const sheet = useAppStore((s) => s.weekSummarySheet);
  const close = useAppStore((s) => s.closeWeekSummary);
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);

  if (!sheet) return null;
  const { turn, weeksRun, stoppedReason } = sheet;

  return (
    <BottomSheet
      open={!!sheet}
      onClose={close}
      title={
        weeksRun > 1
          ? `Fast-Forward Complete (${weeksRun} weeks)`
          : `Week ${turn.week} Summary`
      }
    >
      {stoppedReason && (
        <div className="rounded-xl p-3 bg-[var(--surface-2)] border border-[var(--warning)] text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" />
          <span>Stopped early: <strong>{stoppedReason}</strong></span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
          <div className="text-[11px] text-[var(--text-muted)] uppercase">Net Worth Δ</div>
          <div className="mt-1 text-base font-semibold">
            <DeltaChip delta={turn.netWorthDelta} compact={false} />
          </div>
        </div>
        <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
          <div className="text-[11px] text-[var(--text-muted)] uppercase">Cash Δ</div>
          <div className="mt-1 text-base font-semibold">
            <DeltaChip delta={turn.cashDelta} compact={false} />
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Highlights
        </div>
        {turn.highlights.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] py-2">
            Routine operations across districts. No major disruptions reported.
          </div>
        ) : (
          turn.highlights.map((ev) => (
            <div
              key={ev.id}
              className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 text-xs space-y-1"
            >
              <div className="font-semibold flex items-center justify-between">
                <span>{ev.title}</span>
                <span className="text-[10px] uppercase text-[var(--text-muted)]">{ev.category}</span>
              </div>
              <p className="text-[var(--text-muted)]">{ev.detail}</p>
            </div>
          ))
        )}
      </div>

      {summary && summary.alerts.length > 0 && (
        <div className="text-xs text-[var(--text-muted)]">
          {summary.alerts.length} item(s) need attention on your dashboard.
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            close();
            navigate('/events');
          }}
          className="flex-1 min-h-[44px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
        >
          Review Events
        </button>
        <button
          type="button"
          onClick={close}
          className="flex-1 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          Continue
        </button>
      </div>
    </BottomSheet>
  );
}

function FastForwardOverlay() {
  const ffProgress = useAppStore((s) => s.ffProgress);
  if (!ffProgress) return null;
  const pct = Math.round((ffProgress.done / Math.max(1, ffProgress.total)) * 100);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3 text-center">
        <div className="text-sm font-semibold">Simulating Economy…</div>
        <div className="h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
          <div
            className="h-full transition-all"
            style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
          />
        </div>
        <div className="text-xs text-[var(--text-muted)] tabular-nums">
          Week {ffProgress.done} of {ffProgress.total} ({pct}%)
        </div>
      </div>
    </div>
  );
}

function GlobalSearchSheet() {
  const open = useAppStore((s) => s.searchOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const navigate = useAppStore((s) => s.navigate);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResult>({
    people: [],
    orgs: [],
    claims: [],
    auctions: [],
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await gameBridge.call('globalSearch', query);
      if (!cancelled) setResults(res);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open]);

  return (
    <BottomSheet open={open} onClose={() => setOverlay('searchOpen', false)} title="Global Search">
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search person, company, #claim, or #auction…"
          className="w-full pl-9 pr-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm outline-none focus:border-[var(--accent)]"
        />
      </div>

      {!query.trim() && (
        <div className="text-xs text-[var(--text-muted)] py-2">
          Tip: Try searching <strong className="text-[var(--text)]">Daniel Mercer</strong>,{' '}
          <strong className="text-[var(--text)]">Meridian</strong>, or <strong className="text-[var(--text)]">#0</strong>.
        </div>
      )}

      {[
        { title: 'People', items: results.people, prefix: '/person/' },
        { title: 'Organizations', items: results.orgs, prefix: '/org/' },
        { title: 'Claims', items: results.claims, prefix: '/claim/' },
        { title: 'Auctions', items: results.auctions, prefix: '/auction/' },
      ].map(
        (group) =>
          group.items.length > 0 && (
            <div key={group.title} className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                {group.title}
              </div>
              {group.items.map((item) => (
                <button
                  key={`${group.title}-${item.id}`}
                  type="button"
                  onClick={() => navigate(`${group.prefix}${item.id}`)}
                  className="w-full text-left px-3 py-2.5 rounded-xl bg-[var(--surface-2)] hover:border-[var(--accent)] border border-[var(--border)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{item.name}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate">{item.sub}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>
              ))}
            </div>
          )
      )}
    </BottomSheet>
  );
}

function AlertTraySheet() {
  const open = useAppStore((s) => s.alertsOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);

  const handleMarkRead = async () => {
    const res = await gameBridge.call('markAllEventsRead');
    setSummary(res.summary);
  };

  return (
    <BottomSheet open={open} onClose={() => setOverlay('alertsOpen', false)} title="Alerts & Action Queue">
      <div className="flex items-center justify-between">
        <span className="text-xs text-[var(--text-muted)]">
          {summary?.alerts.length ?? 0} active action(s) · {summary?.unreadAlertsCount ?? 0} unread events
        </span>
        <button
          type="button"
          onClick={handleMarkRead}
          className="inline-flex items-center gap-1 text-xs text-[var(--accent)] font-medium cursor-pointer"
        >
          <CheckCheck className="w-3.5 h-3.5" /> Mark read
        </button>
      </div>

      <div className="space-y-2">
        {(summary?.alerts ?? []).map((a) => (
          <div
            key={a.id}
            className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      a.priority === 'critical'
                        ? 'var(--negative)'
                        : a.priority === 'decision'
                          ? 'var(--warning)'
                          : 'var(--accent)',
                  }}
                />
                <span className="truncate">{a.title}</span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{a.detail}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate(a.route)}
              className="shrink-0 px-3 min-h-[36px] rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-medium cursor-pointer"
            >
              {a.ctaLabel}
            </button>
          </div>
        ))}
        {(summary?.alerts.length ?? 0) === 0 && (
          <div className="text-xs text-[var(--text-muted)] py-4 text-center">
            No urgent decisions queued right now.
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

function FinanceQuickSheet() {
  const open = useAppStore((s) => s.financeSheetOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);

  const a = summary?.activeOrg;
  return (
    <BottomSheet open={open} onClose={() => setOverlay('financeSheetOpen', false)} title="Finance Quick Sheet">
      {a && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Cash Available</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">{formatCR(a.cash)}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Net Worth</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">{formatCR(a.netWorth)}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Weekly Profit</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {formatCR(a.weeklyProfit)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3 border border-[var(--border)]">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Runway</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {a.runwayWeeks !== null ? `${a.runwayWeeks} weeks` : 'Positive flow'}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('/finance')}
              className="flex-1 min-h-[44px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
            >
              Full Ledger &amp; Forecast
            </button>
            <button
              type="button"
              onClick={() => navigate('/portfolio')}
              className="flex-1 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              List Claims for Sale
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

function CalendarSheet() {
  const open = useAppStore((s) => s.calendarSheetOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);

  return (
    <BottomSheet open={open} onClose={() => setOverlay('calendarSheetOpen', false)} title="World Calendar & Cadence">
      {summary && (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5">
            <div className="text-[var(--text-muted)]">Current Post-Collapse Date</div>
            <div className="text-lg font-semibold mt-0.5 tabular-nums">
              {formatWeekShort(summary.week, summary.baseYear)} · Week #{summary.week}
            </div>
          </div>
          <div className="space-y-1.5 text-[var(--text-muted)]">
            <div>• Every week: Payroll, wage allocation, interest accrual, sealed auction clearing.</div>
            <div>• Every 4 weeks: Dynamic corporate valuations &amp; rolling autosave.</div>
            <div>• Every 13 weeks: Quarterly dividends &amp; regional economic shifts.</div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/debt-market')}
            className="w-full min-h-[44px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] font-medium cursor-pointer"
          >
            View Ending Auctions ({summary.marketSnapshot.endingSoonCount})
          </button>
        </div>
      )}
    </BottomSheet>
  );
}

function MenuSheet() {
  const open = useAppStore((s) => s.menuOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const navigate = useAppStore((s) => s.navigate);
  const summary = useAppStore((s) => s.summary);

  return (
    <BottomSheet open={open} onClose={() => setOverlay('menuOpen', false)} title="DEBTLAND Menu">
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOverlay('searchOpen', true)}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5 text-sm cursor-pointer"
        >
          <Search className="w-4 h-4 text-[var(--accent)]" />
          <span>Global Search (Ctrl+K)</span>
        </button>

        {summary?.activeOrg && (
          <button
            type="button"
            onClick={() => navigate(`/my-business/${summary.activeOrg.id}`)}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5 text-sm cursor-pointer"
          >
            <Building2 className="w-4 h-4 text-[var(--accent)]" />
            <span>My Business: {summary.activeOrg.name}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/saves')}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5 text-sm cursor-pointer"
        >
          <HardDrive className="w-4 h-4 text-[var(--accent)]" />
          <span>Saves &amp; Export / Import</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOverlay('menuOpen', false);
            setOverlay('newGameOpen', true);
          }}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5 text-sm cursor-pointer"
        >
          <PlusCircle className="w-4 h-4 text-[var(--accent)]" />
          <span>New Simulation World…</span>
        </button>

        <div className="pt-2 border-t border-[var(--border)] space-y-2.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
            Display Preferences
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>Theme</span>
            <button
              type="button"
              onClick={() =>
                updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
              }
              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
            >
              {settings.theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{settings.theme === 'dark' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>Number Format</span>
            <button
              type="button"
              onClick={() => updateSettings({ compactNumbers: !settings.compactNumbers })}
              className="px-3 min-h-[38px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
            >
              {settings.compactNumbers ? 'Compact (1.28M)' : 'Full (1,284,300)'}
            </button>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>End-Week Summary Sheet</span>
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  showWeekSummary: settings.showWeekSummary === 'always' ? 'notable' : 'always',
                })
              }
              className="px-3 min-h-[38px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium cursor-pointer"
            >
              {settings.showWeekSummary === 'always' ? 'Always' : 'Notable Only'}
            </button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}

function NewGameSheet() {
  const open = useAppStore((s) => s.newGameOpen);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const startNewGame = useAppStore((s) => s.startNewGame);

  const [companyName, setCompanyName] = useState('Vanguard Supply & Baking');
  const [pop, setPop] = useState(540);
  const [seed, setSeed] = useState(204901);

  return (
    <BottomSheet open={open} onClose={() => setOverlay('newGameOpen', false)} title="New DEBTLAND World">
      <div className="space-y-3 text-sm">
        <div>
          <label className="block text-xs text-[var(--text-muted)] mb-1">Company Name</label>
          <input
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div>
          <label className="block text-xs text-[var(--text-muted)] mb-1">Population Scale</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: '540 NPCs', val: 540 },
              { label: '1,200 NPCs', val: 1200 },
              { label: '3,000 NPCs', val: 3000 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setPop(opt.val)}
                className={`min-h-[40px] rounded-xl border text-xs font-medium cursor-pointer ${
                  pop === opt.val ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--surface-2)]' : 'border-[var(--border)] bg-[var(--surface-2)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-xs text-[var(--text-muted)] mb-1">World Seed</label>
          <div className="flex gap-2">
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 1)}
              className="flex-1 px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] tabular-nums"
            />
            <button
              type="button"
              onClick={() => setSeed(Math.floor(Math.random() * 900000) + 100000)}
              className="px-3 min-h-[42px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs cursor-pointer"
            >
              Random
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            startNewGame({
              playerCompanyName: companyName,
              initialPopulation: pop,
              seed,
            })
          }
          className="w-full min-h-[46px] rounded-xl font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <Sparkles className="w-4 h-4" /> Generate World
        </button>
      </div>
    </BottomSheet>
  );
}

function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 right-3 left-3 sm:left-auto sm:w-80 z-50 space-y-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => dismiss(t.id)}
          className="pointer-events-auto rounded-xl px-3.5 py-2.5 text-xs font-medium shadow-lg border backdrop-blur-md cursor-pointer"
          style={{
            backgroundColor: 'var(--surface-2)',
            borderColor:
              t.kind === 'error'
                ? 'var(--negative)'
                : t.kind === 'success'
                  ? 'var(--positive)'
                  : 'var(--accent)',
          }}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
