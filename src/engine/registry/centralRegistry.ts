import { PersonFlags } from '../domain/enums.ts';
import type { ReasonCode } from '../domain/enums.ts';
import type {
  Account,
  CommunityOrg,
  ShareHolding,
  Transaction,
  WeeklyAccountSummary,
  WorldState,
} from '../domain/types.ts';
import type { Money } from '../core/money.ts';

export interface RegistryResult {
  ok: boolean;
  error?: string;
}

/**
 * Central Registry: the in-world surviving ledger & settlement system.
 * All CR transfers, claim ownership transfers, share transfers, and community
 * registrations MUST flow through this module.
 */
export const CentralRegistry = {
  createAccount(
    world: WorldState,
    ownerKind: Account['ownerKind'],
    ownerId: number,
    label: string,
    initialBalance: Money = 0
  ): Account {
    const id = world.accounts.length;
    const acc: Account = {
      id,
      ownerKind,
      ownerId,
      label,
      balance: initialBalance,
    };
    world.accounts.push(acc);
    if (initialBalance > 0) {
      world.initialSupply += initialBalance;
    }
    return acc;
  },

  transfer(
    world: WorldState,
    fromAccountId: number,
    toAccountId: number,
    amount: Money,
    reason: ReasonCode,
    refId?: number,
    note?: string
  ): RegistryResult {
    if (amount < 0 || !Number.isInteger(amount)) {
      return { ok: false, error: `Invalid transfer amount: ${amount}` };
    }
    if (amount === 0) return { ok: true };
    const from = world.accounts[fromAccountId];
    const to = world.accounts[toAccountId];
    if (!from || !to) {
      return { ok: false, error: 'Missing source or destination account' };
    }
    if (from.balance < amount) {
      return {
        ok: false,
        error: `Insufficient funds in ${from.label}: has ${from.balance}, needs ${amount}`,
      };
    }

    from.balance -= amount;
    to.balance += amount;

    // Keep hot person wallet/savings synced if applicable
    if (from.ownerKind === 'person') {
      if (world.peopleHot.walletAccountId[from.ownerId] === from.id) {
        world.peopleHot.wallet[from.ownerId] = from.balance;
      } else if (world.peopleHot.savingsAccountId[from.ownerId] === from.id) {
        world.peopleHot.savings[from.ownerId] = from.balance;
      }
    }
    if (to.ownerKind === 'person') {
      if (world.peopleHot.walletAccountId[to.ownerId] === to.id) {
        world.peopleHot.wallet[to.ownerId] = to.balance;
      } else if (world.peopleHot.savingsAccountId[to.ownerId] === to.id) {
        world.peopleHot.savings[to.ownerId] = to.balance;
      }
    }

    const tx: Transaction = {
      id: world.nextTxId++,
      week: world.week,
      fromAccountId,
      toAccountId,
      amount,
      reason,
      refId,
      note,
    };
    world.transactions.push(tx);

    // Roll into weekly summaries
    recordAccountSummary(world, fromAccountId, world.week, 0, amount, reason);
    recordAccountSummary(world, toAccountId, world.week, amount, 0, reason);

    // Track player weekly flows
    const playerOrg = world.orgs[world.playerOrgId];
    if (playerOrg) {
      if (toAccountId === playerOrg.accountId) {
        if (reason === 'GOODS_PURCHASE' || reason === 'INPUT_PURCHASE') {
          world.playerWeeklyFlow.salesRevenue += amount;
        } else if (reason === 'WAGE_ALLOCATION' || reason === 'DEBT_PAYMENT' || reason === 'RESTRUCTURE_SETTLE') {
          world.playerWeeklyFlow.repaymentsReceived += amount;
        } else if (reason === 'SHARE_ISSUE' || reason === 'SHARE_TRADE') {
          world.playerWeeklyFlow.shareProceeds += amount;
        }
      }
      if (fromAccountId === playerOrg.accountId) {
        if (reason === 'WAGE_PERMITTED' || reason === 'WAGE_ALLOCATION') {
          world.playerWeeklyFlow.wagesPaid += amount;
        } else if (reason === 'INPUT_PURCHASE') {
          world.playerWeeklyFlow.inputsPaid += amount;
        } else if (reason === 'DEBT_PAYMENT') {
          world.playerWeeklyFlow.debtServicePaid += amount;
        } else if (reason === 'MARKET_FEE' || reason === 'TAX_FEE') {
          world.playerWeeklyFlow.feesAndTaxes += amount;
        } else if (reason === 'CLAIM_SALE') {
          world.playerWeeklyFlow.claimPurchases += amount;
        }
      }
    }

    return { ok: true };
  },

  canOrgBuyDebt(world: WorldState, orgId: number): boolean {
    const org = world.orgs[orgId];
    if (!org || !org.alive) return false;
    if (org.kind === 'business' || org.kind === 'financial') return true;
    if (org.kind === 'community') {
      const comm = world.communities.find((c) => c.orgId === orgId);
      if (!comm) return false;
      if (comm.status !== 'REGISTERED' && comm.status !== 'ACTIVE') return false;
      const fundAcc = world.accounts[comm.fundAccountId];
      return (
        comm.memberIds.length >= world.config.minCommunityMembers &&
        !!fundAcc &&
        fundAcc.balance >= world.config.minCommunityFund
      );
    }
    return false;
  },

  registerCommunity(world: WorldState, community: CommunityOrg): RegistryResult {
    const org = world.orgs[community.orgId];
    if (!org) return { ok: false, error: 'Community org not found' };
    if (community.memberIds.length < world.config.minCommunityMembers) {
      return {
        ok: false,
        error: `Requires at least ${world.config.minCommunityMembers} members (currently ${community.memberIds.length})`,
      };
    }
    const fundAcc = world.accounts[community.fundAccountId];
    if (!fundAcc || fundAcc.balance < world.config.minCommunityFund) {
      return {
        ok: false,
        error: `Starting fund below minimum threshold`,
      };
    }
    community.status = 'REGISTERED';
    community.registeredWeek = world.week;
    org.canBuyDebt = true;
    return { ok: true };
  },

  /**
   * Atomically transfer a claim to a new creditor org with payment & fee settlement.
   * Automatically transfers employment control for personal debtors.
   */
  transferClaim(
    world: WorldState,
    claimId: number,
    newOwnerOrgId: number,
    grossPrice: Money,
    fee: Money
  ): RegistryResult {
    const claim = world.claims[claimId];
    if (!claim) return { ok: false, error: 'Claim not found' };
    if (claim.status === 'SETTLED') return { ok: false, error: 'Cannot transfer settled claim' };
    if (!this.canOrgBuyDebt(world, newOwnerOrgId)) {
      return { ok: false, error: 'Buyer organization is not eligible to hold debt claims' };
    }
    const oldOwnerOrgId = claim.creditorOrgId;
    if (oldOwnerOrgId === newOwnerOrgId) {
      return { ok: false, error: 'Seller and buyer are the same organization' };
    }
    const buyerOrg = world.orgs[newOwnerOrgId];
    const sellerOrg = world.orgs[oldOwnerOrgId];
    const registryOrg = world.orgs[world.registryOperatorOrgId];
    if (!buyerOrg || !sellerOrg || !registryOrg) {
      return { ok: false, error: 'Missing organization record' };
    }

    const buyerAcc = world.accounts[buyerOrg.accountId];
    if (buyerAcc.balance < grossPrice) {
      return { ok: false, error: 'Buyer lacks sufficient CR' };
    }

    const netToSeller = Math.max(0, grossPrice - fee);
    if (netToSeller > 0) {
      const r1 = this.transfer(
        world,
        buyerOrg.accountId,
        sellerOrg.accountId,
        netToSeller,
        'CLAIM_SALE',
        claimId,
        `Claim #${claimId} transfer`
      );
      if (!r1.ok) return r1;
    }
    if (fee > 0) {
      const r2 = this.transfer(
        world,
        buyerOrg.accountId,
        registryOrg.accountId,
        fee,
        'MARKET_FEE',
        claimId,
        `Registry fee on claim #${claimId}`
      );
      if (!r2.ok) return r2;
    }

    // Update claim ownership
    claim.creditorOrgId = newOwnerOrgId;
    claim.lastTransferWeek = world.week;
    claim.listingId = undefined;
    claim.ownerHistory.push({
      orgId: newOwnerOrgId,
      fromWeek: world.week,
      pricePaid: grossPrice,
    });

    // Update claimsByCreditor index
    removeFromMapArray(world.claimsByCreditor, oldOwnerOrgId, claimId);
    addToMapArray(world.claimsByCreditor, newOwnerOrgId, claimId);

    // Recompute controlling creditor if personal debtor
    if (claim.debtorKind === 'person') {
      recomputeControllingCreditor(world, claim.debtorId, true);
    }

    return { ok: true };
  },

  /**
   * Issue new primary shares (company receives CR, existing owners diluted).
   */
  issuePrimaryShares(
    world: WorldState,
    businessId: number,
    buyerKind: ShareHolding['holderKind'],
    buyerId: number,
    buyerName: string,
    buyerAccountId: number,
    newShares: number,
    pricePerShare: Money
  ): RegistryResult {
    const reg = world.shareRegisters.get(businessId);
    const biz = world.orgs[businessId];
    if (!reg || !biz) return { ok: false, error: 'Business share register not found' };
    if (newShares <= 0 || !Number.isInteger(newShares)) {
      return { ok: false, error: 'Share count must be a positive integer' };
    }
    const totalCost = newShares * pricePerShare;
    const payRes = this.transfer(
      world,
      buyerAccountId,
      biz.accountId,
      totalCost,
      'SHARE_ISSUE',
      businessId,
      `Primary issue ${newShares} shares of ${biz.name}`
    );
    if (!payRes.ok) return payRes;

    reg.totalShares += newShares;
    reg.lastSharePrice = pricePerShare;
    const existing = reg.holdings.find(
      (h) => h.holderKind === buyerKind && h.holderId === buyerId
    );
    if (existing) {
      existing.shares += newShares;
    } else {
      reg.holdings.push({
        holderKind: buyerKind,
        holderId: buyerId,
        holderName: buyerName,
        shares: newShares,
      });
    }
    return { ok: true };
  },

  /**
   * Secondary share transfer (seller receives CR, totalShares unchanged).
   */
  transferSecondaryShares(
    world: WorldState,
    businessId: number,
    fromKind: ShareHolding['holderKind'],
    fromId: number,
    fromAccountId: number,
    toKind: ShareHolding['holderKind'],
    toId: number,
    toName: string,
    toAccountId: number,
    shares: number,
    pricePerShare: Money
  ): RegistryResult {
    const reg = world.shareRegisters.get(businessId);
    const biz = world.orgs[businessId];
    if (!reg || !biz) return { ok: false, error: 'Share register not found' };
    const sellerHolding = reg.holdings.find(
      (h) => h.holderKind === fromKind && h.holderId === fromId
    );
    if (!sellerHolding || sellerHolding.shares < shares || shares <= 0) {
      return { ok: false, error: 'Seller lacks shares' };
    }
    const totalCost = shares * pricePerShare;
    const fee = Math.round((totalCost * world.config.marketFeeBp) / 10000);
    const netToSeller = Math.max(0, totalCost - fee);

    if (netToSeller > 0) {
      const r1 = this.transfer(
        world,
        toAccountId,
        fromAccountId,
        netToSeller,
        'SHARE_TRADE',
        businessId,
        `Secondary shares in ${biz.name}`
      );
      if (!r1.ok) return r1;
    }
    if (fee > 0) {
      const regOrg = world.orgs[world.registryOperatorOrgId];
      const r2 = this.transfer(
        world,
        toAccountId,
        regOrg.accountId,
        fee,
        'MARKET_FEE',
        businessId,
        `Share market fee`
      );
      if (!r2.ok) return r2;
    }

    sellerHolding.shares -= shares;
    if (sellerHolding.shares === 0) {
      reg.holdings = reg.holdings.filter((h) => h !== sellerHolding);
    }
    const buyerHolding = reg.holdings.find(
      (h) => h.holderKind === toKind && h.holderId === toId
    );
    if (buyerHolding) {
      buyerHolding.shares += shares;
    } else {
      reg.holdings.push({
        holderKind: toKind,
        holderId: toId,
        holderName: toName,
        shares,
      });
    }
    reg.lastSharePrice = pricePerShare;
    return { ok: true };
  },
};

