import type { CreditorPolicy, WorldState } from '../engine/domain/types.ts';
import type { GenerateWorldOptions } from '../engine/gen/worldGenerator.ts';
import type { SaveMeta, SerializedSnapshot } from '../engine/persistence/snapshot.ts';
import type {
  AuctionDetail,
  ClaimDetail,
  CommunityDetail,
  CommunityRow,
  DashboardSummary,
  DistrictOverview,
  FinanceView,
  GlobalSearchResult,
  InsightsView,
  LedgerRow,
  OrgDetail,
  OrgRow,
  PageRequest,
  PageResult,
  PersonDetail,
  PersonRow,
  PortfolioClaimRow,
  AuctionRow,
  ShareMarketView,
} from '../engine/query/types.ts';
import type { CommandResult, WeekTurnResult } from '../engine/simEngine.ts';
import type { Money } from '../engine/core/money.ts';
import type { GoodId } from '../engine/domain/enums.ts';
import type { WorldEvent } from '../engine/domain/types.ts';

export interface EngineRpcMethods {
  initOrResume(opts?: GenerateWorldOptions): Promise<{ summary: DashboardSummary; resumedFrom?: string }>;
  newGame(opts?: GenerateWorldOptions): Promise<DashboardSummary>;
  endWeek(): Promise<{ turn: WeekTurnResult; summary: DashboardSummary }>;
  fastForward(
    weeks: number,
    stopOnNotable: boolean
  ): Promise<{ weeksRun: number; stoppedReason?: string; lastTurn: WeekTurnResult; summary: DashboardSummary }>;

  // Queries (cached per weekStamp)
  getDashboard(): Promise<DashboardSummary>;
  getPeoplePage(req: PageRequest): Promise<PageResult<PersonRow>>;
  getPersonDetail(personId: number): Promise<PersonDetail | null>;
  getPortfolioPage(req: PageRequest): Promise<PageResult<PortfolioClaimRow>>;
  getClaimDetail(claimId: number): Promise<ClaimDetail | null>;
  getDebtMarketPage(
    tab: 'browse' | 'my_listings' | 'my_bids' | 'results',
    req: PageRequest
  ): Promise<PageResult<AuctionRow>>;
  getAuctionDetail(listingId: number): Promise<AuctionDetail | null>;
  getOrgsPage(req: PageRequest): Promise<PageResult<OrgRow>>;
  getOrgDetail(orgId: number): Promise<OrgDetail | null>;
  getAvailableWorkers(search?: string): Promise<PersonRow[]>;
  previewPolicyImpact(
    orgId: number,
    allocationBp: number,
    freedom: number,
    harshness: number
  ): Promise<{
    avgClaimValueBefore: Money;
    avgClaimValueAfter: Money;
    projectedStressDelta: number;
    projectedProductivityDeltaPct: number;
  }>;
  getCommunitiesPage(req: PageRequest): Promise<PageResult<CommunityRow>>;
  getCommunityDetail(orgId: number): Promise<CommunityDetail | null>;
  getShareMarketView(): Promise<ShareMarketView>;
  getFinanceView(): Promise<FinanceView>;
  getLedgerPage(req: PageRequest): Promise<PageResult<LedgerRow>>;
  getDistrictsOverview(): Promise<DistrictOverview[]>;
  getEventsPage(req: PageRequest): Promise<PageResult<WorldEvent>>;
  getInsightsView(): Promise<InsightsView>;
  globalSearch(query: string): Promise<GlobalSearchResult>;

  // Commands
  placeBid(listingId: number, amount: Money): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  listClaimsForSale(
    claimIds: number[],
    mode: 'AUCTION' | 'FIXED_PRICE',
    durationWeeks: number,
    reserve: Money,
    isFireSale: boolean
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  cancelListing(listingId: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  reassignDebtor(
    personId: number,
    workplaceOrgId: number,
    departmentId: number,
    allocationBp?: number,
    freedomLevel?: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  setCreditorPolicy(
    orgId: number,
    patch: Partial<CreditorPolicy>
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  restructureClaim(
    claimId: number,
    forgivenessCr: number,
    newCyclePaymentCr: number,
    newAllocationBp?: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  writeOffClaim(claimId: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  issueNewShares(newShares: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  buyShares(businessId: number, shares: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  donateToCommunity(
    communityOrgId: number,
    amountCr: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  toggleFollowOrg(orgId: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  switchPlayerOrg(orgId: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  markAllEventsRead(): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  setProductionPlan(
    orgId: number,
    outputGood: GoodId,
    intensityBp: number,
    priceMarkupBp: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  hireWorker(
    personId: number,
    orgId: number,
    departmentId: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  moveWorkerDepartment(
    personId: number,
    orgId: number,
    departmentId: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  releaseWorker(personId: number): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  expandDepartment(
    orgId: number,
    departmentId: number,
    addSlots?: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  setDepartmentWage(
    orgId: number,
    departmentId: number,
    newWageCr: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;
  payDownCorporateDebt(
    claimId: number,
    amountCr: number
  ): Promise<{ result: CommandResult; summary: DashboardSummary }>;

  // Persistence
  listSaves(): Promise<SaveMeta[]>;
  saveToSlot(slotId: string, name: string): Promise<SaveMeta>;
  loadSlot(slotId: string): Promise<{ summary: DashboardSummary; usedFallback?: string }>;
  deleteSlot(slotId: string): Promise<SaveMeta[]>;
  exportSnapshot(): Promise<SerializedSnapshot>;
  importSnapshot(snap: SerializedSnapshot): Promise<DashboardSummary>;
}

export type RpcRequest = {
  id: number;
  method: keyof EngineRpcMethods;
  args: unknown[];
};

export type RpcResponse =
  | { kind: 'res'; id: number; ok: true; data: unknown }
  | { kind: 'res'; id: number; ok: false; error: string }
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'saveStatus'; status: 'saving' | 'saved' | 'error' };

export type WorldHolder = { world: WorldState | null };
