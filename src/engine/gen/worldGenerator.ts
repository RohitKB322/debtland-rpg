import { WEEKS_PER_YEAR } from '../core/calendar.ts';
import { createDefaultConfig, type WorldConfig } from '../core/config.ts';
import { cr, type Money } from '../core/money.ts';
import { SeededRNG } from '../core/rng.ts';
import { GOOD_CATALOG, GOODS, PersonFlags } from '../domain/enums.ts';
import type { GoodId, OrgKind, Sector } from '../domain/enums.ts';
import { PersonHot, type PersonCold } from '../domain/person.ts';
import type {
  Assignment,
  CommunityOrg,
  DebtClaim,
  DebtListing,
  Department,
  Household,
  Org,
  ProductionRecipe,
  ShareListing,
  ShareRegister,
  WorldMetrics,
  WorldState,
} from '../domain/types.ts';
import {
  addToMapArray,
  CentralRegistry,
  rebuildDerivedIndexes,
  recomputeControllingCreditor,
} from '../registry/centralRegistry.ts';
import { computePersonCreditGrade } from '../valuation/creditGrade.ts';
import { valueBusiness, valueClaim } from '../valuation/claimValuation.ts';
import { FORMER_OCCUPATIONS, GOAL_POOL, pickNameParts, renderName, TRAIT_POOL } from './names.ts';

export interface GenerateWorldOptions extends Partial<WorldConfig> {
  playerCompanyName?: string;
}

function makeDefaultPrices(): Record<GoodId, Money> {
  const p = {} as Record<GoodId, Money>;
  for (const g of GOODS) {
    p[g] = cr(GOOD_CATALOG[g].basePriceCr);
  }
  return p;
}

function makeZeroGoodsMap(): Record<GoodId, number> {
  const m = {} as Record<GoodId, number>;
  for (const g of GOODS) m[g] = 0;
  return m;
}