function recordAccountSummary(
  world: WorldState,
  accountId: number,
  week: number,
  inflow: Money,
  outflow: Money,
  reason: ReasonCode
): void {
  let list = world.accountSummaries.get(accountId);
  if (!list) {
    list = [];
    world.accountSummaries.set(accountId, list);
  }
  let entry: WeeklyAccountSummary | undefined = list[list.length - 1];
  if (!entry || entry.week !== week) {
    entry = { week, inflows: 0, outflows: 0, byReason: {} };
    list.push(entry);
    if (list.length > 52) list.shift();
  }
  entry.inflows += inflow;
  entry.outflows += outflow;
  entry.byReason[reason] = (entry.byReason[reason] ?? 0) + (inflow > 0 ? inflow : outflow);
}

export function addToMapArray(map: Map<number, number[]>, key: number, value: number): void {
  let arr = map.get(key);
  if (!arr) {
    map.set(key, [value]);
    return;
  }
  if (!arr.includes(value)) {
    arr.push(value);
    if (arr.length > 1 && arr[arr.length - 2] > value) {
      arr.sort((a, b) => a - b);
    }
  }
}

export function removeFromMapArray(map: Map<number, number[]>, key: number, value: number): void {
  const arr = map.get(key);
  if (!arr) return;
  const idx = arr.indexOf(value);
  if (idx >= 0) arr.splice(idx, 1);
}

