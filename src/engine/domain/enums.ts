export type OrgKind = 'business' | 'financial' | 'community' | 'authority' | 'registry';

export type Sector =
  | 'agriculture'
  | 'food_processing'
  | 'manufacturing'
  | 'retail'
  | 'utilities'
  | 'finance'
  | 'logistics'
  | 'civic';

export const GOODS = [
  'grain',
  'metal',
  'fuel',
  'water',
  'electricity',
  'components',
  'flour',
  'bread',
  'tools',
  'machinery',
  'packaged_food',
  'construction_materials',
] as const;

export type GoodId = (typeof GOODS)[number];

export interface GoodMeta {
  id: GoodId;
  name: string;
  category: 'resource' | 'product';
  basePriceCr: number;
  essentialWeight: number;
}

export const GOOD_CATALOG: Record<GoodId, GoodMeta> = {
  grain: { id: 'grain', name: 'Grain', category: 'resource', basePriceCr: 12, essentialWeight: 0 },
  metal: { id: 'metal', name: 'Metal', category: 'resource', basePriceCr: 28, essentialWeight: 0 },
  fuel: { id: 'fuel', name: 'Fuel', category: 'resource', basePriceCr: 34, essentialWeight: 0.1 },
  water: { id: 'water', name: 'Water', category: 'resource', basePriceCr: 8, essentialWeight: 0.25 },
  electricity: { id: 'electricity', name: 'Electricity', category: 'resource', basePriceCr: 15, essentialWeight: 0.2 },
  components: { id: 'components', name: 'Components', category: 'resource', basePriceCr: 45, essentialWeight: 0 },
  flour: { id: 'flour', name: 'Flour', category: 'product', basePriceCr: 20, essentialWeight: 0.05 },
  bread: { id: 'bread', name: 'Bread', category: 'product', basePriceCr: 14, essentialWeight: 0.25 },
  tools: { id: 'tools', name: 'Tools', category: 'product', basePriceCr: 65, essentialWeight: 0 },
  machinery: { id: 'machinery', name: 'Machinery', category: 'product', basePriceCr: 180, essentialWeight: 0 },
  packaged_food: { id: 'packaged_food', name: 'Packaged Food', category: 'product', basePriceCr: 24, essentialWeight: 0.15 },
  construction_materials: {
    id: 'construction_materials',
    name: 'Construction Materials',
    category: 'product',
    basePriceCr: 85,
    essentialWeight: 0,
  },
};

export type ClaimStatus =
  | 'CURRENT'
  | 'LATE'
  | 'DEFAULT'
  | 'RESTRUCTURED'
  | 'SETTLED'
  | 'WRITTEN_OFF';

export type CreditGradeLetter = 'A' | 'B' | 'C' | 'D' | 'E';

export const GRADE_LETTERS: readonly CreditGradeLetter[] = ['A', 'B', 'C', 'D', 'E'];

export type AssignmentStatus = 'ACTIVE' | 'IN_TRANSITION' | 'IDLE';

export type CommunityStatus =
  | 'FORMING'
  | 'REGISTERED'
  | 'ACTIVE'
  | 'SPLIT'
  | 'COLLAPSED'
  | 'ABSORBED';

export type ReasonCode =
  | 'INIT_MINT'
  | 'WAGE_PERMITTED'
  | 'WAGE_ALLOCATION'
  | 'GOODS_PURCHASE'
  | 'INPUT_PURCHASE'
  | 'DEBT_PAYMENT'
  | 'CLAIM_SALE'
  | 'MARKET_FEE'
  | 'SHARE_ISSUE'
  | 'SHARE_TRADE'
  | 'DIVIDEND'
  | 'TAX_FEE'
  | 'COMMUNITY_CONTRIB'
  | 'FAMILY_SUPPORT'
  | 'RESTRUCTURE_SETTLE'
  | 'MINT'
  | 'BURN';

export type EventCategory =
  | 'debt'
  | 'people'
  | 'markets'
  | 'family'
  | 'community'
  | 'business'
  | 'world';

export const PersonFlags = {
  ALIVE: 1 << 0,
  MINOR: 1 << 1,
  UNEMPLOYED: 1 << 2,
  IMPORTANT: 1 << 3,
  IN_TRANSITION: 1 << 4,
} as const;
