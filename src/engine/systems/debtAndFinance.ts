import { roundHalfUp, type Money } from '../core/money.ts';
import { PersonFlags } from '../domain/enums.ts';
import type { WorldState } from '../domain/types.ts';
import { CentralRegistry, recomputeControllingCreditor, removeFromMapArray } from '../registry/centralRegistry.ts';
import { valueBusiness } from '../valuation/claimValuation.ts';
import { computePersonCreditGrade } from '../valuation/creditGrade.ts';
import type { WeeklyEconomyScratch } from './economy.ts';
import { pushOrgEvent, pushPersonEvent, pushWorldEvent } from './helpers.ts';

/**
 * Phases 6, 7, 8:
 * - Frozen-rate weekly interest accrual
 * - Debt servicing (wage allocation + voluntary payments) & status transitions
 * - Corporate debt servicing, 4-week valuation refresh, 13-week dividends
 */
export function runDebtAndCorporatePhases(
  world: WorldState,
  scratch: WeeklyEconomyScratch,
  voluntaryPaymentsByClaim: Map<number, Money>
): void {
  const hot = world.peopleHot;
  const affectedDebtors = new Set<number>();

  // ── PHASE 6 & 7: ACCRUAL & SERVICING ────────────────────────────────────
  for (const claim of world.claims) {
    if (claim.status === 'SETTLED' || claim.balance <= 0) continue;

    // 6. Weekly interest capitalized at immutable rateBp
    const interest = roundHalfUp((claim.balance * claim.rateBp) / 10000 / 52);
    claim.balance += interest;

    // 7. Apply payments routed this week
    let paid = 0;
    if (claim.debtorKind === 'person') {
      const wagePaid = scratch.wageRepaidByClaim.get(claim.id) ?? 0;
      const volPaid = voluntaryPaymentsByClaim.get(claim.id) ?? 0;
      paid = Math.min(claim.balance, wagePaid + volPaid);
      affectedDebtors.add(claim.debtorId);
    } else {
      // Corporate debt service
      const debtorOrg = world.orgs[claim.debtorId];
      const creditorOrg = world.orgs[claim.creditorOrgId];
      if (debtorOrg && debtorOrg.alive && creditorOrg) {
        const weeklyDue = roundHalfUp(claim.scheduledPerCycle / Math.max(1, claim.intervalWeeks));
        const cash = world.accounts[debtorOrg.accountId].balance;
        const payAmt = Math.min(claim.balance, weeklyDue, Math.max(0, cash - 1000));
        if (payAmt > 0) {
          const res = CentralRegistry.transfer(
            world,
            debtorOrg.accountId,
            creditorOrg.accountId,
            payAmt,
            'DEBT_PAYMENT',
            claim.id,
            `Corporate debt service`
          );
          if (res.ok) {
            paid = payAmt;
            debtorOrg.lastDebtService += payAmt;
            debtorOrg.lastExpenses += payAmt;
            debtorOrg.lastProfit -= payAmt;
            creditorOrg.lastCollections += payAmt;
            creditorOrg.lastRevenue += payAmt;
            creditorOrg.lastProfit += payAmt;
          }
        }
      }
    }

    claim.balance = Math.max(0, claim.balance - paid);
    claim.totalCollected += paid;

    const expectedWeekly = roundHalfUp(claim.scheduledPerCycle / Math.max(1, claim.intervalWeeks));
    const shortfall = Math.max(0, expectedWeekly - paid);

    if (shortfall > 0) {
      claim.overdue += shortfall;
      if (shortfall > expectedWeekly * 0.25) {
        claim.missedInstallments++;
      }
    } else {
      claim.overdue = Math.max(0, claim.overdue - Math.round(expectedWeekly * 0.5));
      if (claim.missedInstallments > 0) claim.missedInstallments--;
    }

    const prevStatus = claim.status;
    if (claim.balance <= 0) {
      claim.status = 'SETTLED';
      claim.overdue = 0;
      removeFromMapArray(world.claimsByCreditor, claim.creditorOrgId, claim.id);
      if (claim.debtorKind === 'person') {
        const pName = world.peopleCold[claim.debtorId]?.displayName ?? `Person #${claim.debtorId}`;
        pushPersonEvent(world, claim.debtorId, 'debt', 'Debt Settled', `Claim #${claim.id} fully repaid.`, claim.creditorOrgId);
        pushWorldEvent(world, {
          category: 'debt',
          severity: 'info',
          title: `Claim #${claim.id} Settled`,
          detail: `${pName} paid off claim #${claim.id}.`,
          personId: claim.debtorId,
          claimId: claim.id,
        });
      }
    } else if (claim.missedInstallments >= claim.defaultAfterMissed) {
      claim.status = 'DEFAULT';
      if (prevStatus !== 'DEFAULT' && claim.debtorKind === 'person') {
        const pName = world.peopleCold[claim.debtorId]?.displayName ?? `Person #${claim.debtorId}`;
        if (claim.creditorOrgId === world.playerOrgId || (hot.flags[claim.debtorId] & PersonFlags.IMPORTANT) !== 0) {
          pushWorldEvent(world, {
            category: 'debt',
            severity: claim.creditorOrgId === world.playerOrgId ? 'critical' : 'info',
            title: `Claim Default: ${pName}`,
            detail: `Missed ${claim.missedInstallments} installments (${Math.round(claim.balance / 100).toLocaleString('en-US')} CR balance).`,
            personId: claim.debtorId,
            orgId: claim.creditorOrgId,
            claimId: claim.id,
          });
        }
      }
    } else if (claim.missedInstallments >= 1 && claim.status !== 'RESTRUCTURED') {
      claim.status = 'LATE';
    } else if (claim.missedInstallments === 0 && (claim.status === 'LATE' || claim.status === 'DEFAULT')) {
      claim.status = 'CURRENT';
    }

    // Track compact history
    if (world.week % 4 === 0 || claim.status === 'SETTLED') {
      claim.balanceHistory.push({ week: world.week, balance: claim.balance });
      if (claim.balanceHistory.length > 52) claim.balanceHistory.shift();
    }
    claim.paymentHistory.push({ week: world.week, expected: expectedWeekly, paid });
    if (claim.paymentHistory.length > 26) claim.paymentHistory.shift();
  }

  for (const pid of affectedDebtors) {
    recomputeControllingCreditor(world, pid, false);
    computePersonCreditGrade(world, pid);
  }

  // ── PHASE 8: CORPORATE VALUATION & DIVIDENDS ────────────────────────────
  const refreshValuations = world.week % 4 === 0;
  const payDividends = world.week > 0 && world.week % 13 === 0;

  for (const org of world.orgs) {
    if (!org.alive) continue;
    if (refreshValuations) {
      org.equityValue = valueBusiness(org, world);
      const reg = world.shareRegisters.get(org.id);
      if (reg && reg.totalShares > 0) {
        const newPrice = Math.max(100, Math.round(org.equityValue / reg.totalShares));
        reg.lastSharePrice = newPrice;
        reg.priceHistory.push({ week: world.week, price: newPrice });
        if (reg.priceHistory.length > 52) reg.priceHistory.shift();
      }
    }

    if (payDividends && org.isPubliclyListed && org.lastProfit > 0) {
      const reg = world.shareRegisters.get(org.id);
      const cash = world.accounts[org.accountId].balance;
      if (reg && cash > org.liquidityTarget * 1.4) {
        const pool = Math.min(
          Math.round((org.lastProfit * 13 * reg.dividendPayoutBp) / 10000),
          Math.round((cash - org.liquidityTarget) * 0.4)
        );
        if (pool > 1000 && reg.totalShares > 0) {
          let distributed = 0;
          for (const h of reg.holdings) {
            if (h.holderKind === 'org' && h.holderId === org.id) continue; // skip treasury
            const shareAmt = Math.floor((pool * h.shares) / reg.totalShares);
            if (shareAmt <= 0) continue;
            const targetAcc =
              h.holderKind === 'org'
                ? world.orgs[h.holderId]?.accountId
                : world.peopleHot.walletAccountId[h.holderId];
            if (targetAcc !== undefined && targetAcc >= 0) {
              const res = CentralRegistry.transfer(
                world,
                org.accountId,
                targetAcc,
                shareAmt,
                'DIVIDEND',
                org.id,
                `Quarterly dividend from ${org.name}`
              );
              if (res.ok) distributed += shareAmt;
            }
          }
          if (distributed > 0) {
            pushOrgEvent(
              world,
              org.id,
              'business',
              'Quarterly Dividend Paid',
              `Distributed ${Math.round(distributed / 100).toLocaleString('en-US')} CR to shareholders.`
            );
          }
        }
      }
    }
  }
}
