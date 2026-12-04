import React, { useEffect, useRef } from 'react';
import {
  Activity,
  Briefcase,
  Building,
  ChevronLeft,
  ChevronRight,
  Factory,
  Gavel,
  HardDrive,
  Inbox,
  LayoutGrid,
  LineChart as LineChartIcon,
  Map as MapIcon,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { activeTabForRoute, type TabId, useAppStore } from '../store/useAppStore.ts';

interface TabMeta {
  id: TabId;
  label: string;
  route: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TAB_CATALOG: Record<TabId, TabMeta> = {
  home: { id: 'home', label: 'Home', route: '/home', icon: LayoutGrid },
  'my-business': { id: 'my-business', label: 'My Biz', route: '/my-business', icon: Building },
  portfolio: { id: 'portfolio', label: 'Portfolio', route: '/portfolio', icon: Briefcase },
  'debt-market': { id: 'debt-market', label: 'Debt Mkt', route: '/debt-market', icon: Gavel },
  shares: { id: 'shares', label: 'Shares', route: '/shares', icon: LineChartIcon },
  businesses: { id: 'businesses', label: 'Businesses', route: '/businesses', icon: Factory },
  communities: { id: 'communities', label: 'Comm', route: '/communities', icon: Users },
  people: { id: 'people', label: 'People', route: '/people', icon: User },
  finance: { id: 'finance', label: 'Finance', route: '/finance', icon: Wallet },
  districts: { id: 'districts', label: 'Districts', route: '/districts', icon: MapIcon },
  events: { id: 'events', label: 'Events', route: '/events', icon: Inbox },
  insights: { id: 'insights', label: 'Insights', route: '/insights', icon: Activity },
  saves: { id: 'saves', label: 'Saves', route: '/saves', icon: HardDrive },
};

export function BottomTabBar() {
  const route = useAppStore((s) => s.route);
  const summary = useAppStore((s) => s.summary);
  const tabOrder = useAppStore((s) => s.settings.tabOrder);
  const navigate = useAppStore((s) => s.navigate);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeTab = activeTabForRoute(route, summary?.activeOrg.id ?? 1);

  useEffect(() => {
    const container = scrollerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-tab-id="${activeTab}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeTab]);

  const scrollByDir = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 220, behavior: 'smooth' });
  };

  const getBadge = (id: TabId): number => {
    if (!summary) return 0;
    if (id === 'events') return summary.tabBadges.events;
    if (id === 'debt-market') return summary.tabBadges.debtMarket;
    if (id === 'portfolio') return summary.tabBadges.portfolio;
    return 0;
  };

  return (
    <nav
      aria-label="Primary sections"
      className="fixed bottom-0 inset-x-0 z-40 h-16 pb-safe border-t border-[var(--border)] backdrop-blur-md"
      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 92%, transparent)' }}
    >
      <div className="h-full max-w-[1440px] mx-auto relative flex items-center">
        <button
          type="button"
          onClick={() => scrollByDir(-1)}
          aria-label="Scroll tabs left"
          className="hidden md:flex items-center justify-center w-8 h-full text-[var(--text-muted)] hover:text-[var(--text)] shrink-0 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {/* Left & Right edge fade gradients */}
        <div className="pointer-events-none absolute left-0 md:left-8 top-0 bottom-0 w-4 bg-gradient-to-r from-[var(--surface)] to-transparent z-10" />
        <div className="pointer-events-none absolute right-0 md:right-8 top-0 bottom-0 w-4 bg-gradient-to-l from-[var(--surface)] to-transparent z-10" />

        <div
          ref={scrollerRef}
          className="flex-1 h-full flex items-center gap-1.5 px-3 overflow-x-auto no-scrollbar snap-x snap-mandatory"
        >
          {tabOrder.map((tabId) => {
            const meta = TAB_CATALOG[tabId];
            if (!meta) return null;
            const Icon = meta.icon;
            const isActive = activeTab === tabId;
            const badge = getBadge(tabId);
            const targetRoute =
              tabId === 'my-business' && summary
                ? `/my-business/${summary.activeOrg.id}`
                : meta.route;

            return (
              <button
                key={tabId}
                data-tab-id={tabId}
                type="button"
                onClick={() => {
                  if (route === targetRoute) {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    navigate(targetRoute);
                  }
                }}
                className={`relative snap-center shrink-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-3 min-w-[64px] sm:min-w-0 h-11 rounded-xl text-[11px] sm:text-xs font-medium transition cursor-pointer ${
                  isActive
                    ? 'font-semibold shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'
                }`}
                style={
                  isActive
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                    : undefined
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{meta.label}</span>
                {badge > 0 && (
                  <span
                    className="absolute top-1 right-1 sm:static min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums"
                    style={{
                      backgroundColor: isActive ? 'rgba(0,0,0,0.25)' : 'var(--negative)',
                      color: '#fff',
                    }}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => scrollByDir(1)}
          aria-label="Scroll tabs right"
          className="hidden md:flex items-center justify-center w-8 h-full text-[var(--text-muted)] hover:text-[var(--text)] shrink-0 cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
}
