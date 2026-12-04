import { clamp, cr, type Money } from './core/money.ts';
import { SeededRNG } from './core/rng.ts';
import { PersonFlags, type GoodId } from './domain/enums.ts';
import type { CreditorPolicy, ProductionRecipe, WorldEvent, WorldState } from './domain/types.ts';
import {
  CentralRegistry,
  recomputeControllingCreditor,
  removeFromMapArray,
} from './registry/centralRegistry.ts';
import { runDebtAndCorporatePhases } from './systems/debtAndFinance.ts';
import { runDecisionsMarketsAndMetrics } from './systems/decisionsAndMarkets.ts';
import { runEconomyPhases } from './systems/economy.ts';
import { movePersonToOrgDept, pushOrgEvent, pushPersonEvent, pushWorldEvent } from './systems/helpers.ts';
import { runLifeEventsPhase } from './systems/lifeEvents.ts';
import { valueBusiness } from './valuation/claimValuation.ts';

export interface CommandResult {
  ok: boolean;
  error?: string;
  message?: string;
}

export interface WeekTurnResult {
  week: number;
  highlights: WorldEvent[];
  netWorthDelta: Money;
  cashDelta: Money;
}

export function stepWeek(world: WorldState): WeekTurnResult {
  const rng = new SeededRNG(world.rngState);
  const playerOrg = world.orgs[world.playerOrgId];
  const prevCash = playerOrg ? world.accounts[playerOrg.accountId].balance : 0;
  const prevNw = playerOrg ? playerOrg.equityValue : 0;
  const prevEventCount = world.events.length;

  world.playerWeeklyFlow = {
    salesRevenue: 0,
    repaymentsReceived: 0,
    shareProceeds: 0,
    wagesPaid: 0,
    inputsPaid: 0,
    debtServicePaid: 0,
    feesAndTaxes: 0,
    claimPurchases: 0,
  };

  // Phase 0: Calendar
  world.week += 1;

  // Phase 1: Life events & inheritance
  runLifeEventsPhase(world, rng);

  // Phases 2, 3, 4, 5: Production, Goods Markets, Payroll (one wage flow), Household Budgets
  const scratch = runEconomyPhases(world);

  // Phases 6, 7, 8: Debt accrual, Servicing, Corporate finance
  runDebtAndCorporatePhases(world, scratch, new Map());

  // Phases 9..16: Decisions, Intent resolution, Debt/Share markets, Communities, World events, Metrics
  runDecisionsMarketsAndMetrics(world, rng);

  if (playerOrg) {
    playerOrg.equityValue = valueBusiness(playerOrg, world, playerOrg);
  }

  // Trim raw transactions to rolling 26 weeks
  const cutoffWeek = Math.max(0, world.week - 26);
  if (world.transactions.length > 4000) {
    const idx = world.transactions.findIndex((t) => t.week >= cutoffWeek);
    if (idx > 0) world.transactions.splice(0, idx);
  }

  world.rngState = rng.getState();

  const newCash = playerOrg ? world.accounts[playerOrg.accountId].balance : 0;
  const newNw = playerOrg ? playerOrg.equityValue : 0;
  const highlights = world.events.slice(prevEventCount).filter((e) => e.week === world.week).slice(-5);

  return {
    week: world.week,
    highlights,
    netWorthDelta: newNw - prevNw,
    cashDelta: newCash - prevCash,
  };
}

export function fastForward(
  world: WorldState,
  weeks: number,
  stopOnNotable = false,
  onProgress?: (done: number, total: number) => void
): { weeksRun: number; stoppedReason?: string; lastTurn: WeekTurnResult } {
  let lastTurn: WeekTurnResult = {
    week: world.week,
    highlights: [],
    netWorthDelta: 0,
    cashDelta: 0,
  };
  let run = 0;
  let stoppedReason: string | undefined;

  for (let i = 0; i < weeks; i++) {
    lastTurn = stepWeek(world);
    run++;
    if (onProgress && (run % 4 === 0 || run === weeks)) {
      onProgress(run, weeks);
    }
    if (stopOnNotable) {
      const crit = lastTurn.highlights.find((h) => h.severity === 'critical' || h.severity === 'notable');
      if (crit) {
        stoppedReason = crit.title;
        break;
      }
      const pOrg = world.orgs[world.playerOrgId];
      if (pOrg && world.accounts[pOrg.accountId].balance < cr(15_000)) {
        stoppedReason = 'Low Cash Runway Alert';
        break;
      }
    }
  }

  return { weeksRun: run, stoppedReason, lastTurn };
}

