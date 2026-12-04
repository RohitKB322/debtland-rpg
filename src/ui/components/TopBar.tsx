import { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  FastForward,
  MoreVertical,
  Play,
  Search,
} from 'lucide-react';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { DeltaChip } from './Primitives.tsx';

export function TopBar() {
  const summary = useAppStore((s) => s.summary);
  const turnRunning = useAppStore((s) => s.turnRunning);
  const saveStatus = useAppStore((s) => s.saveStatus);
  const settings = useAppStore((s) => s.settings);
  const endWeek = useAppStore((s) => s.endWeek);
  const fastForward = useAppStore((s) => s.fastForward);
  const navigate = useAppStore((s) => s.navigate);
  const setOverlay = useAppStore((s) => s.setOverlay);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [ffMenuOpen, setFfMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOverlay('searchOpen', true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOverlay]);

  const active = summary?.activeOrg;
  const runway = active?.runwayWeeks;
  const cashSeverity =
    runway !== null && runway !== undefined && runway < 4
      ? 'var(--negative)'
      : runway !== null && runway !== undefined && runway < 8
        ? 'var(--warning)'
        : undefined;

  const handleSwitchOrg = async (orgId: number) => {
    setOrgMenuOpen(false);
    const res = await gameBridge.call('switchPlayerOrg', orgId);
    setSummary(res.summary);
    if (res.result.ok) pushToast('info', res.result.message ?? 'Switched organization');
  };

  return (
    <header
      className="fixed top-0 inset-x-0 z-40 h-14 pt-safe border-b border-[var(--border)] backdrop-blur-md"
      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 88%, transparent)' }}
    >
      <div className="h-full max-w-[1440px] mx-auto px-2 sm:px-4 flex items-center justify-between gap-1 sm:gap-3">
        {/* Left: Org switcher (desktop) + Balance + Date */}
        <div className="relative flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setOrgMenuOpen((o) => !o)}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium hover:border-[var(--accent)] transition max-w-[190px] cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate">{active?.name ?? 'DEBTLAND'}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          </button>

          {orgMenuOpen && summary && (
            <div
              className="absolute top-11 left-0 w-60 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] shadow-xl p-1.5 z-50"
              onMouseLeave={() => setOrgMenuOpen(false)}
            >
              {summary.ownedOrgs.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => handleSwitchOrg(o.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                    o.id === active?.id ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'hover:bg-[var(--surface)]'
                  }`}
                >
                  <span className="truncate">{o.name}</span>
                  <span className="tabular-nums text-[var(--text-muted)]">{formatShortCR(o.cash)}</span>
                </button>
              ))}
              <div className="border-t border-[var(--border)] my-1" />
              <button
                type="button"
                onClick={() => {
                  setOrgMenuOpen(false);
                  if (active) navigate(`/my-business/${active.id}`);
                }}
                className="w-full text-left px-3 py-2 rounded-lg text-xs text-[var(--accent)] hover:bg-[var(--surface)] cursor-pointer"
              >
                Open My Business →
              </button>
            </div>
          )}

          {/* Balance chip */}
          <button
            type="button"
            onClick={() => setOverlay('financeSheetOpen', true)}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 h-8 sm:h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--accent)] transition cursor-pointer shrink-0"
            title="Cash balance — tap for Finance quick sheet"
          >
            <span
              className="text-xs sm:text-sm font-semibold tabular-nums whitespace-nowrap"
              style={cashSeverity ? { color: cashSeverity } : undefined}
            >
              {active
                ? settings.compactNumbers
                  ? formatCR(active.cash, true)
                  : formatCR(active.cash, false)
                : 'CR —'}
            </span>
            {active && (
              <span className="hidden sm:inline-flex">
                <DeltaChip delta={active.cashDelta} compact />
              </span>
            )}
          </button>

          {/* Date chip */}
          <button
            type="button"
            onClick={() => setOverlay('calendarSheetOpen', true)}
            className="inline-flex items-center gap-1 px-1.5 sm:px-2.5 h-8 sm:h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] sm:text-xs font-medium tabular-nums text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
            title="World Date — tap for Calendar"
          >
            <Calendar className="w-3.5 h-3.5 hidden md:block" />
            <span>{summary?.dateLabel ?? 'Y17 · W01'}</span>
          </button>
        </div>

        {/* Right: End Week + Search + Alerts + Menu */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* End Week Split Button */}
          <div className="relative flex items-center">
            <button
              type="button"
              disabled={turnRunning}
              onClick={endWeek}
              className="inline-flex items-center gap-1 pl-2 sm:pl-3 pr-1.5 sm:pr-2.5 h-8 sm:h-9 rounded-l-xl font-semibold text-xs sm:text-sm transition active:scale-[0.98] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {turnRunning ? (
                <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
              )}
              <span>{turnRunning ? 'Running' : 'End Week'}</span>
            </button>
            <button
              type="button"
              disabled={turnRunning}
              onClick={() => setFfMenuOpen((x) => !x)}
              aria-label="Fast-forward options"
              className="inline-flex items-center justify-center w-6 sm:w-7 h-8 sm:h-9 rounded-r-xl border-l border-black/20 disabled:opacity-60 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {ffMenuOpen && (
              <div
                className="absolute top-11 right-0 w-52 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] shadow-xl p-1.5 z-50 text-xs"
                onMouseLeave={() => setFfMenuOpen(false)}
              >
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold flex items-center gap-1">
                  <FastForward className="w-3 h-3" /> Fast-Forward
                </div>
                {[
                  { label: '4 weeks (1 month)', w: 4, stop: false },
                  { label: '13 weeks (1 quarter)', w: 13, stop: false },
                  { label: '52 weeks (1 year)', w: 52, stop: false },
                  { label: 'Until notable event', w: 52, stop: true },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      setFfMenuOpen(false);
                      fastForward(opt.w, opt.stop);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--surface)] cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOverlay('searchOpen', true)}
            aria-label="Global Search"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setOverlay('alertsOpen', true)}
            aria-label="Alerts"
            className="relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {(summary?.unreadAlertsCount ?? 0) > 0 && (
              <span
                className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums"
                style={{ backgroundColor: 'var(--negative)', color: '#fff' }}
              >
                {summary!.unreadAlertsCount > 99 ? '99+' : summary!.unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setOverlay('menuOpen', true)}
            aria-label="Menu"
            className="relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
            <span
              className={`absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full ${
                saveStatus === 'saving' ? 'animate-pulse' : ''
              }`}
              style={{
                backgroundColor:
                  saveStatus === 'error'
                    ? 'var(--negative)'
                    : saveStatus === 'saving'
                      ? 'var(--warning)'
                      : 'var(--text-muted)',
              }}
              title={`Save status: ${saveStatus}`}
            />
          </button>
        </div>
      </div>

      {/* Turn-in-progress thin progress bar */}
      {turnRunning && (
        <div className="h-0.5 w-full bg-[var(--surface-2)] overflow-hidden">
          <div
            className="h-full w-1/2 animate-pulse"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </div>
      )}
    </header>
  );
}
