import { clamp, cr, mulBp, type Money } from '../core/money.ts';
import { GOOD_CATALOG, GOODS, PersonFlags } from '../domain/enums.ts';
import type { GoodId } from '../domain/enums.ts';
import type { Org, WorldState } from '../domain/types.ts';
import { CentralRegistry } from '../registry/centralRegistry.ts';

export interface WeeklyEconomyScratch {
  wageRepaidByClaim: Map<number, Money>;
  orgWeeklyIncome: Map<number, Money>;
  orgWeeklyExpense: Map<number, Money>;
}

/**
 * Phases 2, 3, 4, 5: Production, Goods Markets, Payroll (one wage flow), Household Budgets.
 */
export function runEconomyPhases(world: WorldState): WeeklyEconomyScratch {
  const scratch: WeeklyEconomyScratch = {
    wageRepaidByClaim: new Map(),
    orgWeeklyIncome: new Map(),
    orgWeeklyExpense: new Map(),
  };

  const addOrgInc = (orgId: number, amt: Money) =>
    scratch.orgWeeklyIncome.set(orgId, (scratch.orgWeeklyIncome.get(orgId) ?? 0) + amt);
  const addOrgExp = (orgId: number, amt: Money) =>
    scratch.orgWeeklyExpense.set(orgId, (scratch.orgWeeklyExpense.get(orgId) ?? 0) + amt);

  // Reset district weekly supply/demand trackers
  for (const dist of world.districts) {
    for (const g of GOODS) {
      dist.supply[g] = 0;
      dist.demand[g] = 0;
    }
  }

  // ── PHASE 2: PRODUCTION & INPUT REPLENISHMENT ───────────────────────────
  const hot = world.peopleHot;
  for (const org of world.orgs) {
    if (!org.alive) continue;
    org.lastInputCost = 0;
    org.lastPayroll = 0;
    org.lastRevenue = 0;
    org.lastExpenses = 0;
    org.lastCollections = 0;

    if (!org.recipe) continue;

    const workerIds = world.workersByOrg.get(org.id) ?? [];
    const intensity = clamp((org.productionIntensityBp ?? 10000) / 10000, 0, 1);
    if (workerIds.length === 0 || intensity <= 0) continue;

    let effSum = 0;
    for (let i = 0; i < workerIds.length; i++) {
      effSum += hot.efficiency[workerIds[i]] / 255;
    }
    const avgEff = clamp(effSum / workerIds.length, 0.4, 1.2);
    const targetOutput = Math.floor(
      workerIds.length * org.recipe.unitsPerWorkerPerWeek * avgEff * intensity
    );
    if (targetOutput <= 0) continue;

    let inputRatio = 1.0;
    const dist = world.districts[org.districtId] ?? world.districts[0];

    for (const [goodStr, perUnit] of Object.entries(org.recipe.inputs)) {
      const g = goodStr as GoodId;
      if (!perUnit) continue;
      const needed = Math.ceil(targetOutput * perUnit);
      const have = org.inventory[g] ?? 0;
      dist.demand[g] += Math.max(0, needed - have);

      if (have < needed) {
        const shortfall = needed - have;
        const supplier = findSupplierWithStock(world, g, org.id);
        if (supplier) {
          const markupBp = supplier.priceMarkupBp ?? 10000;
          const price = Math.max(cr(1), mulBp(dist.prices[g], markupBp));
          const orgCash = world.accounts[org.accountId].balance;
          const maxBuyable = Math.floor(orgCash / Math.max(1, price));
          const buyQty = Math.min(shortfall, supplier.inventory[g] ?? 0, maxBuyable);
          if (buyQty > 0) {
            const cost = buyQty * price;
            const res = CentralRegistry.transfer(
              world,
              org.accountId,
              supplier.accountId,
              cost,
              'INPUT_PURCHASE',
              org.id,
              `Buy ${buyQty} ${g}`
            );
            if (res.ok) {
              supplier.inventory[g] = (supplier.inventory[g] ?? 0) - buyQty;
              org.inventory[g] = (org.inventory[g] ?? 0) + buyQty;
              org.lastInputCost += cost;
              addOrgExp(org.id, cost);
              addOrgInc(supplier.id, cost);
            }
          }
        }
      }

      const haveAfter = org.inventory[g] ?? 0;
      const ratio = needed > 0 ? clamp(haveAfter / needed, 0, 1) : 1;
      if (ratio < inputRatio) inputRatio = ratio;
    }

    const actualOutput = Math.floor(targetOutput * inputRatio);
    if (actualOutput > 0) {
      for (const [goodStr, perUnit] of Object.entries(org.recipe.inputs)) {
        const g = goodStr as GoodId;
        if (!perUnit) continue;
        const used = Math.min(org.inventory[g] ?? 0, Math.ceil(actualOutput * perUnit));
        org.inventory[g] = Math.max(0, (org.inventory[g] ?? 0) - used);
      }
      const outG = org.recipe.outputGood;
      org.inventory[outG] = Math.min(50_000, (org.inventory[outG] ?? 0) + actualOutput);
      dist.supply[outG] += actualOutput;
    }
  }

  // ── PHASE 4: PAYROLL & SINGLE WAGE FLOW ─────────────────────────────────
  for (let pid = 0; pid < hot.count; pid++) {
    if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
    if ((hot.flags[pid] & PersonFlags.MINOR) !== 0) continue;

    const workplaceId = hot.workplaceId[pid];
    if (workplaceId < 0) continue;
    const employer = world.orgs[workplaceId];
    if (!employer || !employer.alive) continue;

    const assign = world.assignments.get(pid);
    if (assign && assign.transitionWeeksLeft > 0) {
      assign.transitionWeeksLeft--;
      if (assign.transitionWeeksLeft === 0) {
        assign.status = 'ACTIVE';
        hot.flags[pid] &= ~PersonFlags.IN_TRANSITION;
      }
    }

    const grossTarget = hot.weeklyWage[pid];
    const employerCash = world.accounts[employer.accountId].balance;
    if (employerCash <= 0 || grossTarget <= 0) continue;

    const paidGross = Math.min(grossTarget, employerCash);
    const credId = hot.creditorId[pid];

    let allocation = 0;
    let permitted = paidGross;

    if (credId >= 0 && world.orgs[credId]) {
      const allocBp = clamp(
        assign ? assign.allocationBp : world.orgs[credId].policy.defaultAllocationBp,
        0,
        world.config.maxAllocationBp
      );
      allocation = mulBp(paidGross, allocBp);
      permitted = paidGross - allocation;

      if (allocation > 0) {
        const credOrg = world.orgs[credId];
        const res = CentralRegistry.transfer(
          world,
          employer.accountId,
          credOrg.accountId,
          allocation,
          'WAGE_ALLOCATION',
          pid,
          `Wage allocation`
        );
        if (res.ok) {
          credOrg.lastCollections += allocation;
          addOrgInc(credId, allocation);
          const claimIds = world.claimsByDebtor.get(pid) ?? [];
          let routed = false;
          for (let ci = 0; ci < claimIds.length; ci++) {
            const cl = world.claims[claimIds[ci]];
            if (cl && cl.status !== 'SETTLED' && cl.creditorOrgId === credId) {
              scratch.wageRepaidByClaim.set(
                cl.id,
                (scratch.wageRepaidByClaim.get(cl.id) ?? 0) + allocation
              );
              routed = true;
              break;
            }
          }
          if (!routed && claimIds.length > 0) {
            const firstActive = claimIds.find((id) => world.claims[id]?.status !== 'SETTLED');
            if (firstActive !== undefined) {
              scratch.wageRepaidByClaim.set(
                firstActive,
                (scratch.wageRepaidByClaim.get(firstActive) ?? 0) + allocation
              );
            }
          }
        }
      }
    }

    if (permitted > 0) {
      const wAccId = hot.walletAccountId[pid];
      CentralRegistry.transfer(
        world,
        employer.accountId,
        wAccId,
        permitted,
        'WAGE_PERMITTED',
        pid,
        `Weekly permitted wage`
      );
    }

    employer.lastPayroll += paidGross;
    addOrgExp(employer.id, paidGross);
  }

  // ── PHASE 5 & PHASE 3: HOUSEHOLD BUDGETS & COMPETITIVE GOODS MARKETS ────
  const essentialsGoods: GoodId[] = ['bread', 'water', 'electricity', 'packaged_food', 'fuel'];

  // Distribute demand across ALL sellers in district (weighted by stock & price competitiveness)
  const sellerRotation = new Map<GoodId, number>();

  for (const hh of world.households) {
    let livingMembers = 0;
    let totalWalletAvailable = 0;
    for (let i = 0; i < hh.memberIds.length; i++) {
      const pid = hh.memberIds[i];
      if ((hot.flags[pid] & PersonFlags.ALIVE) !== 0) {
        livingMembers++;
        totalWalletAvailable += hot.wallet[pid];
      }
    }
    if (livingMembers === 0) continue;

    const dist = world.districts[hh.districtId] ?? world.districts[0];
    const targetSpend = Math.min(hh.essentialsWeekly, totalWalletAvailable);
    let spent = 0;

    if (targetSpend > 0) {
      for (const eg of essentialsGoods) {
        const weight = GOOD_CATALOG[eg].essentialWeight;
        const desiredCr = Math.round(targetSpend * (weight / 0.9));
        if (desiredCr <= 0) continue;

        const rot = (sellerRotation.get(eg) ?? 0) + 1;
        sellerRotation.set(eg, rot);
        const seller = findCompetitiveSeller(world, eg, hh.districtId, rot);
        if (!seller) continue;

        const unitPrice = Math.max(cr(1), mulBp(dist.prices[eg], seller.priceMarkupBp ?? 10000));
        const qtyWanted = Math.max(1, Math.floor(desiredCr / Math.max(1, unitPrice)));
        dist.demand[eg] += qtyWanted;

        const qtySold = Math.min(qtyWanted, seller.inventory[eg] ?? 0);
        if (qtySold <= 0) continue;
        const bill = qtySold * unitPrice;

        let collected = 0;
        for (let i = 0; i < hh.memberIds.length && collected < bill; i++) {
          const pid = hh.memberIds[i];
          if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
          const w = hot.wallet[pid];
          if (w <= 0) continue;
          const take = Math.min(w, bill - collected);
          const res = CentralRegistry.transfer(
            world,
            hot.walletAccountId[pid],
            seller.accountId,
            take,
            'GOODS_PURCHASE',
            hh.id,
            `Buy ${eg}`
          );
          if (res.ok) collected += take;
        }
        if (collected > 0) {
          seller.inventory[eg] = Math.max(0, (seller.inventory[eg] ?? 0) - qtySold);
          spent += collected;
          addOrgInc(seller.id, collected);
        }
      }
    }

    hh.lastUnmetEssentials = Math.max(0, hh.essentialsWeekly - spent);

    for (let i = 0; i < hh.memberIds.length; i++) {
      const pid = hh.memberIds[i];
      if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
      if ((hot.flags[pid] & PersonFlags.MINOR) !== 0) continue;
      const buffer = cr(240);
      const w = hot.wallet[pid];
      if (w > buffer) {
        const toSave = Math.floor((w - buffer) * 0.6);
        if (toSave > 0) {
          CentralRegistry.transfer(
            world,
            hot.walletAccountId[pid],
            hot.savingsAccountId[pid],
            toSave,
            'FAMILY_SUPPORT',
            pid,
            'Save surplus'
          );
        }
      }
    }
  }

  // Wholesale & Civic procurement: Retailers & Authorities purchase surplus finished goods from producers
  const wholesaleBuyers = world.orgs.filter(
    (o) => o.alive && (o.sector === 'retail' || o.kind === 'authority' || o.kind === 'registry')
  );
  const tradableGoods: GoodId[] = ['bread', 'packaged_food', 'tools', 'flour', 'grain', 'components'];

  for (const buyer of wholesaleBuyers) {
    const buyerCash = world.accounts[buyer.accountId].balance;
    if (buyerCash < buyer.liquidityTarget * 0.5) continue;

    for (const g of tradableGoods) {
      const curStock = buyer.inventory[g] ?? 0;
      if (curStock > 900) continue;

      for (const producer of world.orgs) {
        if (!producer.alive || producer.id === buyer.id) continue;
        const prodStock = producer.inventory[g] ?? 0;
        if (prodStock < 250) continue;
        const markupBp = producer.priceMarkupBp ?? 10000;
        // High markups deter wholesale buyers
        if (markupBp > 11600) continue;

        const dist = world.districts[producer.districtId] ?? world.districts[0];
        const unitPrice = Math.max(cr(1), mulBp(dist.prices[g], Math.round(markupBp * 0.94)));
        const maxSpend = Math.min(cr(12_000), Math.round((world.accounts[buyer.accountId].balance - buyer.liquidityTarget * 0.35) * 0.15));
        if (maxSpend <= unitPrice * 20) continue;

        const qty = Math.min(Math.floor(prodStock * 0.55), Math.floor(maxSpend / unitPrice), 450);
        if (qty <= 0) continue;
        const bill = qty * unitPrice;
        const res = CentralRegistry.transfer(
          world,
          buyer.accountId,
          producer.accountId,
          bill,
          'GOODS_PURCHASE',
          producer.id,
          `Wholesale ${qty} ${g}`
        );
        if (res.ok) {
          producer.inventory[g] = prodStock - qty;
          buyer.inventory[g] = (buyer.inventory[g] ?? 0) + qty;
          dist.demand[g] += qty;
          addOrgInc(producer.id, bill);
          addOrgExp(buyer.id, bill);
        }
      }
    }
  }

  // Update district prices based on weekly supply vs demand
  for (const dist of world.districts) {
    let idxSum = 0;
    for (const g of GOODS) {
      const sup = dist.supply[g];
      const dem = dist.demand[g];
      const base = cr(GOOD_CATALOG[g].basePriceCr);
      let price = dist.prices[g];
      if (dem > sup * 1.12) {
        price = Math.round(price * 1.015);
      } else if (sup > dem * 1.25) {
        price = Math.round(price * 0.99);
      } else {
        price = Math.round(price * 0.995 + base * 0.005);
      }
      dist.prices[g] = clamp(price, Math.round(base * 0.6), Math.round(base * 2.4));
      idxSum += (dist.prices[g] / base) * 100;
    }
    dist.priceHistory.push({ week: world.week, index: Math.round(idxSum / GOODS.length) });
    if (dist.priceHistory.length > 104) dist.priceHistory.shift();
  }

  // Commit org revenue & expense snapshots
  for (const org of world.orgs) {
    org.lastRevenue = scratch.orgWeeklyIncome.get(org.id) ?? 0;
    org.lastExpenses = scratch.orgWeeklyExpense.get(org.id) ?? 0;
    org.lastProfit = org.lastRevenue - org.lastExpenses;
  }

  return scratch;
}

