import { useEffect } from 'react';
import { BottomTabBar } from './ui/components/BottomTabBar.tsx';
import { Overlays } from './ui/components/Overlays.tsx';
import { SkeletonCard } from './ui/components/Primitives.tsx';
import { TopBar } from './ui/components/TopBar.tsx';
import { BusinessesPage, MyBusinessPage, OrgDetailPage } from './ui/pages/BusinessPages.tsx';
import { CommunitiesPage, CommunityDetailPage, SharesMarketPage } from './ui/pages/CommunitiesAndSharesPages.tsx';
import { AuctionDetailPage, DebtMarketPage } from './ui/pages/DebtMarketPages.tsx';
import { HomePage } from './ui/pages/HomePage.tsx';
import { PeoplePage } from './ui/pages/PeoplePage.tsx';
import { PersonDetailPage } from './ui/pages/PersonDetailPage.tsx';
import { ClaimDetailPage, PortfolioPage } from './ui/pages/PortfolioAndClaimPages.tsx';
import { DistrictsPage, EventsPage, FinancePage, InsightsPage, SavesPage } from './ui/pages/WorldPages.tsx';
import { useAppStore } from './ui/store/useAppStore.ts';

function RouteView({ route }: { route: string }) {
  const parts = route.split('/').filter(Boolean);
  const head = parts[0] ?? 'home';
  const paramId = parts[1] !== undefined ? Number(parts[1]) : undefined;

  switch (head) {
    case 'home':
      return <HomePage />;
    case 'my-business':
      return <MyBusinessPage orgId={Number.isFinite(paramId) ? paramId : undefined} />;
    case 'portfolio':
      return <PortfolioPage />;
    case 'claim':
      return <ClaimDetailPage claimId={paramId ?? 0} />;
    case 'debt-market':
      return <DebtMarketPage />;
    case 'auction':
      return <AuctionDetailPage listingId={paramId ?? 0} />;
    case 'shares':
      return <SharesMarketPage />;
    case 'businesses':
      return <BusinessesPage />;
    case 'org':
      return <OrgDetailPage orgId={paramId ?? 0} />;
    case 'communities':
      return <CommunitiesPage />;
    case 'community':
      return <CommunityDetailPage orgId={paramId ?? 0} />;
    case 'people':
      return <PeoplePage />;
    case 'person':
      return <PersonDetailPage personId={paramId ?? 0} />;
    case 'finance':
      return <FinancePage />;
    case 'districts':
      return <DistrictsPage />;
    case 'events':
      return <EventsPage />;
    case 'insights':
      return <InsightsPage />;
    case 'saves':
      return <SavesPage />;
    default:
      return <HomePage />;
  }
}

export function App() {
  const init = useAppStore((s) => s.init);
  const initialized = useAppStore((s) => s.initialized);
  const route = useAppStore((s) => s.route);
  const turnRunning = useAppStore((s) => s.turnRunning);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <TopBar />

      <main
        className={`flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 pt-[72px] pb-[84px] transition-opacity ${
          turnRunning ? 'pointer-events-none opacity-80' : ''
        }`}
      >
        {!initialized ? (
          <div className="space-y-4 pt-2">
            <SkeletonCard lines={4} />
            <SkeletonCard lines={4} />
          </div>
        ) : (
          <RouteView route={route} />
        )}
      </main>

      <BottomTabBar />
      <Overlays />
    </div>
  );
}

export default App;
