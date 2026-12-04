import { create } from 'zustand';
import type { GenerateWorldOptions } from '../../engine/gen/worldGenerator.ts';
import type { DashboardSummary } from '../../engine/query/types.ts';
import type { WeekTurnResult } from '../../engine/simEngine.ts';
import { gameBridge } from '../../worker/gameBridge.ts';

export type TabId =
  | 'home'
  | 'my-business'
  | 'portfolio'
  | 'debt-market'
  | 'shares'
  | 'businesses'
  | 'communities'
  | 'people'
  | 'finance'
  | 'districts'
  | 'events'
  | 'insights'
  | 'saves';

export const DEFAULT_TAB_ORDER: TabId[] = [
  'home',
  'my-business',
  'portfolio',
  'debt-market',
  'shares',
  'businesses',
  'communities',
  'people',
  'finance',
  'districts',
  'events',
  'insights',
  'saves',
];

export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export interface UiSettings {
  theme: 'dark' | 'light';
  compactNumbers: boolean;
  showWeekSummary: 'always' | 'notable';
  chartRange: '13w' | '52w' | 'all';
  tabOrder: TabId[];
}

function loadSettings(): UiSettings {
  try {
    const raw = localStorage.getItem('debtland_ui_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        theme: parsed.theme === 'light' ? 'light' : 'dark',
        compactNumbers: parsed.compactNumbers ?? true,
        showWeekSummary: parsed.showWeekSummary ?? 'always',
        chartRange: parsed.chartRange ?? '52w',
        tabOrder: Array.isArray(parsed.tabOrder) && parsed.tabOrder.length === DEFAULT_TAB_ORDER.length
          ? parsed.tabOrder
          : DEFAULT_TAB_ORDER,
      };
    }
  } catch {
    // ignore
  }
  return {
    theme: 'dark',
    compactNumbers: true,
    showWeekSummary: 'always',
    chartRange: '52w',
    tabOrder: DEFAULT_TAB_ORDER,
  };
}

function persistSettings(s: UiSettings) {
  try {
    localStorage.setItem('debtland_ui_settings', JSON.stringify(s));
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', s.theme);
  }
}