export function generateWorld(opts?: GenerateWorldOptions): WorldState {
  const config = createDefaultConfig(opts);
  const rng = new SeededRNG(config.seed);

  const world: WorldState = {
    config,
    week: 0,
    rngState: rng.getState(),
    playerOrgId: 1,
    playerOwnedOrgIds: [1],
    registryOperatorOrgId: 0,
    mintedTotal: 0,
    burnedTotal: 0,
    initialSupply: 0,

    peopleHot: new PersonHot(Math.max(1024, config.initialPopulation + 128)),
    peopleCold: [],
    households: [],
    districts: [],
    orgs: [],
    accounts: [],
    claims: [],
    assignments: new Map<number, Assignment>(),
    communities: [],
    shareRegisters: new Map<number, ShareRegister>(),

    debtListings: [],
    bids: [],
    shareListings: [],

    transactions: [],
    accountSummaries: new Map(),
    events: [],
    nextTxId: 1,
    nextEventId: 1,
    nextListingId: 1,
    nextBidId: 1,
    nextShareListingId: 1,
    birthCounter: 0,

    childrenByParent: new Map(),
    claimsByDebtor: new Map(),
    orgClaimsByDebtor: new Map(),
    claimsByCreditor: new Map(),
    workersByOrg: new Map(),

    metrics: createEmptyMetrics(0),
    metricsHistory: [],
    playerWeeklyFlow: {
      salesRevenue: 0,
      repaymentsReceived: 0,
      shareProceeds: 0,
      wagesPaid: 0,
      inputsPaid: 0,
      debtServicePaid: 0,
      feesAndTaxes: 0,
      claimPurchases: 0,
    },
  };

  // 1. Create 3 Districts
  const districtSpecs: { name: string; desc: string; svgCoords: { x: number; y: number; w: number; h: number }; infra: number }[] = [
    {
      name: 'Ironvale Basin',
      desc: 'Heavy industrial corridor, automated mills, and dense worker housing blocks.',
      svgCoords: { x: 24, y: 28, w: 165, h: 145 },
      infra: 64,
    },
    {
      name: 'Central Ledger Core',
      desc: 'Surviving financial towers, clearing houses, commercial retail, and corporate HQs.',
      svgCoords: { x: 205, y: 24, w: 170, h: 152 },
      infra: 86,
    },
    {
      name: 'Outer Ward Commons',
      desc: 'Peri-urban agricultural plots, utility substations, and emerging mutual-aid settlements.',
      svgCoords: { x: 85, y: 186, w: 235, h: 120 },
      infra: 51,
    },
  ];

  for (let i = 0; i < districtSpecs.length; i++) {
    const spec = districtSpecs[i];
    const prices = makeDefaultPrices();
    // Slight regional price variance
    if (i === 0) {
      prices.tools = cr(60);
      prices.bread = cr(15);
    } else if (i === 2) {
      prices.grain = cr(10);
      prices.electricity = cr(17);
    }
    world.districts.push({
      id: i,
      name: spec.name,
      description: spec.desc,
      svgCoords: spec.svgCoords,
      infrastructureLevel: spec.infra,
      unrestLevel: i === 0 ? 28 : i === 2 ? 34 : 14,
      prices,
      priceHistory: [{ week: 0, index: 100 }],
      supply: makeZeroGoodsMap(),
      demand: makeZeroGoodsMap(),
    });
  }

  // 2. Create Organizations
  const createOrg = (params: {
    name: string;
    kind: OrgKind;
    sector: Sector;
    districtId: number;
    cashCr: number;
    colorHue: number;
    isPlayerControlled?: boolean;
    isPubliclyListed?: boolean;
    hurdleRate?: number;
    riskAppetite?: number;
    policy?: Partial<Org['policy']>;
    departments: Omit<Department, 'headcount'>[];
    recipe?: ProductionRecipe;
    productiveAssetsCr: number;
    inventory?: Partial<Record<GoodId, number>>;
  }): Org => {
    const id = world.orgs.length;
    const acc = CentralRegistry.createAccount(world, 'org', id, `${params.name} Cash`, cr(params.cashCr));
    const org: Org = {
      id,
      name: params.name,
      kind: params.kind,
      sector: params.sector,
      districtId: params.districtId,
      foundedWeek: -rng.int(104, 780),
      accountId: acc.id,
      colorHue: params.colorHue,
      isPlayerControlled: !!params.isPlayerControlled,
      isPubliclyListed: !!params.isPubliclyListed,
      hurdleRate: params.hurdleRate ?? 0.12,
      riskAppetite: params.riskAppetite ?? 0.5,
      liquidityTarget: cr(Math.max(25_000, params.cashCr * 0.25)),
      infoQuality: params.isPlayerControlled ? 0.95 : rng.float(0.65, 0.9),
      departments: params.departments.map((d) => ({ ...d, headcount: 0 })),
      recipe: params.recipe,
      productionIntensityBp: 10000,
      priceMarkupBp: 10000,
      inventory: { ...params.inventory },
      productiveAssetsValue: cr(params.productiveAssetsCr),
      policy: {
        defaultAllocationBp: 4000,
        defaultFreedom: 130,
        harshness: 95,
        allowRequests: true,
        maxAllocationBp: config.maxAllocationBp,
        ...params.policy,
      },
      canBuyDebt: params.kind === 'business' || params.kind === 'financial',
      equityValue: cr(params.cashCr + params.productiveAssetsCr),
      lastRevenue: 0,
      lastExpenses: 0,
      lastProfit: 0,
      lastPayroll: 0,
      lastInputCost: 0,
      lastDebtService: 0,
      lastCollections: 0,
      alive: true,
      followedByPlayer: false,
      allies: [],
      rivals: [],
      history: {
        weeks: [0],
        cash: [cr(params.cashCr)],
        equity: [cr(params.cashCr + params.productiveAssetsCr)],
        profit: [0],
        workforce: [0],
        defaultRate: [0],
      },
      events: [],
    };
    world.orgs.push(org);
    return org;
  };

  // Org 0: Central Clearing & Civic Authority (Registry Operator)
  createOrg({
    name: 'Central Clearing Authority',
    kind: 'registry',
    sector: 'civic',
    districtId: 1,
    cashCr: 2_500_000,
    colorHue: 210,
    hurdleRate: 0.08,
    productiveAssetsCr: 800_000,
    policy: { defaultAllocationBp: 3000, defaultFreedom: 160, harshness: 70 },
    departments: [
      { id: 0, name: 'Ledger Audit & Settlement', capacity: 30, skillsWanted: 150, baseWage: cr(820), outputPerWorker: 1 },
    ],
  });

  // Org 1: Player Company
  const playerCompanyName = opts?.playerCompanyName?.trim() || 'Vanguard Supply & Baking';
  const playerOrg = createOrg({
    name: playerCompanyName,
    kind: 'business',
    sector: 'food_processing',
    districtId: 1,
    cashCr: 420_000,
    colorHue: 172, // matches teal accent
    isPlayerControlled: true,
    isPubliclyListed: true,
    hurdleRate: 0.11,
    riskAppetite: 0.55,
    productiveAssetsCr: 580_000,
    policy: { defaultAllocationBp: 4000, defaultFreedom: 140, harshness: 85 },
    departments: [
      { id: 0, name: 'Bakery & Packaging', capacity: 38, skillsWanted: 95, baseWage: cr(640), outputPerWorker: 110 },
      { id: 1, name: 'Distribution & Ledger', capacity: 22, skillsWanted: 130, baseWage: cr(720), outputPerWorker: 55 },
    ],
    recipe: {
      outputGood: 'bread',
      unitsPerWorkerPerWeek: 115,
      inputs: { flour: 0.35, water: 0.25, fuel: 0.1 },
    },
    inventory: { flour: 1800, water: 1800, fuel: 700, bread: 400 },
  });

  // Org 2: Meridian Holdings (Major corporate creditor + logistics)
  const meridian = createOrg({
    name: 'Meridian Holdings',
    kind: 'financial',
    sector: 'finance',
    districtId: 1,
    cashCr: 3_400_000,
    colorHue: 265,
    isPubliclyListed: true,
    hurdleRate: 0.14,
    riskAppetite: 0.6,
    productiveAssetsCr: 2_800_000,
    policy: { defaultAllocationBp: 4800, defaultFreedom: 85, harshness: 155 },
    departments: [
      { id: 0, name: 'Meridian Logistics', capacity: 160, skillsWanted: 100, baseWage: cr(640), outputPerWorker: 28 },
      { id: 1, name: 'Collections & Admin', capacity: 60, skillsWanted: 145, baseWage: cr(790), outputPerWorker: 20 },
    ],
    recipe: {
      outputGood: 'packaged_food',
      unitsPerWorkerPerWeek: 58,
      inputs: { flour: 0.28, electricity: 0.22 },
    },
    inventory: { flour: 2400, electricity: 1800, packaged_food: 900 },
  });

  // Org 3: Northstar Financial (Aggressive debt buyer)
  const northstar = createOrg({
    name: 'Northstar Financial',
    kind: 'financial',
    sector: 'finance',
    districtId: 1,
    cashCr: 2_900_000,
    colorHue: 35,
    isPubliclyListed: true,
    hurdleRate: 0.16,
    riskAppetite: 0.72,
    productiveAssetsCr: 1_900_000,
    policy: { defaultAllocationBp: 5500, defaultFreedom: 65, harshness: 185 },
    departments: [
      { id: 0, name: 'Contract Assembly', capacity: 150, skillsWanted: 85, baseWage: cr(590), outputPerWorker: 18 },
      { id: 1, name: 'Portfolio Recovery', capacity: 45, skillsWanted: 140, baseWage: cr(750), outputPerWorker: 15 },
    ],
    recipe: {
      outputGood: 'components',
      unitsPerWorkerPerWeek: 34,
      inputs: { metal: 0.45, electricity: 0.35 },
    },
    inventory: { metal: 1800, electricity: 1400, components: 400 },
  });

  // Org 4: Ironvale Industries (Manufacturing & Tools)
  const ironvale = createOrg({
    name: 'Ironvale Industries',
    kind: 'business',
    sector: 'manufacturing',
    districtId: 0,
    cashCr: 1_450_000,
    colorHue: 15,
    isPubliclyListed: true,
    hurdleRate: 0.12,
    riskAppetite: 0.45,
    productiveAssetsCr: 2_400_000,
    policy: { defaultAllocationBp: 4200, defaultFreedom: 110, harshness: 135 },
    departments: [
      { id: 0, name: 'Foundry & Tooling', capacity: 180, skillsWanted: 115, baseWage: cr(710), outputPerWorker: 12 },
      { id: 1, name: 'Maintenance Corps', capacity: 55, skillsWanted: 130, baseWage: cr(760), outputPerWorker: 10 },
    ],
    recipe: {
      outputGood: 'tools',
      unitsPerWorkerPerWeek: 26,
      inputs: { metal: 0.55, components: 0.25, electricity: 0.45 },
    },
    inventory: { metal: 3500, components: 1200, electricity: 2200, tools: 450 },
  });

  // Org 5: Sunfield Agri-Corp (Agriculture)
  const sunfield = createOrg({
    name: 'Sunfield Agri-Corp',
    kind: 'business',
    sector: 'agriculture',
    districtId: 2,
    cashCr: 860_000,
    colorHue: 102,
    isPubliclyListed: true,
    hurdleRate: 0.1,
    riskAppetite: 0.4,
    productiveAssetsCr: 1_550_000,
    policy: { defaultAllocationBp: 3800, defaultFreedom: 145, harshness: 90 },
    departments: [
      { id: 0, name: 'Hydro & Field Plots', capacity: 180, skillsWanted: 75, baseWage: cr(610), outputPerWorker: 55 },
    ],
    recipe: {
      outputGood: 'grain',
      unitsPerWorkerPerWeek: 120,
      inputs: { water: 0.4, fuel: 0.08 },
    },
    inventory: { water: 4000, fuel: 800, grain: 3000 },
  });

  // Org 6: Hearthstone Mills (Food Processing -> Flour)
  const hearthstone = createOrg({
    name: 'Hearthstone Mills',
    kind: 'business',
    sector: 'food_processing',
    districtId: 0,
    cashCr: 620_000,
    colorHue: 48,
    isPubliclyListed: false,
    hurdleRate: 0.11,
    riskAppetite: 0.4,
    productiveAssetsCr: 950_000,
    policy: { defaultAllocationBp: 4000, defaultFreedom: 135, harshness: 105 },
    departments: [
      { id: 0, name: 'Milling & Silos', capacity: 110, skillsWanted: 95, baseWage: cr(650), outputPerWorker: 40 },
    ],
    recipe: {
      outputGood: 'flour',
      unitsPerWorkerPerWeek: 88,
      inputs: { grain: 0.75, electricity: 0.2 },
    },
    inventory: { grain: 2600, electricity: 1200, flour: 1100 },
  });

  // Org 7: GridCore Power & Water (Utilities)
  const gridcore = createOrg({
    name: 'GridCore Utilities',
    kind: 'business',
    sector: 'utilities',
    districtId: 0,
    cashCr: 1_800_000,
    colorHue: 195,
    isPubliclyListed: true,
    hurdleRate: 0.09,
    riskAppetite: 0.35,
    productiveAssetsCr: 3_100_000,
    policy: { defaultAllocationBp: 3900, defaultFreedom: 125, harshness: 115 },
    departments: [
      { id: 0, name: 'Power & Water Grid', capacity: 120, skillsWanted: 135, baseWage: cr(770), outputPerWorker: 55 },
    ],
    recipe: {
      outputGood: 'electricity',
      unitsPerWorkerPerWeek: 125,
      inputs: { fuel: 0.28 },
    },
    inventory: { fuel: 2500, electricity: 4500, water: 6000 },
  });

  // Org 8: Free Traders Union (Retail & Distribution)
  const traders = createOrg({
    name: 'Free Traders Union',
    kind: 'business',
    sector: 'retail',
    districtId: 1,
    cashCr: 940_000,
    colorHue: 315,
    isPubliclyListed: true,
    hurdleRate: 0.13,
    riskAppetite: 0.65,
    productiveAssetsCr: 880_000,
    policy: { defaultAllocationBp: 3400, defaultFreedom: 170, harshness: 65 },
    departments: [
      { id: 0, name: 'District Depots & Stalls', capacity: 130, skillsWanted: 105, baseWage: cr(660), outputPerWorker: 22 },
    ],
    recipe: {
      outputGood: 'water',
      unitsPerWorkerPerWeek: 165,
      inputs: { electricity: 0.12 },
    },
    inventory: { bread: 400, packaged_food: 350, water: 2500, fuel: 1400, metal: 1800 },
  });

  // Org 9: Civic Authority (Tax & Infrastructure)
  createOrg({
    name: 'District Civic Authority',
    kind: 'authority',
    sector: 'civic',
    districtId: 1,
    cashCr: 1_200_000,
    colorHue: 230,
    hurdleRate: 0.08,
    productiveAssetsCr: 1_100_000,
    policy: { defaultAllocationBp: 3500, defaultFreedom: 150, harshness: 90 },
    departments: [
      { id: 0, name: 'Public Works & Order', capacity: 80, skillsWanted: 110, baseWage: cr(690), outputPerWorker: 15 },
    ],
  });

  // Org 10: New Dawn Cooperative (Community Org - near/at registration threshold!)
  const newDawnOrg = createOrg({
    name: 'New Dawn Cooperative',
    kind: 'community',
    sector: 'food_processing',
    districtId: 2,
    cashCr: 118_000,
    colorHue: 145,
    hurdleRate: 0.08,
    riskAppetite: 0.45,
    productiveAssetsCr: 190_000,
    policy: { defaultAllocationBp: 2500, defaultFreedom: 210, harshness: 35 },
    departments: [
      { id: 0, name: 'Co-op Workshop & Bakery', capacity: 60, skillsWanted: 85, baseWage: cr(660), outputPerWorker: 36 },
    ],
    recipe: {
      outputGood: 'bread',
      unitsPerWorkerPerWeek: 38,
      inputs: { flour: 0.45, water: 0.35 },
    },
    inventory: { flour: 500, water: 600, bread: 200 },
  });
  newDawnOrg.canBuyDebt = false; // becomes true once registered with >= 20 members!

  // Org 11: Mutual Aid Guild (Forming Community Org - below 20 members initially)
  const mutualGuildOrg = createOrg({
    name: 'Mutual Aid Guild',
    kind: 'community',
    sector: 'retail',
    districtId: 0,
    cashCr: 44_000,
    colorHue: 85,
    hurdleRate: 0.09,
    riskAppetite: 0.5,
    productiveAssetsCr: 75_000,
    policy: { defaultAllocationBp: 2800, defaultFreedom: 195, harshness: 45 },
    departments: [
      { id: 0, name: 'Neighborhood Exchange', capacity: 35, skillsWanted: 80, baseWage: cr(620), outputPerWorker: 20 },
    ],
  });
  mutualGuildOrg.canBuyDebt = false;

  // Relationships
  meridian.rivals.push(northstar.id, newDawnOrg.id);
  northstar.rivals.push(meridian.id);
  newDawnOrg.rivals.push(meridian.id, northstar.id);
  playerOrg.allies.push(sunfield.id, traders.id);

  // 3. Create Share Registers for businesses
  const registerBusinessShares = (biz: Org, playerShares: number, institutionalHolders: { org: Org; shares: number }[]) => {
    const totalShares = 10_000;
    const holdings: ShareRegister['holdings'] = [];
    let allocated = 0;
    if (playerShares > 0) {
      holdings.push({
        holderKind: 'org',
        holderId: playerOrg.id,
        holderName: playerOrg.name,
        shares: playerShares,
      });
      allocated += playerShares;
    }
    for (const ih of institutionalHolders) {
      holdings.push({
        holderKind: 'org',
        holderId: ih.org.id,
        holderName: ih.org.name,
        shares: ih.shares,
      });
      allocated += ih.shares;
    }
    if (allocated < totalShares) {
      holdings.push({
        holderKind: 'org',
        holderId: biz.id,
        holderName: `${biz.name} Treasury`,
        shares: totalShares - allocated,
      });
    }
    const initPrice = Math.max(cr(15), Math.round(biz.equityValue / totalShares));
    world.shareRegisters.set(biz.id, {
      businessId: biz.id,
      totalShares,
      holdings,
      dividendPayoutBp: 2200,
      lastSharePrice: initPrice,
      priceHistory: [{ week: 0, price: initPrice }],
    });
  };

  registerBusinessShares(playerOrg, 7500, [{ org: traders, shares: 1500 }, { org: sunfield, shares: 1000 }]);
  registerBusinessShares(meridian, 0, [{ org: meridian, shares: 6500 }, { org: northstar, shares: 1500 }, { org: traders, shares: 2000 }]);
  registerBusinessShares(northstar, 0, [{ org: northstar, shares: 7200 }, { org: meridian, shares: 1800 }]);
  registerBusinessShares(ironvale, 400, [{ org: ironvale, shares: 6000 }, { org: meridian, shares: 2100 }, { org: gridcore, shares: 1500 }]);
  registerBusinessShares(sunfield, 600, [{ org: sunfield, shares: 6400 }, { org: traders, shares: 1500 }]);
  registerBusinessShares(gridcore, 0, [{ org: gridcore, shares: 7000 }, { org: ironvale, shares: 1500 }]);
  registerBusinessShares(traders, 300, [{ org: traders, shares: 6500 }, { org: sunfield, shares: 1700 }]);

  // 4. Create People & Households (Family-first!)
  const createPerson = (p: {
    displayName?: string;
    culture?: number;
    fixedLast?: number;
    sex?: 'M' | 'F';
    ageYears: number;
    districtId: number;
    householdId: number;
    parentA?: number;
    parentB?: number;
    spouseId?: number;
    skill?: number;
    efficiency?: number;
    reliability?: number;
    stress?: number;
    trust?: number;
    organizing?: number;
    walletCr?: number;
    savingsCr?: number;
    occupation?: string;
    important?: boolean;
  }): number => {
    const id = world.peopleHot.allocatePerson();
    const hot = world.peopleHot;
    const isMinor = p.ageYears < config.workingAgeYears;

    const nameParts = pickNameParts(rng, p.culture, p.fixedLast, p.sex);
    const displayName = p.displayName ?? renderName(nameParts);

    const wAcc = CentralRegistry.createAccount(
      world,
      'person',
      id,
      `${displayName} Wallet`,
      cr(p.walletCr ?? (isMinor ? 0 : rng.int(180, 950)))
    );
    const sAcc = CentralRegistry.createAccount(
      world,
      'person',
      id,
      `${displayName} Savings`,
      cr(p.savingsCr ?? (isMinor ? 0 : rng.int(200, 3500)))
    );

    hot.walletAccountId[id] = wAcc.id;
    hot.savingsAccountId[id] = sAcc.id;
    hot.wallet[id] = wAcc.balance;
    hot.savings[id] = sAcc.balance;
    hot.weeklyWage[id] = 0;
    hot.essentials[id] = cr(isMinor ? 110 : rng.int(220, 310));
    hot.totalDebt[id] = 0;

    hot.creditorId[id] = -1;
    hot.workplaceId[id] = -1;
    hot.districtId[id] = p.districtId;

    hot.birthWeek[id] = -Math.round(p.ageYears * WEEKS_PER_YEAR + rng.int(0, 51));
    hot.deathWeek[id] = -1;
    hot.parentA[id] = p.parentA ?? -1;
    hot.parentB[id] = p.parentB ?? -1;
    hot.spouseId[id] = p.spouseId ?? -1;
    hot.householdId[id] = p.householdId;
    hot.communityId[id] = -1;

    hot.skill[id] = p.skill ?? rng.int(65, 195);
    hot.efficiency[id] = p.efficiency ?? rng.int(110, 225);
    hot.health[id] = rng.int(155, 245);
    hot.energy[id] = rng.int(145, 235);
    hot.stress[id] = p.stress ?? rng.int(35, 115);
    hot.trust[id] = p.trust ?? rng.int(75, 175);
    hot.satisfaction[id] = rng.int(80, 175);
    hot.freedom[id] = 255;
    hot.loyalty[id] = rng.int(70, 175);
    hot.organizing[id] = p.organizing ?? rng.int(30, 185);
    hot.reliability[id] = p.reliability ?? rng.int(130, 235);
    hot.creditGrade[id] = 1;

    let flags = PersonFlags.ALIVE;
    if (isMinor) flags |= PersonFlags.MINOR;
    else flags |= PersonFlags.UNEMPLOYED;
    if (p.important) flags |= PersonFlags.IMPORTANT;
    hot.flags[id] = flags;

    const cold: PersonCold = {
      id,
      nameParts,
      displayName,
      formerOccupation: isMinor ? 'Student / Dependent' : (p.occupation ?? rng.pick(FORMER_OCCUPATIONS)),
      traits: [rng.pick(TRAIT_POOL), rng.pick(TRAIT_POOL)],
      goals: [rng.pick(GOAL_POOL)],
      relationships: [],
      history: {
        weeks: [0],
        wallet: [wAcc.balance],
        totalDebt: [0],
        income: [0],
        stress: [hot.stress[id]],
      },
      events: [],
    };
    world.peopleCold.push(cold);
    return id;
  };

  // Canonical Fixture: Daniel Mercer (Household 0)
  const hh0: Household = {
    id: 0,
    memberIds: [],
    districtId: 1,
    poolBp: 7000,
    essentialsWeekly: cr(620),
    lastUnmetEssentials: 0,
  };
  world.households.push(hh0);

  const danielId = createPerson({
    displayName: 'Daniel Mercer',
    culture: 0,
    fixedLast: 0,
    sex: 'M',
    ageYears: 34,
    districtId: 1,
    householdId: 0,
    skill: 178,
    efficiency: 196,
    reliability: 210,
    trust: 62,
    stress: 95,
    organizing: 145,
    walletCr: 740,
    savingsCr: 1850,
    occupation: 'Accountant',
    important: true,
  });

  const elenaMercerId = createPerson({
    displayName: 'Elena Mercer',
    culture: 0,
    fixedLast: 0,
    sex: 'F',
    ageYears: 32,
    districtId: 1,
    householdId: 0,
    spouseId: danielId,
    skill: 152,
    efficiency: 184,
    reliability: 195,
    trust: 88,
    stress: 82,
    organizing: 120,
    walletCr: 580,
    savingsCr: 1400,
    occupation: 'Paralegal',
    important: true,
  });
  world.peopleHot.spouseId[danielId] = elenaMercerId;

  const child1Id = createPerson({
    displayName: 'Maya Mercer',
    culture: 0,
    fixedLast: 0,
    sex: 'F',
    ageYears: 10,
    districtId: 1,
    householdId: 0,
    parentA: danielId,
    parentB: elenaMercerId,
    important: true,
  });
  const child2Id = createPerson({
    displayName: 'Owen Mercer',
    culture: 0,
    fixedLast: 0,
    sex: 'M',
    ageYears: 7,
    districtId: 1,
    householdId: 0,
    parentA: danielId,
    parentB: elenaMercerId,
    important: true,
  });
  hh0.memberIds.push(danielId, elenaMercerId, child1Id, child2Id);

  // Remaining population generated in family households
  while (world.peopleHot.count < config.initialPopulation) {
    const hhId = world.households.length;
    const distId = rng.weightedIndex([38, 34, 28]);
    const culture = rng.int(0, 3);
    const baseParts = pickNameParts(rng, culture);
    const householdSize = rng.weightedIndex([15, 28, 25, 22, 10]) + 1;
    const hh: Household = {
      id: hhId,
      memberIds: [],
      districtId: distId,
      poolBp: rng.int(6000, 8500),
      essentialsWeekly: cr(240 + householdSize * 120),
      lastUnmetEssentials: 0,
    };
    world.households.push(hh);

    const headAge = rng.int(22, 62);
    const headId = createPerson({
      culture,
      fixedLast: baseParts.last,
      ageYears: headAge,
      districtId: distId,
      householdId: hhId,
      important: world.peopleHot.count < 40,
    });
    hh.memberIds.push(headId);

    let partnerId = -1;
    if (householdSize >= 2 && rng.bool(0.75) && world.peopleHot.count < config.initialPopulation) {
      const partnerSex = world.peopleCold[headId].nameParts.sex === 'M' ? 'F' : 'M';
      partnerId = createPerson({
        culture,
        fixedLast: baseParts.last,
        sex: partnerSex,
        ageYears: Math.max(19, headAge + rng.int(-5, 5)),
        districtId: distId,
        householdId: hhId,
        spouseId: headId,
        important: world.peopleHot.count < 40,
      });
      world.peopleHot.spouseId[headId] = partnerId;
      hh.memberIds.push(partnerId);
    }

    while (hh.memberIds.length < householdSize && world.peopleHot.count < config.initialPopulation) {
      const isChild = headAge >= 25 && rng.bool(0.82);
      const memberAge = isChild
        ? Math.max(1, Math.min(headAge - 19, rng.int(1, 21)))
        : rng.int(19, 72);
      const mId = createPerson({
        culture,
        fixedLast: baseParts.last,
        ageYears: memberAge,
        districtId: distId,
        householdId: hhId,
        parentA: isChild ? headId : undefined,
        parentB: isChild && partnerId >= 0 ? partnerId : undefined,
      });
      hh.memberIds.push(mId);
    }
  }

  // 5. Seed Debt Claims (children remain debt-free!)
  const creditorChoices = [meridian, northstar, ironvale, playerOrg, sunfield, gridcore, traders, hearthstone];
  const creditorWeights = [26, 24, 14, 10, 8, 7, 6, 5];

  const createPersonalClaim = (params: {
    debtorId: number;
    creditorOrgId: number;
    principalCr: number;
    rateBp: number;
    scheduledCr: number;
    intervalWeeks?: number;
    status?: DebtClaim['status'];
    missed?: number;
  }): DebtClaim => {
    const id = world.claims.length;
    const bal = cr(params.principalCr);
    const originW = -rng.int(52, 420);
    const claim: DebtClaim = {
      id,
      debtorKind: 'person',
      debtorId: params.debtorId,
      creditorOrgId: params.creditorOrgId,
      originalPrincipal: bal,
      balance: bal,
      rateBp: params.rateBp,
      scheduledPerCycle: cr(params.scheduledCr),
      intervalWeeks: params.intervalWeeks ?? 4,
      overdue: params.missed ? cr(params.scheduledCr * 0.6) : 0,
      missedInstallments: params.missed ?? 0,
      defaultAfterMissed: 4,
      penaltyBp: 0,
      inheritable: true,
      status: params.status ?? 'CURRENT',
      originWeek: originW,
      lastTransferWeek: originW,
      totalCollected: cr(rng.int(1200, 9500)),
      ownerHistory: [{ orgId: params.creditorOrgId, fromWeek: originW, pricePaid: Math.round(bal * 0.45) }],
      balanceHistory: [{ week: 0, balance: bal }],
      paymentHistory: [],
    };
    world.claims.push(claim);
    return claim;
  };

  // Canonical Daniel Mercer debt (50,000 CR to Meridian) & Elena Mercer (24,000 CR to Northstar)
  createPersonalClaim({
    debtorId: danielId,
    creditorOrgId: meridian.id,
    principalCr: 50_000,
    rateBp: 1450, // 14.5% frozen APR
    scheduledCr: 1120, // 280/week
    intervalWeeks: 4,
    status: 'CURRENT',
  });
  createPersonalClaim({
    debtorId: elenaMercerId,
    creditorOrgId: northstar.id,
    principalCr: 24_000,
    rateBp: 1320,
    scheduledCr: 840,
    intervalWeeks: 4,
    status: 'CURRENT',
  });

  // Assign debts to ~76% of working-age adults (split creditors inside families!)
  for (let pid = 2; pid < world.peopleHot.count; pid++) {
    const isMinor = (world.peopleHot.flags[pid] & PersonFlags.MINOR) !== 0;
    if (isMinor) continue; // Children NEVER start with debt!
    if (!rng.bool(0.78)) continue;

    const cOrg = creditorChoices[rng.weightedIndex(creditorWeights)];
    const principalCr = rng.int(12_000, 88_000);
    const rateBp = rng.int(950, 2100); // 9.5% - 21% frozen at collapse
    const weeklySchedCr = Math.round((principalCr * (rateBp / 10000)) / 52 * rng.float(0.85, 1.35));
    const missed = rng.bool(0.14) ? rng.int(1, 4) : 0;
    const status: DebtClaim['status'] = missed >= 4 ? 'DEFAULT' : missed >= 1 ? 'LATE' : 'CURRENT';

    createPersonalClaim({
      debtorId: pid,
      creditorOrgId: cOrg.id,
      principalCr,
      rateBp,
      scheduledCr: Math.max(140, weeklySchedCr) * 4,
      intervalWeeks: 4,
      status,
      missed,
    });

    // Some adults hold a second smaller medical/vehicle claim under a different creditor
    if (rng.bool(0.18)) {
      const cOrg2 = creditorChoices[rng.weightedIndex(creditorWeights)];
      createPersonalClaim({
        debtorId: pid,
        creditorOrgId: cOrg2.id,
        principalCr: rng.int(4_000, 18_000),
        rateBp: rng.int(1100, 1950),
        scheduledCr: rng.int(320, 680),
        intervalWeeks: 4,
      });
    }
  }

  // Corporate debts (separate from personal debts)
  const corpDebtSpecs = [
    { debtor: playerOrg, creditor: meridian, amountCr: 180_000, rateBp: 1050 },
    { debtor: hearthstone, creditor: northstar, amountCr: 220_000, rateBp: 1280 },
    { debtor: ironvale, creditor: meridian, amountCr: 450_000, rateBp: 1120 },
  ];
  for (const cd of corpDebtSpecs) {
    const id = world.claims.length;
    const bal = cr(cd.amountCr);
    world.claims.push({
      id,
      debtorKind: 'org',
      debtorId: cd.debtor.id,
      creditorOrgId: cd.creditor.id,
      originalPrincipal: bal,
      balance: bal,
      rateBp: cd.rateBp,
      scheduledPerCycle: Math.round((bal * (cd.rateBp / 10000)) / 52 * 4 * 1.25),
      intervalWeeks: 4,
      overdue: 0,
      missedInstallments: 0,
      defaultAfterMissed: 4,
      penaltyBp: 0,
      inheritable: false,
      status: 'CURRENT',
      originWeek: -120,
      lastTransferWeek: -120,
      totalCollected: cr(24_000),
      ownerHistory: [{ orgId: cd.creditor.id, fromWeek: -120, pricePaid: bal }],
      balanceHistory: [{ week: 0, balance: bal }],
      paymentHistory: [],
    });
  }

  rebuildDerivedIndexes(world);

  // 6. Derive controlling creditors & assign workers to creditor/open workplaces
  const assignPersonToOrgDept = (pid: number, org: Org, deptIdx: number) => {
    const dept = org.departments[deptIdx];
    if (!dept || dept.headcount >= dept.capacity) return false;
    dept.headcount++;
    world.peopleHot.workplaceId[pid] = org.id;
    world.peopleHot.weeklyWage[pid] = dept.baseWage;
    world.peopleHot.flags[pid] &= ~PersonFlags.UNEMPLOYED;
    addToMapArray(world.workersByOrg, org.id, pid);

    const creditorId = world.peopleHot.creditorId[pid];
    const pol = creditorId >= 0 ? world.orgs[creditorId].policy : org.policy;
    world.assignments.set(pid, {
      personId: pid,
      controllingCreditorId: creditorId,
      workplaceOrgId: org.id,
      departmentId: dept.id,
      role: dept.name,
      weeklyWage: dept.baseWage,
      allocationBp: creditorId >= 0 ? pol.defaultAllocationBp : 0,
      freedomLevel: creditorId >= 0 ? pol.defaultFreedom : 255,
      restrictions: creditorId >= 0 && pol.harshness > 140 ? 1 : 0,
      sinceWeek: -rng.int(12, 160),
      transitionWeeksLeft: 0,
      status: 'ACTIVE',
    });
    world.peopleHot.freedom[pid] = creditorId >= 0 ? pol.defaultFreedom : 255;
    return true;
  };

  for (let pid = 0; pid < world.peopleHot.count; pid++) {
    recomputeControllingCreditor(world, pid, false);
    if ((world.peopleHot.flags[pid] & PersonFlags.MINOR) !== 0) continue;

    const credId = world.peopleHot.creditorId[pid];
    let placed = false;

    // Canonical Daniel Mercer works at Meridian Logistics
    if (pid === danielId) {
      placed = assignPersonToOrgDept(pid, meridian, 0);
    }

    // Creditor assigns debtor to own org if capacity allows
    if (!placed && credId >= 0) {
      const credOrg = world.orgs[credId];
      for (let di = 0; di < credOrg.departments.length; di++) {
        if (credOrg.departments[di].headcount < credOrg.departments[di].capacity) {
          placed = assignPersonToOrgDept(pid, credOrg, di);
          if (placed) break;
        }
      }
    }

    // Otherwise free labor market placement (or small realistic unemployment ~6%)
    if (!placed && rng.bool(0.92)) {
      const shuffledOrgs = [...world.orgs];
      rng.shuffleInPlace(shuffledOrgs);
      for (const o of shuffledOrgs) {
        if (o.kind === 'registry' || o.kind === 'community') continue;
        for (let di = 0; di < o.departments.length; di++) {
          if (o.departments[di].headcount < o.departments[di].capacity) {
            placed = assignPersonToOrgDept(pid, o, di);
            if (placed) break;
          }
        }
        if (placed) break;
      }
    }
  }

  // 7. Seed Community Organizations (New Dawn Cooperative with 18 members — 2 short of 20 so player can watch it cross threshold! — and Mutual Aid Guild with 11)
  const newDawnFund = CentralRegistry.createAccount(
    world,
    'community_fund',
    newDawnOrg.id,
    'New Dawn Cooperative Fund',
    cr(112_000)
  );
  const newDawnComm: CommunityOrg = {
    orgId: newDawnOrg.id,
    name: newDawnOrg.name,
    status: 'FORMING',
    memberIds: [],
    fundAccountId: newDawnFund.id,
    contributions: {},
    governance: { model: 'one-person-one-vote' },
    trust: 185,
    disputes: 0,
    history: { weeks: [0], fund: [cr(112_000)], members: [0], trust: [185] },
  };
  const mutualFund = CentralRegistry.createAccount(
    world,
    'community_fund',
    mutualGuildOrg.id,
    'Mutual Aid Guild Fund',
    cr(42_000)
  );
  const mutualComm: CommunityOrg = {
    orgId: mutualGuildOrg.id,
    name: mutualGuildOrg.name,
    status: 'FORMING',
    memberIds: [],
    fundAccountId: mutualFund.id,
    contributions: {},
    governance: { model: 'weighted' },
    trust: 162,
    disputes: 1,
    history: { weeks: [0], fund: [cr(42_000)], members: [0], trust: [162] },
  };

  for (let pid = 4; pid < world.peopleHot.count; pid++) {
    if ((world.peopleHot.flags[pid] & PersonFlags.MINOR) !== 0) continue;
    if (newDawnComm.memberIds.length < 18 && world.peopleHot.districtId[pid] === 2) {
      newDawnComm.memberIds.push(pid);
      newDawnComm.contributions[pid] = cr(rng.int(1200, 4800));
      world.peopleHot.communityId[pid] = newDawnOrg.id;
      world.peopleHot.organizing[pid] = Math.max(world.peopleHot.organizing[pid], 185);
      if (!newDawnComm.governance.leaderId) newDawnComm.governance.leaderId = pid;
    } else if (mutualComm.memberIds.length < 11 && world.peopleHot.districtId[pid] === 0) {
      mutualComm.memberIds.push(pid);
      mutualComm.contributions[pid] = cr(rng.int(600, 2200));
      world.peopleHot.communityId[pid] = mutualGuildOrg.id;
      world.peopleHot.organizing[pid] = Math.max(world.peopleHot.organizing[pid], 175);
      if (!mutualComm.governance.leaderId) mutualComm.governance.leaderId = pid;
    }
  }
  newDawnComm.history.members[0] = newDawnComm.memberIds.length;
  mutualComm.history.members[0] = mutualComm.memberIds.length;
  world.communities.push(newDawnComm, mutualComm);

  // 8. Compute initial credit grades & equity valuations
  for (let pid = 0; pid < world.peopleHot.count; pid++) {
    computePersonCreditGrade(world, pid);
  }
  for (const org of world.orgs) {
    org.equityValue = valueBusiness(org, world);
    org.history.equity[0] = org.equityValue;
    org.history.workforce[0] = (world.workersByOrg.get(org.id) ?? []).length;
  }

  // 9. Seed initial Debt Market listings (5-7 auctions so Debt Market is immediately interesting!)
  const seedListings: DebtListing[] = [];
  const candidateSellers = [northstar.id, meridian.id, ironvale.id];
  for (const sellerId of candidateSellers) {
    const sellerClaims = (world.claimsByCreditor.get(sellerId) ?? []).filter((cid) => {
      const c = world.claims[cid];
      return c && c.debtorKind === 'person' && !c.listingId && c.debtorId !== danielId;
    });
    for (let k = 0; k < 2 && sellerClaims.length > k; k++) {
      const cid = sellerClaims[rng.int(0, sellerClaims.length - 1)];
      const claim = world.claims[cid];
      if (!claim || claim.listingId !== undefined) continue;
      const sellerOrg = world.orgs[sellerId];
      const est = valueClaim(claim, world, sellerOrg);
      const isFireSale = k === 1 && sellerId === northstar.id;
      const reserve = Math.round(est * (isFireSale ? 0.68 : 0.85));
      const lid = world.nextListingId++;
      claim.listingId = lid;
      seedListings.push({
        id: lid,
        sellerOrgId: sellerId,
        claimIds: [cid],
        mode: 'AUCTION',
        reserve,
        startWeek: 0,
        durationWeeks: rng.int(1, 3),
        urgency: isFireSale ? 0.85 : 0.35,
        status: 'OPEN',
      });
    }
  }
  world.debtListings.push(...seedListings);

  // 10. Seed initial Share Market listings
  const shareCandidates = [meridian, ironvale, sunfield, traders];
  for (const biz of shareCandidates) {
    const reg = world.shareRegisters.get(biz.id);
    if (!reg) continue;
    const lid = world.nextShareListingId++;
    const sl: ShareListing = {
      id: lid,
      businessId: biz.id,
      sellerKind: 'issue',
      sellerHolderKind: 'org',
      sellerHolderId: biz.id,
      sharesOffered: 500,
      pricePerShare: reg.lastSharePrice,
      startWeek: 0,
      durationWeeks: 6,
      status: 'OPEN',
    };
    world.shareListings.push(sl);
  }

  // 11. Initial metrics & welcome event
  world.events.push({
    id: world.nextEventId++,
    week: 0,
    category: 'world',
    severity: 'notable',
    title: 'Post-Collapse Ledger Opens',
    detail: `${playerOrg.name} enters Year ${config.baseYear} with ${world.peopleHot.count} registered residents across 3 districts.`,
    orgId: playerOrg.id,
  });

  world.metrics = computeMetricsSnapshot(world);
  world.metricsHistory.push(world.metrics);
  world.rngState = rng.getState();

  return world;
}