export const EngineCommands = {
  placeBid(world: WorldState, listingId: number, amount: Money): CommandResult {
    const bidderOrgId = world.playerOrgId;
    if (!CentralRegistry.canOrgBuyDebt(world, bidderOrgId)) {
      return { ok: false, error: 'Active organization is not eligible to purchase debt claims.' };
    }
    const listing = world.debtListings.find((l) => l.id === listingId);
    if (!listing || listing.status !== 'OPEN') {
      return { ok: false, error: 'Auction listing is no longer open.' };
    }
    if (listing.sellerOrgId === bidderOrgId) {
      return { ok: false, error: 'Cannot bid on your own listing.' };
    }
    if (amount < listing.reserve) {
      return { ok: false, error: 'Bid is below the minimum reserve price.' };
    }
    const buyerOrg = world.orgs[bidderOrgId];
    const cash = world.accounts[buyerOrg.accountId].balance;
    if (cash < amount) {
      return { ok: false, error: 'Insufficient cash in active company account.' };
    }

    const existing = world.bids.find(
      (b) => b.listingId === listingId && b.bidderOrgId === bidderOrgId
    );
    if (existing) {
      existing.amount = amount;
      existing.weekPlaced = world.week;
    } else {
      world.bids.push({
        id: world.nextBidId++,
        listingId,
        bidderOrgId,
        amount,
        weekPlaced: world.week,
      });
    }
    return { ok: true, message: `Sealed bid placed on Auction #${listingId}.` };
  },

  listClaimsForSale(
    world: WorldState,
    claimIds: number[],
    mode: 'AUCTION' | 'FIXED_PRICE',
    durationWeeks: number,
    reserve: Money,
    isFireSale: boolean
  ): CommandResult {
    const sellerOrgId = world.playerOrgId;
    if (claimIds.length === 0) return { ok: false, error: 'Select at least one claim.' };

    for (const cid of claimIds) {
      const c = world.claims[cid];
      if (!c || c.creditorOrgId !== sellerOrgId || c.status === 'SETTLED') {
        return { ok: false, error: `Claim #${cid} is not active in your portfolio.` };
      }
      if (c.listingId !== undefined) {
        return { ok: false, error: `Claim #${cid} is already listed on the Debt Market.` };
      }
      if (world.week - c.lastTransferWeek < world.config.coolOffWeeks) {
        return {
          ok: false,
          error: `Claim #${cid} is within the ${world.config.coolOffWeeks}-week transfer cool-off window.`,
        };
      }
    }

    const lid = world.nextListingId++;
    for (const cid of claimIds) {
      world.claims[cid].listingId = lid;
    }
    world.debtListings.push({
      id: lid,
      sellerOrgId,
      claimIds: [...claimIds],
      mode,
      reserve: Math.max(cr(100), reserve),
      startWeek: world.week,
      durationWeeks: clamp(durationWeeks, 1, 4),
      urgency: isFireSale ? 0.92 : 0.35,
      status: 'OPEN',
    });

    return { ok: true, message: `Listed ${claimIds.length} claim(s) as Auction #${lid}.` };
  },

  cancelListing(world: WorldState, listingId: number): CommandResult {
    const listing = world.debtListings.find((l) => l.id === listingId);
    if (!listing || listing.sellerOrgId !== world.playerOrgId || listing.status !== 'OPEN') {
      return { ok: false, error: 'Cannot cancel this listing.' };
    }
    listing.status = 'CANCELLED';
    for (const cid of listing.claimIds) {
      if (world.claims[cid]) world.claims[cid].listingId = undefined;
    }
    return { ok: true, message: `Listing #${listingId} cancelled.` };
  },

  reassignDebtor(
    world: WorldState,
    personId: number,
    workplaceOrgId: number,
    departmentId: number,
    allocationBp?: number,
    freedomLevel?: number
  ): CommandResult {
    const hot = world.peopleHot;
    if (hot.creditorId[personId] !== world.playerOrgId) {
      return { ok: false, error: 'Your company is not the controlling creditor of this person.' };
    }
    if (!world.playerOwnedOrgIds.includes(workplaceOrgId)) {
      return { ok: false, error: 'Debtors can only be assigned to organizations you control.' };
    }
    const targetOrg = world.orgs[workplaceOrgId];
    if (!targetOrg) return { ok: false, error: 'Target organization not found.' };

    const moved = movePersonToOrgDept(world, personId, targetOrg, departmentId);
    if (!moved) {
      return { ok: false, error: 'No open slot in the selected department.' };
    }
    const assign = world.assignments.get(personId);
    if (assign) {
      if (allocationBp !== undefined) {
        assign.allocationBp = clamp(allocationBp, 0, world.config.maxAllocationBp);
      }
      if (freedomLevel !== undefined) {
        assign.freedomLevel = clamp(freedomLevel, 0, 255);
        hot.freedom[personId] = assign.freedomLevel;
      }
    }
    pushPersonEvent(
      world,
      personId,
      'people',
      'Reassigned by Creditor',
      `Assigned to ${targetOrg.name}.`,
      targetOrg.id
    );
    return { ok: true, message: 'Debtor reassigned.' };
  },

  setCreditorPolicy(world: WorldState, orgId: number, patch: Partial<CreditorPolicy>): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const org = world.orgs[orgId];
    org.policy = {
      ...org.policy,
      ...patch,
      defaultAllocationBp: clamp(
        patch.defaultAllocationBp ?? org.policy.defaultAllocationBp,
        0,
        world.config.maxAllocationBp
      ),
      defaultFreedom: clamp(patch.defaultFreedom ?? org.policy.defaultFreedom, 0, 255),
      harshness: clamp(patch.harshness ?? org.policy.harshness, 0, 255),
    };

    const held = world.claimsByCreditor.get(orgId) ?? [];
    for (const cid of held) {
      const c = world.claims[cid];
      if (!c || c.debtorKind !== 'person' || c.status === 'SETTLED') continue;
      if (world.peopleHot.creditorId[c.debtorId] === orgId) {
        const assign = world.assignments.get(c.debtorId);
        if (assign) {
          assign.allocationBp = org.policy.defaultAllocationBp;
          assign.freedomLevel = org.policy.defaultFreedom;
          world.peopleHot.freedom[c.debtorId] = org.policy.defaultFreedom;
        }
      }
    }

    return { ok: true, message: 'Creditor policy updated and applied to portfolio.' };
  },

  restructureClaim(
    world: WorldState,
    claimId: number,
    forgivenessCr: number,
    newCyclePaymentCr: number,
    newAllocationBp?: number
  ): CommandResult {
    const claim = world.claims[claimId];
    if (!claim || claim.creditorOrgId !== world.playerOrgId || claim.status === 'SETTLED') {
      return { ok: false, error: 'Claim not eligible for restructuring.' };
    }
    if (claim.listingId !== undefined) {
      return { ok: false, error: 'Cannot restructure a claim currently listed for sale.' };
    }

    const forgiveCenti = Math.min(claim.balance - cr(100), Math.max(0, cr(forgivenessCr)));
    if (forgiveCenti > 0) {
      claim.balance -= forgiveCenti;
    }
    if (newCyclePaymentCr > 0) {
      claim.scheduledPerCycle = cr(newCyclePaymentCr);
    }
    claim.overdue = 0;
    claim.missedInstallments = 0;
    claim.status = 'RESTRUCTURED';

    if (claim.debtorKind === 'person') {
      if (newAllocationBp !== undefined) {
        const assign = world.assignments.get(claim.debtorId);
        if (assign && assign.controllingCreditorId === world.playerOrgId) {
          assign.allocationBp = clamp(newAllocationBp, 0, world.config.maxAllocationBp);
        }
      }
      recomputeControllingCreditor(world, claim.debtorId, false);
      world.peopleHot.trust[claim.debtorId] = clamp(world.peopleHot.trust[claim.debtorId] + 15, 0, 255);
      world.peopleHot.stress[claim.debtorId] = clamp(world.peopleHot.stress[claim.debtorId] - 18, 0, 255);
      pushPersonEvent(
        world,
        claim.debtorId,
        'debt',
        'Debt Restructured',
        `Terms revised (frozen rate ${(claim.rateBp / 100).toFixed(2)}% unchanged).`,
        world.playerOrgId
      );
    }

    return { ok: true, message: `Claim #${claimId} restructured (frozen rate preserved).` };
  },

  writeOffClaim(world: WorldState, claimId: number): CommandResult {
    const claim = world.claims[claimId];
    if (!claim || claim.creditorOrgId !== world.playerOrgId || claim.status === 'SETTLED') {
      return { ok: false, error: 'Claim cannot be written off.' };
    }
    claim.status = 'WRITTEN_OFF';
    return { ok: true, message: `Claim #${claimId} marked Written Off (accounting view).` };
  },

  issueNewShares(world: WorldState, newShares: number): CommandResult {
    const biz = world.orgs[world.playerOrgId];
    const reg = world.shareRegisters.get(biz.id);
    if (!reg) return { ok: false, error: 'Company has no share register.' };
    if (newShares <= 0 || newShares > 50_000) return { ok: false, error: 'Invalid share count.' };

    const pricePerShare = Math.max(cr(5), Math.round(reg.lastSharePrice * 0.94));
    const totalNeeded = newShares * pricePerShare;

    const investor = world.orgs.find(
      (o) =>
        o.id !== biz.id &&
        (o.kind === 'financial' || o.kind === 'business') &&
        world.accounts[o.accountId].balance > totalNeeded + o.liquidityTarget
    );
    if (!investor) {
      return { ok: false, error: 'No institutional investor currently has liquidity for this issue size.' };
    }

    const res = CentralRegistry.issuePrimaryShares(
      world,
      biz.id,
      'org',
      investor.id,
      investor.name,
      investor.accountId,
      newShares,
      pricePerShare
    );
    if (!res.ok) return res;

    pushOrgEvent(
      world,
      biz.id,
      'business',
      'Primary Shares Issued',
      `Issued ${newShares.toLocaleString()} shares to ${investor.name} raising ${Math.round(totalNeeded / 100).toLocaleString()} CR.`
    );
    pushWorldEvent(world, {
      category: 'markets',
      severity: 'notable',
      title: `${biz.name} Issued Shares`,
      detail: `Raised ${Math.round(totalNeeded / 100).toLocaleString()} CR; ${investor.name} acquired ${newShares} new shares.`,
      orgId: biz.id,
    });
    return { ok: true, message: `Raised ${Math.round(totalNeeded / 100).toLocaleString()} CR from primary share issue.` };
  },

  buyShares(world: WorldState, businessId: number, shares: number): CommandResult {
    const listing = world.shareListings.find((l) => l.businessId === businessId && l.status === 'OPEN');
    const buyer = world.orgs[world.playerOrgId];
    const biz = world.orgs[businessId];
    if (!buyer || !biz) return { ok: false, error: 'Organization not found.' };
    if (shares <= 0) return { ok: false, error: 'Enter positive share count.' };

    if (listing && shares <= listing.sharesOffered) {
      if (listing.sellerKind === 'issue') {
        const res = CentralRegistry.issuePrimaryShares(
          world,
          businessId,
          'org',
          buyer.id,
          buyer.name,
          buyer.accountId,
          shares,
          listing.pricePerShare
        );
        if (!res.ok) return res;
        listing.sharesOffered -= shares;
        if (listing.sharesOffered <= 0) listing.status = 'SOLD';
        return { ok: true, message: `Bought ${shares} newly issued shares of ${biz.name}.` };
      }
    }

    const reg = world.shareRegisters.get(businessId);
    if (!reg) return { ok: false, error: 'Share register missing.' };
    const sellerHolding = reg.holdings.find(
      (h) => !(h.holderKind === 'org' && h.holderId === buyer.id) && h.shares >= shares
    );
    if (!sellerHolding || sellerHolding.holderKind !== 'org') {
      return { ok: false, error: 'Not enough shares available for secondary purchase.' };
    }
    const sellerOrg = world.orgs[sellerHolding.holderId];
    const res = CentralRegistry.transferSecondaryShares(
      world,
      businessId,
      'org',
      sellerOrg.id,
      sellerOrg.accountId,
      'org',
      buyer.id,
      buyer.name,
      buyer.accountId,
      shares,
      reg.lastSharePrice
    );
    if (!res.ok) return res;
    return { ok: true, message: `Acquired ${shares} shares of ${biz.name} from ${sellerOrg.name}.` };
  },

  donateToCommunity(world: WorldState, communityOrgId: number, amountCr: number): CommandResult {
    const comm = world.communities.find((c) => c.orgId === communityOrgId);
    const playerOrg = world.orgs[world.playerOrgId];
    if (!comm || !playerOrg) return { ok: false, error: 'Community not found.' };
    const amt = cr(amountCr);
    if (amt <= 0) return { ok: false, error: 'Invalid donation amount.' };
    const res = CentralRegistry.transfer(
      world,
      playerOrg.accountId,
      comm.fundAccountId,
      amt,
      'COMMUNITY_CONTRIB',
      comm.orgId,
      `Grant from ${playerOrg.name}`
    );
    if (!res.ok) return res;
    pushWorldEvent(world, {
      category: 'community',
      severity: 'info',
      title: `Grant to ${comm.name}`,
      detail: `${playerOrg.name} contributed ${amountCr.toLocaleString()} CR to community fund.`,
      orgId: comm.orgId,
    });
    return { ok: true, message: `Granted ${amountCr.toLocaleString()} CR to ${comm.name}.` };
  },

  toggleFollowOrg(world: WorldState, orgId: number): CommandResult {
    const org = world.orgs[orgId];
    if (!org) return { ok: false, error: 'Organization not found.' };
    org.followedByPlayer = !org.followedByPlayer;
    return { ok: true, message: org.followedByPlayer ? `Following ${org.name}.` : `Unfollowed ${org.name}.` };
  },

  switchPlayerOrg(world: WorldState, orgId: number): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not own this organization.' };
    }
    world.playerOrgId = orgId;
    return { ok: true, message: `Switched active company to ${world.orgs[orgId].name}.` };
  },

  markAllEventsRead(world: WorldState): CommandResult {
    for (const ev of world.events) ev.read = true;
    return { ok: true };
  },

  setProductionPlan(
    world: WorldState,
    orgId: number,
    outputGood: GoodId,
    intensityBp: number,
    priceMarkupBp: number
  ): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const org = world.orgs[orgId];
    const PRESET_RECIPES: Partial<Record<GoodId, ProductionRecipe>> = {
      bread: { outputGood: 'bread', unitsPerWorkerPerWeek: 115, inputs: { flour: 0.35, water: 0.25, fuel: 0.1 } },
      packaged_food: { outputGood: 'packaged_food', unitsPerWorkerPerWeek: 62, inputs: { flour: 0.28, electricity: 0.22 } },
      flour: { outputGood: 'flour', unitsPerWorkerPerWeek: 88, inputs: { grain: 0.75, electricity: 0.2 } },
      tools: { outputGood: 'tools', unitsPerWorkerPerWeek: 26, inputs: { metal: 0.55, components: 0.25, electricity: 0.45 } },
      water: { outputGood: 'water', unitsPerWorkerPerWeek: 165, inputs: { electricity: 0.12 } },
    };
    const recipe = PRESET_RECIPES[outputGood];
    if (!recipe) {
      return { ok: false, error: 'Unsupported production line.' };
    }
    org.recipe = { ...recipe };
    org.productionIntensityBp = clamp(intensityBp, 0, 10000);
    org.priceMarkupBp = clamp(priceMarkupBp, 8500, 12500);
    return {
      ok: true,
      message: `Production set to ${outputGood.replace('_', ' ')} at ${Math.round(org.productionIntensityBp / 100)}% capacity (${Math.round(org.priceMarkupBp / 100)}% market price).`,
    };
  },

  hireWorker(world: WorldState, personId: number, orgId: number, departmentId: number): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const hot = world.peopleHot;
    if ((hot.flags[personId] & PersonFlags.ALIVE) === 0 || (hot.flags[personId] & PersonFlags.MINOR) !== 0) {
      return { ok: false, error: 'Person is not eligible for employment.' };
    }
    const credId = hot.creditorId[personId];
    if (credId >= 0 && credId !== world.playerOrgId) {
      return { ok: false, error: 'This worker is controlled by another creditor.' };
    }
    const targetOrg = world.orgs[orgId];
    if (!movePersonToOrgDept(world, personId, targetOrg, departmentId)) {
      return { ok: false, error: 'No open capacity slot in this department.' };
    }
    pushPersonEvent(world, personId, 'people', 'Hired', `Hired by ${targetOrg.name}.`, targetOrg.id);
    return { ok: true, message: `Hired ${world.peopleCold[personId]?.displayName ?? 'worker'}.` };
  },

  moveWorkerDepartment(world: WorldState, personId: number, orgId: number, departmentId: number): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const currentWork = world.peopleHot.workplaceId[personId];
    const credId = world.peopleHot.creditorId[personId];
    if (currentWork !== orgId && credId !== world.playerOrgId) {
      return { ok: false, error: 'You can only reassign your own employees or controlled debtors.' };
    }
    const targetOrg = world.orgs[orgId];
    if (!movePersonToOrgDept(world, personId, targetOrg, departmentId)) {
      return { ok: false, error: 'Target department has no open slots.' };
    }
    return { ok: true, message: 'Worker moved to new department.' };
  },

  releaseWorker(world: WorldState, personId: number): CommandResult {
    const hot = world.peopleHot;
    const workOrgId = hot.workplaceId[personId];
    if (!world.playerOwnedOrgIds.includes(workOrgId)) {
      return { ok: false, error: 'Person does not work at your company.' };
    }
    const org = world.orgs[workOrgId];
    const assign = world.assignments.get(personId);
    if (org && assign && assign.departmentId >= 0) {
      const d = org.departments.find((dp) => dp.id === assign.departmentId);
      if (d && d.headcount > 0) d.headcount--;
    }
    removeFromMapArray(world.workersByOrg, workOrgId, personId);
    hot.workplaceId[personId] = -1;
    hot.weeklyWage[personId] = 0;
    hot.flags[personId] |= PersonFlags.UNEMPLOYED;
    if (assign) {
      assign.workplaceOrgId = -1;
      assign.departmentId = -1;
      assign.weeklyWage = 0;
      assign.status = 'IDLE';
    }
    pushPersonEvent(world, personId, 'people', 'Released from Post', `Left ${org.name}.`, org.id);
    return { ok: true, message: `Released ${world.peopleCold[personId]?.displayName ?? 'worker'}.` };
  },

  expandDepartment(world: WorldState, orgId: number, departmentId: number, addSlots = 5): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const org = world.orgs[orgId];
    const dept = org.departments.find((d) => d.id === departmentId);
    if (!dept) return { ok: false, error: 'Department not found.' };
    const cost = cr(addSlots * 4_500);
    const regOrg = world.orgs[world.registryOperatorOrgId];
    const res = CentralRegistry.transfer(
      world,
      org.accountId,
      regOrg.accountId,
      cost,
      'INPUT_PURCHASE',
      org.id,
      `Expand ${dept.name} (+${addSlots} slots)`
    );
    if (!res.ok) return res;
    dept.capacity += addSlots;
    org.productiveAssetsValue += Math.round(cost * 0.85);
    org.equityValue = valueBusiness(org, world, org);
    return { ok: true, message: `Expanded ${dept.name} by +${addSlots} slots.` };
  },

  setDepartmentWage(world: WorldState, orgId: number, departmentId: number, newWageCr: number): CommandResult {
    if (!world.playerOwnedOrgIds.includes(orgId)) {
      return { ok: false, error: 'You do not control this organization.' };
    }
    const org = world.orgs[orgId];
    const dept = org.departments.find((d) => d.id === departmentId);
    if (!dept) return { ok: false, error: 'Department not found.' };
    const clampedWage = cr(clamp(newWageCr, 420, 1500));
    const oldWage = dept.baseWage;
    dept.baseWage = clampedWage;

    const workers = world.workersByOrg.get(orgId) ?? [];
    for (const pid of workers) {
      const assign = world.assignments.get(pid);
      if (assign && assign.departmentId === departmentId) {
        assign.weeklyWage = clampedWage;
        world.peopleHot.weeklyWage[pid] = clampedWage;
        if (clampedWage > oldWage) {
          world.peopleHot.stress[pid] = clamp(world.peopleHot.stress[pid] - 6, 5, 255);
          world.peopleHot.efficiency[pid] = clamp(world.peopleHot.efficiency[pid] + 4, 50, 255);
        } else if (clampedWage < oldWage) {
          world.peopleHot.stress[pid] = clamp(world.peopleHot.stress[pid] + 8, 5, 255);
        }
      }
    }
    return { ok: true, message: `${dept.name} wage set to ${Math.round(clampedWage / 100)} CR/wk.` };
  },

  payDownCorporateDebt(world: WorldState, claimId: number, amountCr: number): CommandResult {
    const claim = world.claims[claimId];
    const playerOrg = world.orgs[world.playerOrgId];
    if (!claim || claim.debtorKind !== 'org' || claim.debtorId !== playerOrg.id || claim.status === 'SETTLED') {
      return { ok: false, error: 'Corporate debt claim not found.' };
    }
    const credOrg = world.orgs[claim.creditorOrgId];
    if (!credOrg) return { ok: false, error: 'Creditor not found.' };

    const pay = Math.min(claim.balance, cr(Math.max(1, amountCr)));
    const res = CentralRegistry.transfer(
      world,
      playerOrg.accountId,
      credOrg.accountId,
      pay,
      'DEBT_PAYMENT',
      claim.id,
      `Voluntary corporate principal paydown`
    );
    if (!res.ok) return res;

    claim.balance -= pay;
    claim.totalCollected += pay;
    claim.overdue = 0;
    claim.missedInstallments = 0;
    if (claim.balance <= 0) {
      claim.balance = 0;
      claim.status = 'SETTLED';
      removeFromMapArray(world.claimsByCreditor, claim.creditorOrgId, claim.id);
    } else {
      // Recalculate proportional weekly installment when principal shrinks meaningfully
      const ratio = claim.balance / Math.max(1, claim.originalPrincipal);
      claim.scheduledPerCycle = Math.max(
        cr(200),
        Math.round((claim.balance * (claim.rateBp / 10000)) / 52 * 4 * (1.2 + (1 - ratio) * 0.1))
      );
    }
    playerOrg.equityValue = valueBusiness(playerOrg, world, playerOrg);
    return {
      ok: true,
      message:
        claim.status === 'SETTLED'
          ? `Corporate debt Claim #${claim.id} fully paid off!`
          : `Paid ${Math.round(pay / 100).toLocaleString()} CR toward Claim #${claim.id}.`,
    };
  },

  // Helper to silence unused removeFromMapArray if needed
  _drop(world: WorldState, orgId: number, claimId: number) {
    removeFromMapArray(world.claimsByCreditor, orgId, claimId);
  },
};