export function getInitialHashRoute(): string {
  if (typeof window === 'undefined') return '/home';
  const h = window.location.hash.replace(/^#/, '');
  return h && h.startsWith('/') ? h : '/home';
}

export function activeTabForRoute(route: string, activePlayerOrgId: number): TabId {
  if (route.startsWith('/my-business')) return 'my-business';
  if (route.startsWith('/portfolio') || route.startsWith('/claim/')) return 'portfolio';
  if (route.startsWith('/debt-market') || route.startsWith('/auction/')) return 'debt-market';
  if (route.startsWith('/shares')) return 'shares';
  if (route.startsWith('/businesses') || route.startsWith('/org/')) {
    if (route === `/org/${activePlayerOrgId}`) return 'my-business';
    return 'businesses';
  }
  if (route.startsWith('/communities') || route.startsWith('/community/')) return 'communities';
  if (route.startsWith('/people') || route.startsWith('/person/')) return 'people';
  if (route.startsWith('/finance')) return 'finance';
  if (route.startsWith('/districts')) return 'districts';
  if (route.startsWith('/events')) return 'events';
  if (route.startsWith('/insights')) return 'insights';
  if (route.startsWith('/saves')) return 'saves';
  return 'home';
}

interface AppStoreState {
  initialized: boolean;
  initializing: boolean;
  route: string;
  history: string[];
  summary: DashboardSummary | null;
  turnRunning: boolean;
  ffProgress: { done: number; total: number } | null;
  saveStatus: 'saved' | 'saving' | 'error';
  weekSummarySheet: {
    turn: WeekTurnResult;
    stoppedReason?: string;
    weeksRun: number;
  } | null;
  searchOpen: boolean;
  alertsOpen: boolean;
  menuOpen: boolean;
  financeSheetOpen: boolean;
  calendarSheetOpen: boolean;
  newGameOpen: boolean;
  toasts: ToastItem[];
  settings: UiSettings;

  init: () => Promise<void>;
  navigate: (path: string) => void;
  goBack: () => void;
  refreshSummary: () => Promise<void>;
  endWeek: () => Promise<void>;
  fastForward: (weeks: number, stopOnNotable: boolean) => Promise<void>;
  startNewGame: (opts: GenerateWorldOptions) => Promise<void>;
  closeWeekSummary: () => void;
  setOverlay: (
    key: 'searchOpen' | 'alertsOpen' | 'menuOpen' | 'financeSheetOpen' | 'calendarSheetOpen' | 'newGameOpen',
    val: boolean
  ) => void;
  pushToast: (kind: ToastItem['kind'], text: string) => void;
  dismissToast: (id: number) => void;
  updateSettings: (patch: Partial<UiSettings>) => void;
  setSummary: (summary: DashboardSummary) => void;
}

let nextToastId = 1;

export const useAppStore = create<AppStoreState>((set, get) => {
  const initialSettings = loadSettings();
  persistSettings(initialSettings);

  return {
    initialized: false,
    initializing: false,
    route: getInitialHashRoute(),
    history: [getInitialHashRoute()],
    summary: null,
    turnRunning: false,
    ffProgress: null,
    saveStatus: 'saved',
    weekSummarySheet: null,
    searchOpen: false,
    alertsOpen: false,
    menuOpen: false,
    financeSheetOpen: false,
    calendarSheetOpen: false,
    newGameOpen: false,
    toasts: [],
    settings: initialSettings,

    init: async () => {
      if (get().initialized || get().initializing) return;
      set({ initializing: true });

      gameBridge.onProgress((done, total) => set({ ffProgress: { done, total } }));
      gameBridge.onSaveStatus((status) => set({ saveStatus: status }));

      if (typeof window !== 'undefined') {
        window.addEventListener('hashchange', () => {
          const next = getInitialHashRoute();
          if (next !== get().route) {
            set((st) => ({
              route: next,
              history: [...st.history.slice(-24), next],
            }));
          }
        });
      }

      try {
        const res = await gameBridge.call('initOrResume');
        set({
          initialized: true,
          initializing: false,
          summary: res.summary,
        });
        if (res.resumedFrom) {
          get().pushToast('info', `Resumed: ${res.resumedFrom}`);
        }
      } catch (err) {
        set({ initializing: false });
        get().pushToast('error', err instanceof Error ? err.message : 'Failed to load world');
      }
    },

    navigate: (path) => {
      const normalized = path.startsWith('/') ? path : `/${path}`;
      if (typeof window !== 'undefined') {
        window.location.hash = `#${normalized}`;
      }
      set((st) => ({
        route: normalized,
        history: st.route === normalized ? st.history : [...st.history.slice(-24), normalized],
        searchOpen: false,
        alertsOpen: false,
        menuOpen: false,
        financeSheetOpen: false,
        calendarSheetOpen: false,
      }));
    },

    goBack: () => {
      const hist = get().history;
      if (hist.length > 1) {
        const nextHist = hist.slice(0, -1);
        const prev = nextHist[nextHist.length - 1];
        if (typeof window !== 'undefined') {
          window.location.hash = `#${prev}`;
        }
        set({ route: prev, history: nextHist });
      } else {
        get().navigate('/home');
      }
    },

    refreshSummary: async () => {
      const summary = await gameBridge.call('getDashboard');
      set({ summary });
    },

    endWeek: async () => {
      if (get().turnRunning) return;
      set({ turnRunning: true });
      try {
        const { turn, summary } = await gameBridge.call('endWeek');
        const showAlways = get().settings.showWeekSummary === 'always';
        const hasNotable = turn.highlights.some(
          (h) => h.severity === 'critical' || h.severity === 'notable'
        );
        set({
          summary,
          turnRunning: false,
          weekSummarySheet: showAlways || hasNotable ? { turn, weeksRun: 1 } : null,
        });
      } catch (err) {
        set({ turnRunning: false });
        get().pushToast('error', err instanceof Error ? err.message : 'Turn failed');
      }
    },

    fastForward: async (weeks, stopOnNotable) => {
      if (get().turnRunning) return;
      set({ turnRunning: true, ffProgress: { done: 0, total: weeks } });
      try {
        const res = await gameBridge.call('fastForward', weeks, stopOnNotable);
        set({
          summary: res.summary,
          turnRunning: false,
          ffProgress: null,
          weekSummarySheet: {
            turn: res.lastTurn,
            stoppedReason: res.stoppedReason,
            weeksRun: res.weeksRun,
          },
        });
      } catch (err) {
        set({ turnRunning: false, ffProgress: null });
        get().pushToast('error', err instanceof Error ? err.message : 'Fast-forward failed');
      }
    },

    startNewGame: async (opts) => {
      set({ turnRunning: true, newGameOpen: false });
      try {
        const summary = await gameBridge.call('newGame', opts);
        set({ summary, turnRunning: false, weekSummarySheet: null });
        get().navigate('/home');
        get().pushToast('success', `Started new world (${opts.initialPopulation ?? 540} residents).`);
      } catch (err) {
        set({ turnRunning: false });
        get().pushToast('error', err instanceof Error ? err.message : 'Failed to start game');
      }
    },

    closeWeekSummary: () => set({ weekSummarySheet: null }),

    setOverlay: (key, val) => set({ [key]: val } as Partial<AppStoreState>),

    pushToast: (kind, text) => {
      const id = nextToastId++;
      set((st) => ({ toasts: [...st.toasts.slice(-3), { id, kind, text }] }));
      setTimeout(() => get().dismissToast(id), 3600);
    },

    dismissToast: (id) =>
      set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),

    updateSettings: (patch) => {
      const merged = { ...get().settings, ...patch };
      persistSettings(merged);
      set({ settings: merged });
    },

    setSummary: (summary) => set({ summary }),
  };
});
