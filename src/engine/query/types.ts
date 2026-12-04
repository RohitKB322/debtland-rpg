import type { Money } from '../core/money.ts';
import type {
  AssignmentStatus,
  ClaimStatus,
  CommunityStatus,
  CreditGradeLetter,
  EventCategory,
  GoodId,
  OrgKind,
  ReasonCode,
  Sector,
} from '../domain/enums.ts';
import type { ActionAlert, CreditorPolicy, WorldEvent, WorldMetrics } from '../domain/types.ts';

export interface PageRequest {
  page: number;
  pageSize: 25 | 50 | 100;
  search?: string;
  sortKey?: string;
  sortDir?: 'asc' | 'desc';
  filters?: Record<string, string | number | boolean | undefined>;
}

export interface PageResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  weekStamp: number;
}

export interface OrgSummaryBadge {
  id: number;
  name: string;
  kind: OrgKind;
  sector: Sector;
  colorHue: number;
}

export interface DashboardSummary {
  week: number;
  dateLabel: string;
  baseYear: number;
  activeOrg: {
    id: number;
    name: string;
    cash: Money;
    cashDelta: Money;
    netWorth: Money;
    netWorthDelta: Money;
    weeklyProfit: Money;
    workforceCount: number;
    claimsHeldCount: number;
    claimsHeldFace: Money;
    claimsHeldEst: Money;
    overdueAmount: Money;
    shareHoldingsValue: Money;
    runwayWeeks: number | null;
    canBuyDebt: boolean;
  };
  ownedOrgs: { id: number; name: string; cash: Money; equity: Money }[];
  alerts: ActionAlert[];
  unreadAlertsCount: number;
  tabBadges: {
    events: number;
    debtMarket: number;
    portfolio: number;
  };
  netWorthSeries: { week: number; cash: Money; netWorth: Money }[];
  weeklyCashFlow: {
    salesRevenue: Money;
    repaymentsReceived: Money;
    shareProceeds: Money;
    wagesPaid: Money;
    inputsPaid: Money;
    debtServicePaid: Money;
    feesAndTaxes: Money;
    claimPurchases: Money;
  };
  portfolioByGrade: { grade: CreditGradeLetter; count: number; face: Money; est: Money }[];
  portfolioByStatus: { status: ClaimStatus; count: number; face: Money }[];
  topExposures: {
    personId: number;
    name: string;
    sex: 'M' | 'F';
    age: number;
    grade: CreditGradeLetter;
    face: Money;
    est: Money;
    status: ClaimStatus;
  }[];
  marketSnapshot: {
    openAuctionsCount: number;
    endingSoonCount: number;
    debtPriceIndexByGrade: Record<CreditGradeLetter, number>;
    shareIndex: number;
  };
  worldPulse: WorldMetrics;
  recentEvents: WorldEvent[];
}

export interface PersonRow {
  id: number;
  name: string;
  sex: 'M' | 'F';
  age: number;
  alive: boolean;
  isMinor: boolean;
  districtId: number;
  districtName: string;
  totalDebt: Money;
  creditor: OrgSummaryBadge | null;
  workplace: OrgSummaryBadge | null;
  grade: CreditGradeLetter;
  status: ClaimStatus | 'DEBT_FREE';
  weeklyWage: Money;
  stress: number;
  skill: number;
  efficiency: number;
}

export interface PersonDetail {
  id: number;
  name: string;
  age: number;
  alive: boolean;
  isMinor: boolean;
  sex: 'M' | 'F';
  districtId: number;
  districtName: string;
  formerOccupation: string;
  traits: string[];
  goals: string[];
  health: number;
  energy: number;
  stress: number;
  trust: number;
  satisfaction: number;
  freedom: number;
  loyalty: number;
  organizing: number;
  reliability: number;
  skill: number;
  efficiency: number;
  grade: CreditGradeLetter;
  wallet: Money;
  savings: Money;
  totalDebt: Money;
  weeklyWage: Money;
  essentials: Money;
  controllingCreditor: OrgSummaryBadge | null;
  isControlledByPlayer: boolean;
  assignment: {
    workplace: OrgSummaryBadge | null;
    departmentId: number;
    departmentName: string;
    role: string;
    allocationBp: number;
    freedomLevel: number;
    status: AssignmentStatus;
    sinceWeek: number;
    transitionWeeksLeft: number;
  } | null;
  wageFlow: {
    gross: Money;
    allocation: Money;
    allocationBp: number;
    permitted: Money;
    householdPoolContribution: Money;
  };
  claims: {
    id: number;
    creditor: OrgSummaryBadge;
    originalPrincipal: Money;
    balance: Money;
    rateBp: number;
    scheduledWeekly: Money;
    overdue: Money;
    status: ClaimStatus;
    inheritedFromPersonName?: string;
    inheritedFromPersonId?: number;
    listingId?: number;
    playerEstValue: Money;
    ownerHistory: { org: OrgSummaryBadge; fromWeek: number; pricePaid: Money }[];
  }[];
  family: {
    parents: FamilyNode[];
    spouse: FamilyNode | null;
    children: FamilyNode[];
    siblings: FamilyNode[];
  };
  household: {
    id: number;
    districtName: string;
    poolBp: number;
    essentialsWeekly: Money;
    lastUnmetEssentials: Money;
    members: FamilyNode[];
  } | null;
  community: {
    orgId: number;
    name: string;
    status: CommunityStatus;
    contributed: Money;
    isLeader: boolean;
  } | null;
  history: {
    weeks: number[];
    wallet: Money[];
    totalDebt: Money[];
    income: Money[];
    stress: number[];
  };
  events: { week: number; category: EventCategory; title: string; detail: string }[];
  playerWorkplaces: { orgId: number; orgName: string; departments: { id: number; name: string; openSlots: number }[] }[];
}

