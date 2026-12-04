import type { Money } from '../core/money.ts';
import type { WorldConfig } from '../core/config.ts';
import type { RngState } from '../core/rng.ts';
import type {
  AssignmentStatus,
  ClaimStatus,
  CommunityStatus,
  EventCategory,
  GoodId,
  OrgKind,
  ReasonCode,
  Sector,
} from './enums.ts';
import type { PersonCold, PersonHot } from './person.ts';

export interface Account {
  id: number;
  ownerKind: 'person' | 'org' | 'community_fund' | 'registry';
  ownerId: number;
  label: string;
  balance: Money;
}

export interface Transaction {
  id: number;
  week: number;
  fromAccountId: number;
  toAccountId: number;
  amount: Money;
  reason: ReasonCode;
  refId?: number;
  note?: string;
}

export interface WeeklyAccountSummary {
  week: number;
  inflows: Money;
  outflows: Money;
  byReason: Partial<Record<ReasonCode, Money>>;
}

export interface Household {
  id: number;
  memberIds: number[];
  districtId: number;
  poolBp: number; // share of permitted income pooled for shared essentials
  essentialsWeekly: Money;
  lastUnmetEssentials: Money;
}

export interface District {
  id: number;
  name: string;
  description: string;
  svgCoords: { x: number; y: number; w: number; h: number };
  infrastructureLevel: number; // 0-100
  unrestLevel: number; // 0-100
  prices: Record<GoodId, Money>;
  priceHistory: { week: number; index: number }[];
  supply: Record<GoodId, number>;
  demand: Record<GoodId, number>;
}

export interface Department {
  id: number;
  name: string;
  capacity: number;
  headcount: number;
  skillsWanted: number; // 0-255 target skill
  baseWage: Money;
  outputPerWorker: number;
}

export interface ProductionRecipe {
  outputGood: GoodId;
  unitsPerWorkerPerWeek: number;
  inputs: Partial<Record<GoodId, number>>; // units needed per output unit
}

export interface CreditorPolicy {
  defaultAllocationBp: number;
  defaultFreedom: number; // 0-255
  harshness: number; // 0-255
  allowRequests: boolean;
  maxAllocationBp: number;
}