function findSupplierWithStock(world: WorldState, good: GoodId, excludeOrgId: number): Org | undefined {
  let best: Org | undefined;
  let bestScore = -1;
  for (const org of world.orgs) {
    if (!org.alive || org.id === excludeOrgId) continue;
    const q = org.inventory[good] ?? 0;
    if (q <= 0) continue;
    const markupPenalty = (org.priceMarkupBp ?? 10000) / 10000;
    const score = q / markupPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = org;
    }
  }
  return best;
}

function findCompetitiveSeller(
  world: WorldState,
  good: GoodId,
  districtId: number,
  rotation: number
): Org | undefined {
  const candidates: Org[] = [];
  for (const org of world.orgs) {
    if (!org.alive) continue;
    const q = org.inventory[good] ?? 0;
    if (q <= 0) continue;
    if (org.districtId === districtId) candidates.push(org);
  }
  if (candidates.length === 0) {
    for (const org of world.orgs) {
      if (!org.alive) continue;
      if ((org.inventory[good] ?? 0) > 0) candidates.push(org);
    }
  }
  if (candidates.length === 0) return undefined;
  // Sort by price competitiveness + stock, rotate slightly so multiple local businesses share demand
  candidates.sort((a, b) => {
    const pA = a.priceMarkupBp ?? 10000;
    const pB = b.priceMarkupBp ?? 10000;
    if (Math.abs(pA - pB) > 400) return pA - pB;
    return (b.inventory[good] ?? 0) - (a.inventory[good] ?? 0);
  });
  return candidates[rotation % Math.min(candidates.length, 3)];
}