export interface FamilyNode {
  id: number;
  name: string;
  sex: 'M' | 'F';
  age: number;
  alive: boolean;
  totalDebt: Money;
  creditor: OrgSummaryBadge | null;
  sameHousehold: boolean;
}

export interface PortfolioClaimRow {
  id: number;
  debtorKind: 'person' | 'org';
  debtorId: number;
  debtorName: string;
  districtName: string;
  workplaceName: string;
  grade: CreditGradeLetter;
  balance: Money;
  estValue: Money;
  rateBp: number;
  scheduledWeekly: Money;
  overdue: Money;
  status: ClaimStatus;
  originWeek: number;
  lastTransferWeek: number;
  inCoolOff: boolean;
  listingId?: number;
}

export interface ClaimDetail {
  id: number;
  debtorKind: 'person' | 'org';
  debtorId: number;
  debtorName: string;
  creditor: OrgSummaryBadge;
  isOwnedByPlayer: boolean;
  originalPrincipal: Money;
  balance: Money;
  rateBp: number;
  scheduledPerCycle: Money;
  intervalWeeks: number;
  overdue: Money;
  missedInstallments: number;
  status: ClaimStatus;
  originWeek: number;
  lastTransferWeek: number;
  totalCollected: Money;
  listingId?: number;
  inCoolOff: boolean;
  inheritedFromPersonId?: number;
  inheritedFromPersonName?: string;
  valuation: {
    estimatedValue: Money;
    lowBand: Money;
    highBand: Money;
    ratioToBalance: number;
    hasOpenSlot: boolean;
    projectedWeeklyRepay: Money;
    projectedPayoffWeeks: number | null;
    assumptions: string;
  };
  ownerHistory: { org: OrgSummaryBadge; fromWeek: number; pricePaid: Money }[];
  balanceHistory: { week: number; balance: Money }[];
  paymentHistory: { week: number; expected: Money; paid: Money }[];
}

export interface AuctionRow {
  id: number;
  seller: OrgSummaryBadge;
  claimCount: number;
  primaryDebtorName: string;
  primaryDebtorId: number;
  totalBalance: Money;
  playerValuation: Money;
  reserve: Money;
  weeksLeft: number;
  urgency: number;
  isFireSale: boolean;
  grades: CreditGradeLetter[];
  bidCount: number;
  playerBidAmount?: Money;
  status: 'OPEN' | 'SOLD' | 'EXPIRED' | 'CANCELLED';
  winningOrg?: OrgSummaryBadge;
  finalPrice?: Money;
}

export interface AuctionDetail extends AuctionRow {
  claims: {
    id: number;
    debtorId: number;
    debtorName: string;
    grade: CreditGradeLetter;
    balance: Money;
    rateBp: number;
    reliability: number;
    status: ClaimStatus;
    workplaceName: string;
    playerValuation: Money;
    lowBand: Money;
    highBand: Money;
    hasOpenSlot: boolean;
    assumptions: string;
    paymentHistory: { week: number; expected: Money; paid: Money }[];
  }[];
  playerCash: Money;
  playerCanBid: boolean;
  ineligibleReason?: string;
  marketIndexPct: number;
}

export interface OrgRow {
  id: number;
  name: string;
  kind: OrgKind;
  sector: Sector;
  districtName: string;
  colorHue: number;
  equityValue: Money;
  equityChange13wPct: number;
  claimsFace: Money;
  workforceCount: number;
  defaultRatePct: number;
  isPlayerControlled: boolean;
  followedByPlayer: boolean;
}