export interface Org {
  id: number;
  name: string;
  kind: OrgKind;
  sector: Sector;
  districtId: number;
  foundedWeek: number;
  accountId: number;
  colorHue: number; // stable distinct hue for UI creditor chips
  isPlayerControlled: boolean;
  isPubliclyListed: boolean;
  hurdleRate: number; // annual e.g. 0.12
  riskAppetite: number; // 0-1
  liquidityTarget: Money;
  infoQuality: number; // 0-1
  departments: Department[];
  recipe?: ProductionRecipe;
  productionIntensityBp?: number; // 0..10000 (10000 = 100%)
  priceMarkupBp?: number; // 8500..12000 (10000 = 100% market price)
  inventory: Partial<Record<GoodId, number>>;
  sellingPriceOverride?: Partial<Record<GoodId, Money>>;
  productiveAssetsValue: Money;
  policy: CreditorPolicy;
  canBuyDebt: boolean;
  equityValue: Money;
  lastRevenue: Money;
  lastExpenses: Money;
  lastProfit: Money;
  lastPayroll: Money;
  lastInputCost: Money;
  lastDebtService: Money;
  lastCollections: Money;
  alive: boolean;
  followedByPlayer: boolean;
  allies: number[];
  rivals: number[];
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

export interface ClaimOwnerRecord {
  orgId: number;
  fromWeek: number;
  pricePaid: Money;
}

export interface DebtClaim {
  id: number;
  debtorKind: 'person' | 'org';
  debtorId: number;
  creditorOrgId: number;
  originalPrincipal: Money;
  balance: Money;
  readonly rateBp: number; // frozen at collapse, immutable
  scheduledPerCycle: Money;
  intervalWeeks: number;
  overdue: Money;
  missedInstallments: number;
  defaultAfterMissed: number;
  penaltyBp: number;
  inheritable: boolean;
  inheritedFromClaimId?: number;
  inheritedFromPersonId?: number;
  status: ClaimStatus;
  originWeek: number;
  listingId?: number;
  lastTransferWeek: number;
  totalCollected: Money;
  ownerHistory: ClaimOwnerRecord[];
  balanceHistory: { week: number; balance: Money }[];
  paymentHistory: { week: number; expected: Money; paid: Money }[];
}

export interface Assignment {
  personId: number;
  controllingCreditorId: number; // derived from PersonHot.creditorId
  workplaceOrgId: number; // -1 if none
  departmentId: number; // -1 if none
  role: string;
  weeklyWage: Money;
  allocationBp: number;
  freedomLevel: number;
  restrictions: number;
  sinceWeek: number;
  transitionWeeksLeft: number;
  status: AssignmentStatus;
}

export interface CommunityOrg {
  orgId: number;
  name: string;
  status: CommunityStatus;
  memberIds: number[];
  fundAccountId: number;
  contributions: Record<number, Money>; // personId -> total contributed
  registeredWeek?: number;
  governance: {
    model: 'one-person-one-vote' | 'weighted' | 'council';
    leaderId?: number;
  };
  trust: number; // 0-255
  disputes: number;
  history: {
    weeks: number[];
    fund: Money[];
    members: number[];
    trust: number[];
  };
}

export interface ShareHolding {
  holderId: number; // orgId or personId (-1 for player personal, or player's holding org)
  holderKind: 'org' | 'person';
  holderName: string;
  shares: number;
}

export interface ShareRegister {
  businessId: number;
  totalShares: number;
  holdings: ShareHolding[];
  dividendPayoutBp: number; // e.g. 2500 = 25% of profit
  lastSharePrice: Money;
  priceHistory: { week: number; price: Money }[];
}

export interface DebtListing {
  id: number;
  sellerOrgId: number;
  claimIds: number[];
  mode: 'AUCTION' | 'FIXED_PRICE';
  reserve: Money;
  buyNow?: Money;
  startWeek: number;
  durationWeeks: number;
  urgency: number; // 0-1
  status: 'OPEN' | 'SOLD' | 'EXPIRED' | 'CANCELLED';
  winningOrgId?: number;
  finalPrice?: Money;
  resolvedWeek?: number;
}

export interface Bid {
  id: number;
  listingId: number;
  bidderOrgId: number;
  amount: Money;
  weekPlaced: number;
}

export interface ShareListing {
  id: number;
  businessId: number;
  sellerKind: 'issue' | 'secondary';
  sellerHolderKind: 'org' | 'person';
  sellerHolderId: number;
  sharesOffered: number;
  pricePerShare: Money;
  startWeek: number;
  durationWeeks: number;
  status: 'OPEN' | 'SOLD' | 'EXPIRED' | 'CANCELLED';
}

export interface WorldEvent {
  id: number;
  week: number;
  category: EventCategory;
  severity: 'info' | 'notable' | 'critical';
  title: string;
  detail: string;
  personId?: number;
  orgId?: number;
  claimId?: number;
  listingId?: number;
  communityId?: number;
  districtId?: number;
  read?: boolean;
}

export interface ActionAlert {
  id: string;
  priority: 'critical' | 'decision' | 'opportunity' | 'info';
  title: string;
  detail: string;
  route: string;
  ctaLabel: string;
}

export interface WorldMetrics {
  week: number;
  totalPopulation: number;
  livingPopulation: number;
  unemploymentRate: number;
  defaultRate: number;
  negAmortShare: number;
  giniWealth: number;
  topCreditorShare: number;
  totalDebtBalance: Money;
  totalMoneySupply: Money;
  debtToMoneyRatio: number;
  avgPriceIndex: number;
  shareIndex: number;
  debtPriceIndexByGrade: Record<'A' | 'B' | 'C' | 'D' | 'E', number>; // % of face value e.g. 108, 97, 78, 54, 28
  activeCommunities: number;
}

export interface WorldState {
  config: WorldConfig;
  week: number;
  rngState: RngState;
  playerOrgId: number;
  playerOwnedOrgIds: number[];
  registryOperatorOrgId: number;
  mintedTotal: Money;
  burnedTotal: Money;
  initialSupply: Money;

  peopleHot: PersonHot;
  peopleCold: PersonCold[];
  households: Household[];
  districts: District[];
  orgs: Org[];
  accounts: Account[];
  claims: DebtClaim[];
  assignments: Map<number, Assignment>; // personId -> Assignment
  communities: CommunityOrg[];
  shareRegisters: Map<number, ShareRegister>; // business orgId -> ShareRegister

  debtListings: DebtListing[];
  bids: Bid[];
  shareListings: ShareListing[];

  transactions: Transaction[];
  accountSummaries: Map<number, WeeklyAccountSummary[]>; // accountId -> recent summaries
  events: WorldEvent[];
  nextTxId: number;
  nextEventId: number;
  nextListingId: number;
  nextBidId: number;
  nextShareListingId: number;
  birthCounter: number;

  // Derived indexes (rebuilt on load, maintained during simulation)
  childrenByParent: Map<number, number[]>;
  claimsByDebtor: Map<number, number[]>; // personId -> claimIds
  orgClaimsByDebtor: Map<number, number[]>; // orgId -> claimIds
  claimsByCreditor: Map<number, number[]>; // orgId -> claimIds
  workersByOrg: Map<number, number[]>; // orgId -> personIds

  metrics: WorldMetrics;
  metricsHistory: WorldMetrics[];

  // Weekly player cash flow breakdown for dashboard
  playerWeeklyFlow: {
    salesRevenue: Money;
    repaymentsReceived: Money;
    shareProceeds: Money;
    wagesPaid: Money;
    inputsPaid: Money;
    debtServicePaid: Money;
    feesAndTaxes: Money;
    claimPurchases: Money;
  };
}