/**
 * Derive a person's controlling creditor from their active claims:
 * owner of the largest outstanding balance (tie-break: earliest acquisition / lowest claim id).
 * Automatically updates PersonHot.creditorId and Assignment.controllingCreditorId.
 */
export function recomputeControllingCreditor(
  world: WorldState,
  personId: number,
  isTransferEvent = false
): void {
  const hot = world.peopleHot;
  const claimIds = world.claimsByDebtor.get(personId) ?? [];
  let totalDebt = 0;
  let bestCreditor = -1;
  let bestBalance = -1;
  let bestTransferWeek = Number.MAX_SAFE_INTEGER;

  for (let i = 0; i < claimIds.length; i++) {
    const c = world.claims[claimIds[i]];
    if (!c || c.status === 'SETTLED' || c.balance <= 0) continue;
    totalDebt += c.balance;
    if (
      c.balance > bestBalance ||
      (c.balance === bestBalance && c.lastTransferWeek < bestTransferWeek)
    ) {
      bestBalance = c.balance;
      bestCreditor = c.creditorOrgId;
      bestTransferWeek = c.lastTransferWeek;
    }
  }

  hot.totalDebt[personId] = totalDebt;
  const prevCreditor = hot.creditorId[personId];
  hot.creditorId[personId] = bestCreditor;

  let assign = world.assignments.get(personId);
  if (bestCreditor === -1) {
    // Person is debt-free! Creditor control ends.
    if (assign) {
      assign.controllingCreditorId = -1;
      assign.allocationBp = 0;
      assign.freedomLevel = 255;
      assign.restrictions = 0;
    }
    hot.freedom[personId] = 255;
    return;
  }

  const creditorOrg = world.orgs[bestCreditor];
  if (!assign) {
    assign = {
      personId,
      controllingCreditorId: bestCreditor,
      workplaceOrgId: hot.workplaceId[personId],
      departmentId: -1,
      role: 'Worker',
      weeklyWage: hot.weeklyWage[personId],
      allocationBp: creditorOrg ? creditorOrg.policy.defaultAllocationBp : 4000,
      freedomLevel: creditorOrg ? creditorOrg.policy.defaultFreedom : 120,
      restrictions: 0,
      sinceWeek: world.week,
      transitionWeeksLeft: 0,
      status: hot.workplaceId[personId] >= 0 ? 'ACTIVE' : 'IDLE',
    };
    world.assignments.set(personId, assign);
  } else {
    assign.controllingCreditorId = bestCreditor;
    if (isTransferEvent && prevCreditor !== bestCreditor) {
      assign.status = 'IN_TRANSITION';
      assign.transitionWeeksLeft = 2;
      hot.flags[personId] |= PersonFlags.IN_TRANSITION;
      // Small trust/stress penalty on sudden creditor transfer
      hot.stress[personId] = Math.min(255, hot.stress[personId] + 18);
      hot.trust[personId] = Math.max(0, hot.trust[personId] - 20);
      if (creditorOrg) {
        assign.allocationBp = Math.min(
          creditorOrg.policy.maxAllocationBp,
          creditorOrg.policy.defaultAllocationBp
        );
        assign.freedomLevel = creditorOrg.policy.defaultFreedom;
        hot.freedom[personId] = creditorOrg.policy.defaultFreedom;
      }
    }
  }
}

