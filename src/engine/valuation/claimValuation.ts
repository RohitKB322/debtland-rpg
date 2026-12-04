import { clamp, cr, toCr, type Money } from '../core/money.ts';
import { PersonFlags } from '../domain/enums.ts';
import type { DebtClaim, Org, WorldState } from '../domain/types.ts';

export interface ClaimValuationBreakdown {
  estimatedValue: Money;
  lowBand: Money;
  highBand: Money;
  ratioToBalance: number;
  hasOpenSlot: boolean;
  projectedWeeklyRepay: Money;
  projectedPayoffWeeks: number | null;
  assumptions: string;
}

/**
 * Estimate what a claim is worth to a specific buyer organization today.
 * Reflects both debtor quality (reliability, wage, efficiency) and buyer control power
 * (allocation policy, harshness penalty, open workplace slot & skill fit, hurdle rate).
 */
export function valueClaimDetailed(
  claim: DebtClaim,
  world: WorldState,
  buyerOrg: Org,
  horizonWeeks = 104
): ClaimValuationBreakdown {
  if (claim.status === 'SETTLED' || claim.balance <= 0) {
    return {
      estimatedValue: 0,
      lowBand: 0,
      highBand: 0,
      ratioToBalance: 0,
      hasOpenSlot: false,
      projectedWeeklyRepay: 0,
      projectedPayoffWeeks: 0,
      assumptions: 'Claim settled',
    };
  }

  // Corporate debt valuation (no employment authority)
  if (claim.debtorKind === 'org') {
    const debtorOrg = world.orgs[claim.debtorId];
    const debtorCash = debtorOrg ? world.accounts[debtorOrg.accountId]?.balance ?? 0 : 0;
    const solvency = debtorOrg && debtorOrg.alive ? clamp(debtorCash / Math.max(1, claim.balance), 0.25, 1.0) : 0.1;
    const est = Math.round(claim.balance * solvency * 0.88);
    return {
      estimatedValue: est,
      lowBand: Math.round(est * 0.85),
      highBand: Math.round(est * 1.12),
      ratioToBalance: est / Math.max(1, claim.balance),
      hasOpenSlot: false,
      projectedWeeklyRepay: Math.round(claim.scheduledPerCycle / Math.max(1, claim.intervalWeeks)),
      projectedPayoffWeeks: null,
      assumptions: 'Corporate obligation (passive cashflow valuation)',
    };
  }

  const hot = world.peopleHot;
  const pid = claim.debtorId;
  const alive = (hot.flags[pid] & PersonFlags.ALIVE) !== 0;
  if (!alive) {
    return {
      estimatedValue: 0,
      lowBand: 0,
      highBand: 0,
      ratioToBalance: 0,
      hasOpenSlot: false,
      projectedWeeklyRepay: 0,
      projectedPayoffWeeks: null,
      assumptions: 'Debtor deceased',
    };
  }

  const wr = claim.rateBp / 10000 / 52;
  const hr = Math.max(0.04, buyerOrg.hurdleRate) / 52;

  // Check if buyerOrg has an open workplace slot (or already employs the debtor)
  let openDept = buyerOrg.departments.find(
    (d) => d.headcount < d.capacity && hot.skill[pid] >= d.skillsWanted * 0.6
  );
  if (!openDept) {
    openDept = buyerOrg.departments.find((d) => d.headcount < d.capacity);
  }
  const alreadyEmployedHere = hot.workplaceId[pid] === buyerOrg.id;
  const hasSlot = alreadyEmployedHere || !!openDept;

  const baseWage = hasSlot
    ? openDept
      ? openDept.baseWage
      : Math.max(cr(650), hot.weeklyWage[pid])
    : Math.max(cr(450), hot.weeklyWage[pid]);

  const allocFrac = clamp(buyerOrg.policy.defaultAllocationBp / 10000, 0.05, 0.8);
  const harshnessNorm = buyerOrg.policy.harshness / 255;
  // Excessive harshness erodes reliability and output
  const harshnessPenalty = clamp(harshnessNorm * 0.28 + Math.max(0, allocFrac - 0.5) * 0.35, 0, 0.55);
  const baseReliability = clamp(hot.reliability[pid] / 255, 0.15, 0.99);
  const effReliability = clamp(baseReliability * (1 - harshnessPenalty * 0.65), 0.1, 0.98);
  const effNorm = clamp((hot.efficiency[pid] / 255) * (1 - harshnessPenalty * 0.5), 0.25, 1.0);

  let bal = claim.balance;
  let pv = 0;
  let payoffWeek: number | null = null;
  let firstWeekRepay = 0;

  for (let w = 1; w <= horizonWeeks && bal > 0; w++) {
    bal = bal + bal * wr;
    const effectiveWage = baseWage * (0.7 + 0.3 * effNorm);
    const maxExtractable = effectiveWage * allocFrac * effReliability;
    const repay = Math.min(maxExtractable, bal);
    if (w === 1) firstWeekRepay = Math.round(repay);
    bal -= repay;

    let cashflow = repay;
    if (hasSlot) {
      // Buyer employs the debtor internally: net gain includes labor surplus up to payoff
      const outputVal = effectiveWage * (1.28 * effNorm);
      const netInternal = Math.max(repay * 0.85, outputVal - effectiveWage * (1 - allocFrac));
      const surplusBonus = Math.max(0, netInternal - repay) * world.config.laborSurplusHaircut;
      cashflow = repay + surplusBonus;
    }

    pv += cashflow / Math.pow(1 + hr, w);
    if (bal <= 1 && payoffWeek === null) {
      payoffWeek = w;
    }
  }

  // Residual terminal recovery if balance remains after 104w
  const residualRecoveryRate = clamp(effReliability * (hasSlot ? 0.55 : 0.35), 0.08, 0.72);
  const residualPv = (bal * residualRecoveryRate) / Math.pow(1 + hr, horizonWeeks);

  const transitionCost = alreadyEmployedHere ? 0 : cr(350);
  const rawEstimate = Math.max(cr(100), Math.round(pv + residualPv - transitionCost));

  const uncertainty = 0.06 + (1 - effReliability) * 0.14;
  return {
    estimatedValue: rawEstimate,
    lowBand: Math.round(rawEstimate * (1 - uncertainty)),
    highBand: Math.round(rawEstimate * (1 + uncertainty)),
    ratioToBalance: rawEstimate / Math.max(1, claim.balance),
    hasOpenSlot: hasSlot,
    projectedWeeklyRepay: firstWeekRepay,
    projectedPayoffWeeks: payoffWeek,
    assumptions: `${Math.round(allocFrac * 100)}% alloc · ${Math.round(effReliability * 100)}% rel · ${hasSlot ? 'Slot available' : 'No internal slot'} · ${Math.round(buyerOrg.hurdleRate * 100)}% hurdle`,
  };
}