export function createEmptyMetrics(week: number): WorldMetrics {
  return {
    week,
    totalPopulation: 0,
    livingPopulation: 0,
    unemploymentRate: 0,
    defaultRate: 0,
    negAmortShare: 0,
    giniWealth: 0,
    topCreditorShare: 0,
    totalDebtBalance: 0,
    totalMoneySupply: 0,
    debtToMoneyRatio: 0,
    avgPriceIndex: 100,
    shareIndex: 100,
    debtPriceIndexByGrade: { A: 108, B: 96, C: 78, D: 52, E: 26 },
    activeCommunities: 0,
  };
}

export function computeMetricsSnapshot(world: WorldState): WorldMetrics {
  const hot = world.peopleHot;
  let living = 0;
  let adults = 0;
  let unemployed = 0;
  const netWorths: number[] = [];

  for (let pid = 0; pid < hot.count; pid++) {
    if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
    living++;
    if ((hot.flags[pid] & PersonFlags.MINOR) === 0) {
      adults++;
      if (hot.workplaceId[pid] < 0) unemployed++;
    }
    const nw = Math.max(0, hot.wallet[pid] + hot.savings[pid] - hot.totalDebt[pid]);
    netWorths.push(nw);
  }

  // Also include org equity in broader wealth distribution or compute personal wealth Gini
  netWorths.sort((a, b) => a - b);
  let gini = 0;
  const n = netWorths.length;
  if (n > 1) {
    let sum = 0;
    let weightedSum = 0;
    for (let i = 0; i < n; i++) {
      sum += netWorths[i];
      weightedSum += (i + 1) * netWorths[i];
    }
    if (sum > 0) {
      gini = Math.max(0, Math.min(1, (2 * weightedSum) / (n * sum) - (n + 1) / n));
    } else {
      gini = 0.72; // high inequality when nearly everyone has net negative wealth
    }
  }

  let activeClaims = 0;
  let defaultClaims = 0;
  let negAmortClaims = 0;
  let totalDebtBalance = 0;
  const balanceByCreditor = new Map<number, number>();

  for (const c of world.claims) {
    if (c.status === 'SETTLED' || c.balance <= 0) continue;
    activeClaims++;
    totalDebtBalance += c.balance;
    balanceByCreditor.set(c.creditorOrgId, (balanceByCreditor.get(c.creditorOrgId) ?? 0) + c.balance);
    if (c.status === 'DEFAULT') defaultClaims++;
    const weeklyInterest = (c.balance * c.rateBp) / 10000 / 52;
    const lastPay = c.paymentHistory[c.paymentHistory.length - 1];
    const paid = lastPay ? lastPay.paid : c.scheduledPerCycle / Math.max(1, c.intervalWeeks);
    if (weeklyInterest > paid) negAmortClaims++;
  }

  let topCredBal = 0;
  for (const bal of balanceByCreditor.values()) {
    if (bal > topCredBal) topCredBal = bal;
  }

  let totalMoney = 0;
  for (const acc of world.accounts) totalMoney += acc.balance;

  let priceRatioSum = 0;
  let priceCount = 0;
  for (const d of world.districts) {
    for (const g of GOODS) {
      priceRatioSum += (d.prices[g] / cr(GOOD_CATALOG[g].basePriceCr)) * 100;
      priceCount++;
    }
  }

  let shareSum = 0;
  let shareCount = 0;
  for (const reg of world.shareRegisters.values()) {
    shareSum += reg.lastSharePrice;
    shareCount++;
  }

  const activeComms = world.communities.filter(
    (c) => c.status === 'REGISTERED' || c.status === 'ACTIVE'
  ).length;

  return {
    week: world.week,
    totalPopulation: hot.count,
    livingPopulation: living,
    unemploymentRate: adults > 0 ? unemployed / adults : 0,
    defaultRate: activeClaims > 0 ? defaultClaims / activeClaims : 0,
    negAmortShare: activeClaims > 0 ? negAmortClaims / activeClaims : 0,
    giniWealth: Number(gini.toFixed(3)),
    topCreditorShare: totalDebtBalance > 0 ? topCredBal / totalDebtBalance : 0,
    totalDebtBalance,
    totalMoneySupply: totalMoney,
    debtToMoneyRatio: totalMoney > 0 ? Number((totalDebtBalance / totalMoney).toFixed(2)) : 0,
    avgPriceIndex: priceCount > 0 ? Math.round(priceRatioSum / priceCount) : 100,
    shareIndex: shareCount > 0 ? Math.round((shareSum / shareCount) / 100) : 100,
    debtPriceIndexByGrade: world.metrics?.debtPriceIndexByGrade ?? { A: 108, B: 96, C: 78, D: 52, E: 26 },
    activeCommunities: activeComms,
  };
}