export interface OrgDetail {
  id: number;
  name: string;
  kind: OrgKind;
  sector: Sector;
  districtId: number;
  districtName: string;
  foundedWeek: number;
  colorHue: number;
  isPlayerControlled: boolean;
  isPubliclyListed: boolean;
  followedByPlayer: boolean;
  canBuyDebt: boolean;
  cash: Money;
  equityValue: Money;
  weeklyRevenue: Money;
  weeklyExpenses: Money;
  weeklyProfit: Money;
  weeklyPayroll: Money;
  weeklyInputCost: Money;
  weeklyCollections: Money;
  liabilities: Money;
  claimsHeldCount: number;
  claimsHeldFace: Money;
  claimsHeldEst: Money;
  defaultRatePct: number;
  workforceCount: number;
  controlledDebtorsCount: number;
  departments: {
    id: number;
    name: string;
    capacity: number;
    headcount: number;
    skillsWanted: number;
    baseWage: Money;
    unrestAvg: number;
  }[];
  recipe?: {
    outputGood: GoodId;
    unitsPerWorkerPerWeek: number;
    inputs: Partial<Record<GoodId, number>>;
  };
  productionIntensityBp: number;
  priceMarkupBp: number;
  corporateDebts: {
    claimId: number;
    creditor: OrgSummaryBadge;
    balance: Money;
    rateBp: number;
    scheduledWeekly: Money;
    status: ClaimStatus;
  }[];
  inventory: { good: GoodId; name: string; qty: number }[];
  policy: CreditorPolicy;
  shareRegister?: {
    totalShares: number;
    lastSharePrice: Money;
    holdings: { holderName: string; holderId: number; holderKind: 'org' | 'person'; shares: number; pct: number }[];
    priceHistory: { week: number; price: Money }[];
  };
  allies: OrgSummaryBadge[];
  rivals: OrgSummaryBadge[];
  history: {
    weeks: number[];
    cash: Money[];
    equity: Money[];
    profit: Money[];
    workforce: number[];
    defaultRate: number[];
  };
  events: { week: number; category: EventCategory; title: string; detail: string }[];
}

export interface CommunityRow {
  orgId: number;
  name: string;
  status: CommunityStatus;
  districtName: string;
  memberCount: number;
  minMembers: number;
  fundTotal: Money;
  minFund: Money;
  trust: number;
  claimsHeldCount: number;
  harshness: number;
  allocationBp: number;
}

export interface CommunityDetail extends CommunityRow {
  disputes: number;
  governanceModel: string;
  leaderName?: string;
  leaderId?: number;
  registeredWeek?: number;
  canBuyDebt: boolean;
  members: { personId: number; name: string; contribution: Money; grade: CreditGradeLetter; debt: Money }[];
  history: { weeks: number[]; fund: Money[]; members: number[]; trust: number[] };
  policy: CreditorPolicy;
}

export interface ShareMarketView {
  shareIndex: number;
  companies: {
    orgId: number;
    name: string;
    sector: Sector;
    colorHue: number;
    sharePrice: Money;
    changePct: number;
    totalShares: number;
    marketCap: Money;
    equityEstimate: Money;
    playerShares: number;
    playerPct: number;
    openListingShares: number;
    isPlayerCompany: boolean;
  }[];
  goodsPrices: {
    good: GoodId;
    name: string;
    category: 'resource' | 'product';
    basePrice: Money;
    districtPrices: { districtId: number; districtName: string; price: Money; supply: number; demand: number }[];
  }[];
}

export interface FinanceView {
  cash: Money;
  netWorth: Money;
  weeklyRevenue: Money;
  weeklyExpenses: Money;
  weeklyProfit: Money;
  runwayWeeks: number | null;
  forecast13w: { week: number; projectedCash: Money; lowBand: Money; highBand: Money }[];
  corporateDebts: {
    claimId: number;
    creditor: OrgSummaryBadge;
    balance: Money;
    rateBp: number;
    scheduledWeekly: Money;
    status: ClaimStatus;
  }[];
}

export interface LedgerRow {
  id: number;
  week: number;
  fromLabel: string;
  toLabel: string;
  direction: 'in' | 'out' | 'neutral';
  amount: Money;
  reason: ReasonCode;
  note?: string;
}

export interface DistrictOverview {
  id: number;
  name: string;
  description: string;
  svgCoords: { x: number; y: number; w: number; h: number };
  population: number;
  totalDebt: Money;
  avgWage: Money;
  priceIndex: number;
  unrestLevel: number;
  infrastructureLevel: number;
  communitiesCount: number;
  topOrgs: OrgSummaryBadge[];
  priceHistory: { week: number; index: number }[];
}

export interface InsightsView {
  current: WorldMetrics;
  history: WorldMetrics[];
  creditorShares: { org: OrgSummaryBadge; balance: Money; sharePct: number; harshness: number }[];
}

export interface GlobalSearchResult {
  people: { id: number; name: string; sub: string }[];
  orgs: { id: number; name: string; sub: string }[];
  claims: { id: number; name: string; sub: string }[];
  auctions: { id: number; name: string; sub: string }[];
}