export function rebuildDerivedIndexes(world: WorldState): void {
  world.childrenByParent.clear();
  world.claimsByDebtor.clear();
  world.orgClaimsByDebtor.clear();
  world.claimsByCreditor.clear();
  world.workersByOrg.clear();

  const hot = world.peopleHot;
  for (let id = 0; id < hot.count; id++) {
    const pA = hot.parentA[id];
    const pB = hot.parentB[id];
    if (pA >= 0) addToMapArray(world.childrenByParent, pA, id);
    if (pB >= 0 && pB !== pA) addToMapArray(world.childrenByParent, pB, id);

    if ((hot.flags[id] & PersonFlags.ALIVE) !== 0 && hot.workplaceId[id] >= 0) {
      addToMapArray(world.workersByOrg, hot.workplaceId[id], id);
    }
  }

  for (let i = 0; i < world.claims.length; i++) {
    const c = world.claims[i];
    if (c.debtorKind === 'person') {
      addToMapArray(world.claimsByDebtor, c.debtorId, c.id);
    } else {
      addToMapArray(world.orgClaimsByDebtor, c.debtorId, c.id);
    }
    if (c.status !== 'SETTLED') {
      addToMapArray(world.claimsByCreditor, c.creditorOrgId, c.id);
    }
  }
}