export function valueClaim(claim: DebtClaim, world: WorldState, buyerOrg: Org): Money {
  return valueClaimDetailed(claim, world, buyerOrg).estimatedValue;
}

/**
 * Dynamic business equity valuation:
 * PV(expected free cash flow) + cash + inventory + productive assets
 * + recoverable value of claims held - liabilities.
 */
export function valueBusiness(org: Org, world: WorldState, viewerOrg?: Org): Money {
  const cash = world.accounts[org.accountId]?.balance ?? 0;

  let inventoryValue = 0;
  const dist = world.districts[org.districtId];
  if (dist) {
    for (const [goodId, qty] of Object.entries(org.inventory)) {
      if (qty && qty > 0) {
        const price = dist.prices[goodId as keyof typeof dist.prices] ?? cr(10);
        inventoryValue += Math.round(qty * price * 0.7);
      }
    }
  }

  const assets = Math.round(org.productiveAssetsValue * 0.85);

  // Sum recoverable value of claims held by this org (never blind face value!)
  const heldClaimIds = world.claimsByCreditor.get(org.id) ?? [];
  let claimsRecoverable = 0;
  const appraiser = viewerOrg ?? org;
  for (let i = 0; i < heldClaimIds.length; i++) {
    const c = world.claims[heldClaimIds[i]];
    if (!c || c.status === 'SETTLED') continue;
    claimsRecoverable += valueClaim(c, world, appraiser);
  }

  // Corporate debt owed by this org
  const owedClaimIds = world.orgClaimsByDebtor.get(org.id) ?? [];
  let liabilities = 0;
  for (let i = 0; i < owedClaimIds.length; i++) {
    const c = world.claims[owedClaimIds[i]];
    if (c && c.status !== 'SETTLED') liabilities += c.balance;
  }

  // Going-concern PV based on smoothed trailing weekly profit (avoids single-week inventory spikes)
  const recentProfits = org.history.profit.slice(-8);
  const avgHistProfit =
    recentProfits.length > 0
      ? recentProfits.reduce((s, x) => s + x, 0) / recentProfits.length
      : org.lastProfit;
  const smoothedProfit = recentProfits.length > 0 ? avgHistProfit * 0.7 + org.lastProfit * 0.3 : org.lastProfit;
  const annualProfit = smoothedProfit * 52;
  const discount = Math.max(0.12, (viewerOrg?.hurdleRate ?? org.hurdleRate) + (1 - org.infoQuality) * 0.04);
  const goingConcern =
    annualProfit > 0
      ? Math.min(assets + cash + cr(2_500_000), Math.round((annualProfit / discount) * 0.45))
      : Math.round(annualProfit * 1.2);

  const total = cash + inventoryValue + assets + claimsRecoverable + goingConcern - liabilities;
  return Math.max(cr(5_000), toCr(total) > 0 ? Math.round(total) : cr(5_000));
}