export interface InvariantViolation {
  rule: string;
  detail: string;
}

/**
 * Checks core mathematical & systemic invariants (used every turn in tests).
 */
export function checkInvariants(world: WorldState): InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  // 1. Money conservation
  let accountSum = 0;
  for (let i = 0; i < world.accounts.length; i++) {
    const acc = world.accounts[i];
    if (acc.balance < 0) {
      violations.push({
        rule: 'NON_NEGATIVE_ACCOUNT',
        detail: `Account #${acc.id} (${acc.label}) has negative balance ${acc.balance}`,
      });
    }
    accountSum += acc.balance;
  }
  const expectedSupply = world.initialSupply + world.mintedTotal - world.burnedTotal;
  if (accountSum !== expectedSupply) {
    violations.push({
      rule: 'MONEY_CONSERVATION',
      detail: `Sum of accounts (${accountSum}) != expected (${expectedSupply})`,
    });
  }

  // 2. Claim invariants & debtor debt sum
  const openListingClaims = new Set<number>();
  for (const l of world.debtListings) {
    if (l.status === 'OPEN') {
      for (const cid of l.claimIds) {
        if (openListingClaims.has(cid)) {
          violations.push({
            rule: 'SINGLE_OPEN_LISTING',
            detail: `Claim #${cid} appears in multiple open listings`,
          });
        }
        openListingClaims.add(cid);
      }
    }
  }

  const debtSumByPerson = new Float64Array(world.peopleHot.count);
  for (const c of world.claims) {
    if (c.balance < 0) {
      violations.push({
        rule: 'NON_NEGATIVE_CLAIM',
        detail: `Claim #${c.id} has negative balance ${c.balance}`,
      });
    }
    if (c.creditorOrgId < 0 || !world.orgs[c.creditorOrgId]) {
      violations.push({
        rule: 'VALID_CREDITOR',
        detail: `Claim #${c.id} has invalid creditor ${c.creditorOrgId}`,
      });
    }
    if (c.debtorKind === 'person' && c.status !== 'SETTLED') {
      debtSumByPerson[c.debtorId] += c.balance;
    }
  }

  const hot = world.peopleHot;
  for (let pid = 0; pid < hot.count; pid++) {
    if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
    if (Math.abs(hot.totalDebt[pid] - debtSumByPerson[pid]) > 1) {
      violations.push({
        rule: 'DEBT_SUM_SYNC',
        detail: `Person #${pid} cached totalDebt ${hot.totalDebt[pid]} != actual ${debtSumByPerson[pid]}`,
      });
    }
    const assign = world.assignments.get(pid);
    if (assign && assign.controllingCreditorId !== hot.creditorId[pid]) {
      violations.push({
        rule: 'ASSIGNMENT_CREDITOR_SYNC',
        detail: `Person #${pid} assignment creditor ${assign.controllingCreditorId} != hot.creditorId ${hot.creditorId[pid]}`,
      });
    }
  }

  // 3. Share register conservation
  for (const [bizId, reg] of world.shareRegisters.entries()) {
    const sumShares = reg.holdings.reduce((s, h) => s + h.shares, 0);
    if (sumShares !== reg.totalShares) {
      violations.push({
        rule: 'SHARE_CONSERVATION',
        detail: `Business #${bizId} holdings sum ${sumShares} != totalShares ${reg.totalShares}`,
      });
    }
  }

  // 4. Community eligibility invariant
  for (const comm of world.communities) {
    const org = world.orgs[comm.orgId];
    if (org && org.canBuyDebt && comm.memberIds.length < world.config.minCommunityMembers) {
      violations.push({
        rule: 'COMMUNITY_ELIGIBILITY',
        detail: `Community ${comm.name} has canBuyDebt=true with only ${comm.memberIds.length} members`,
      });
    }
  }

  return violations;
}
