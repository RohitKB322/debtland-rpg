import { ageYears, WEEKS_PER_YEAR } from '../core/calendar.ts';
import { cr } from '../core/money.ts';
import type { SeededRNG } from '../core/rng.ts';
import { PersonFlags } from '../domain/enums.ts';
import type { PersonCold } from '../domain/person.ts';
import type { DebtClaim, WorldState } from '../domain/types.ts';
import { pickNameParts, renderName } from '../gen/names.ts';
import {
  addToMapArray,
  CentralRegistry,
  recomputeControllingCreditor,
  removeFromMapArray,
} from '../registry/centralRegistry.ts';
import { computePersonCreditGrade } from '../valuation/creditGrade.ts';
import { pushOrgEvent, pushPersonEvent, pushWorldEvent } from './helpers.ts';

/**
 * Explicit inheritance event triggered when a person dies.
 * - Marks parent deceased and ends employment/household role.
 * - Identifies living biological children, sorted eldest-first, then by id.
 * - Splits each eligible inheritable claim equally among children (centi-CR remainder eldest-first).
 * - Preserves frozen rateBp and creditor ownership; transfers employment control to children's creditor.
 */
export function triggerPersonDeathAndInheritance(world: WorldState, personId: number): void {
  const hot = world.peopleHot;
  if ((hot.flags[personId] & PersonFlags.ALIVE) === 0) return;

  hot.flags[personId] &= ~PersonFlags.ALIVE;
  hot.deathWeek[personId] = world.week;

  // Vacate workplace slot
  const oldOrgId = hot.workplaceId[personId];
  const oldAssign = world.assignments.get(personId);
  if (oldOrgId >= 0) {
    const oldOrg = world.orgs[oldOrgId];
    if (oldOrg && oldAssign && oldAssign.departmentId >= 0) {
      const d = oldOrg.departments.find((dp) => dp.id === oldAssign.departmentId);
      if (d && d.headcount > 0) d.headcount--;
    }
    removeFromMapArray(world.workersByOrg, oldOrgId, personId);
    hot.workplaceId[personId] = -1;
    hot.weeklyWage[personId] = 0;
  }
  if (oldAssign) {
    oldAssign.status = 'IDLE';
    oldAssign.workplaceOrgId = -1;
  }

  // Remove from community membership
  if (hot.communityId[personId] >= 0) {
    const comm = world.communities.find((c) => c.orgId === hot.communityId[personId]);
    if (comm) {
      comm.memberIds = comm.memberIds.filter((m) => m !== personId);
    }
  }

  const personName = world.peopleCold[personId]?.displayName ?? `Person #${personId}`;
  pushPersonEvent(world, personId, 'family', 'Deceased', `${personName} passed away.`);

  // Clear spouse link on surviving spouse (does NOT touch spouse's separate debt!)
  const spouseId = hot.spouseId[personId];
  if (spouseId >= 0 && hot.spouseId[spouseId] === personId) {
    hot.spouseId[spouseId] = -1;
    pushPersonEvent(
      world,
      spouseId,
      'family',
      'Spouse Passed Away',
      `${personName} died. Your own debt and creditor remain separate.`
    );
  }

  // Identify living biological children, ordered eldest-first, then lowest id
  const rawChildren = world.childrenByParent.get(personId) ?? [];
  const livingChildren = rawChildren
    .filter((cid) => (hot.flags[cid] & PersonFlags.ALIVE) !== 0)
    .sort((a, b) => {
      if (hot.birthWeek[a] !== hot.birthWeek[b]) return hot.birthWeek[a] - hot.birthWeek[b];
      return a - b;
    });

  // Read eligible active claims
  const claimIds = [...(world.claimsByDebtor.get(personId) ?? [])];
  let totalInherited = 0;

  if (livingChildren.length > 0) {
    const n = livingChildren.length;
    for (const cid of claimIds) {
      const claim = world.claims[cid];
      if (!claim || !claim.inheritable || claim.status === 'SETTLED' || claim.balance <= 0) {
        continue;
      }

      // Cancel any open listing containing this claim
      if (claim.listingId !== undefined) {
        const listing = world.debtListings.find((l) => l.id === claim.listingId);
        if (listing && listing.status === 'OPEN') listing.status = 'CANCELLED';
        claim.listingId = undefined;
      }

      const origBal = claim.balance;
      const baseShare = Math.floor(origBal / n);
      const remainder = origBal - baseShare * n;
      const baseSched = Math.floor(claim.scheduledPerCycle / n);

      for (let idx = 0; idx < n; idx++) {
        const childId = livingChildren[idx];
        const share = baseShare + (idx < remainder ? 1 : 0);
        if (share <= 0) continue;

        const newClaimId = world.claims.length;
        const inheritedClaim: DebtClaim = {
          id: newClaimId,
          debtorKind: 'person',
          debtorId: childId,
          creditorOrgId: claim.creditorOrgId,
          originalPrincipal: share,
          balance: share,
          rateBp: claim.rateBp, // frozen rate preserved!
          scheduledPerCycle: Math.max(cr(20), baseSched),
          intervalWeeks: claim.intervalWeeks,
          overdue: 0,
          missedInstallments: 0,
          defaultAfterMissed: claim.defaultAfterMissed,
          penaltyBp: claim.penaltyBp,
          inheritable: true,
          inheritedFromClaimId: claim.id,
          inheritedFromPersonId: personId,
          status: 'CURRENT',
          originWeek: world.week,
          lastTransferWeek: world.week,
          totalCollected: 0,
          ownerHistory: [{ orgId: claim.creditorOrgId, fromWeek: world.week, pricePaid: 0 }],
          balanceHistory: [{ week: world.week, balance: share }],
          paymentHistory: [],
        };

        world.claims.push(inheritedClaim);
        addToMapArray(world.claimsByDebtor, childId, newClaimId);
        addToMapArray(world.claimsByCreditor, claim.creditorOrgId, newClaimId);

        const credName = world.orgs[claim.creditorOrgId]?.name ?? 'Creditor';
        pushPersonEvent(
          world,
          childId,
          'debt',
          'Inherited Debt Obligation',
          `Inherited ${Math.round(share / 100).toLocaleString('en-US')} CR from ${personName} (${credName}).`,
          claim.creditorOrgId
        );
      }

      totalInherited += origBal;
      // Mark original claim settled via inheritance transfer
      claim.balance = 0;
      claim.overdue = 0;
      claim.status = 'SETTLED';
      removeFromMapArray(world.claimsByCreditor, claim.creditorOrgId, claim.id);
    }

    for (const childId of livingChildren) {
      recomputeControllingCreditor(world, childId, false);
      computePersonCreditGrade(world, childId);
    }
  }

  hot.totalDebt[personId] = 0;
  hot.creditorId[personId] = -1;

  if (totalInherited > 0) {
    const isImportant = (hot.flags[personId] & PersonFlags.IMPORTANT) !== 0;
    pushWorldEvent(world, {
      category: 'family',
      severity: isImportant || totalInherited > cr(35_000) ? 'notable' : 'info',
      title: `Inheritance: ${personName}`,
      detail: `${Math.round(totalInherited / 100).toLocaleString('en-US')} CR split equally among ${livingChildren.length} child(ren).`,
      personId,
    });
    for (const cid of claimIds) {
      const c = world.claims[cid];
      if (c) {
        pushOrgEvent(
          world,
          c.creditorOrgId,
          'debt',
          'Debtor Inheritance Executed',
          `${personName}'s debt transferred to ${livingChildren.length} child(ren).`
        );
      }
    }
  }
}

/**
 * Phase 1: Ageing, births (capped by populationCap), natural mortality + inheritance.
 */
export function runLifeEventsPhase(world: WorldState, rng: SeededRNG): void {
  const hot = world.peopleHot;
  const currentCount = hot.count;
  let livingCount = 0;
  for (let i = 0; i < currentCount; i++) {
    if ((hot.flags[i] & PersonFlags.ALIVE) !== 0) livingCount++;
  }

  for (let pid = 0; pid < currentCount; pid++) {
    if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;

    const age = ageYears(hot.birthWeek[pid], world.week);

    // Coming of age
    if ((hot.flags[pid] & PersonFlags.MINOR) !== 0 && age >= world.config.workingAgeYears) {
      hot.flags[pid] &= ~PersonFlags.MINOR;
      hot.flags[pid] |= PersonFlags.UNEMPLOYED;
      hot.essentials[pid] = cr(240);
      const cold = world.peopleCold[pid];
      if (cold) cold.formerOccupation = 'Young Adult Entrant';
      pushPersonEvent(world, pid, 'people', 'Came of Working Age', 'Eligible for employment.');
    }

    // Weekly mortality check (very low for young, rising gently after age 65)
    let weeklyDeathProb = 0.00004;
    if (age >= 75) weeklyDeathProb = 0.0022;
    else if (age >= 65) weeklyDeathProb = 0.00075;
    else if (age >= 50) weeklyDeathProb = 0.00022;
    if (hot.health[pid] < 70) weeklyDeathProb *= 2.2;

    if (rng.bool(weeklyDeathProb)) {
      triggerPersonDeathAndInheritance(world, pid);
      livingCount--;
      continue;
    }

    // Weekly birth check for married adults age 21-40 if below population cap
    if (
      livingCount < world.config.populationCap &&
      age >= 21 &&
      age <= 40 &&
      hot.spouseId[pid] > pid &&
      (hot.flags[hot.spouseId[pid]] & PersonFlags.ALIVE) !== 0
    ) {
      const existingKids = world.childrenByParent.get(pid)?.length ?? 0;
      const capSlowdown = 1 - livingCount / (world.config.populationCap * 1.05);
      if (existingKids < 4 && rng.bool(0.0018 * Math.max(0.1, capSlowdown))) {
        const spouseId = hot.spouseId[pid];
        const hhId = hot.householdId[pid];
        const parentCold = world.peopleCold[pid];
        const childId = hot.allocatePerson();
        const nameParts = pickNameParts(
          rng,
          parentCold?.nameParts.culture ?? 0,
          parentCold?.nameParts.last ?? 0
        );
        const displayName = renderName(nameParts);

        const wAcc = CentralRegistry.createAccount(world, 'person', childId, `${displayName} Wallet`, 0);
        const sAcc = CentralRegistry.createAccount(world, 'person', childId, `${displayName} Savings`, 0);

        hot.walletAccountId[childId] = wAcc.id;
        hot.savingsAccountId[childId] = sAcc.id;
        hot.wallet[childId] = 0;
        hot.savings[childId] = 0;
        hot.weeklyWage[childId] = 0;
        hot.essentials[childId] = cr(105);
        hot.totalDebt[childId] = 0;
        hot.creditorId[childId] = -1; // Children ALWAYS start debt-free!
        hot.workplaceId[childId] = -1;
        hot.districtId[childId] = hot.districtId[pid];
        hot.birthWeek[childId] = world.week;
        hot.deathWeek[childId] = -1;
        hot.parentA[childId] = pid;
        hot.parentB[childId] = spouseId;
        hot.spouseId[childId] = -1;
        hot.householdId[childId] = hhId;
        hot.communityId[childId] = -1;
        hot.skill[childId] = rng.int(40, 110);
        hot.efficiency[childId] = rng.int(100, 170);
        hot.health[childId] = rng.int(180, 250);
        hot.energy[childId] = 220;
        hot.stress[childId] = 20;
        hot.trust[childId] = 150;
        hot.satisfaction[childId] = 160;
        hot.freedom[childId] = 255;
        hot.loyalty[childId] = 140;
        hot.organizing[childId] = 40;
        hot.reliability[childId] = 200;
        hot.creditGrade[childId] = 0;
        hot.flags[childId] = PersonFlags.ALIVE | PersonFlags.MINOR;

        const childCold: PersonCold = {
          id: childId,
          nameParts,
          displayName,
          formerOccupation: 'Child / Dependent',
          traits: ['Young'],
          goals: ['Grow up debt-free'],
          relationships: [],
          history: {
            weeks: [world.week],
            wallet: [0],
            totalDebt: [0],
            income: [0],
            stress: [20],
          },
          events: [{ week: world.week, category: 'family', title: 'Born', detail: 'Born debt-free.' }],
        };
        world.peopleCold.push(childCold);

        addToMapArray(world.childrenByParent, pid, childId);
        addToMapArray(world.childrenByParent, spouseId, childId);
        const hh = world.households[hhId];
        if (hh) {
          hh.memberIds.push(childId);
          hh.essentialsWeekly += cr(95);
        }
        world.birthCounter++;
        livingCount++;

        pushPersonEvent(world, pid, 'family', 'Child Born', `${displayName} was born (debt-free).`, childId);
      }
    }

    // Occasional marriage among unmarried adults in same district
    if (
      age >= 20 &&
      age <= 48 &&
      hot.spouseId[pid] < 0 &&
      (hot.flags[pid] & PersonFlags.MINOR) === 0 &&
      rng.bool(0.0005)
    ) {
      // Pick a nearby candidate without O(N^2) scan
      const probe = rng.int(0, currentCount - 1);
      if (
        probe !== pid &&
        (hot.flags[probe] & PersonFlags.ALIVE) !== 0 &&
        (hot.flags[probe] & PersonFlags.MINOR) === 0 &&
        hot.spouseId[probe] < 0 &&
        hot.districtId[probe] === hot.districtId[pid] &&
        hot.parentA[probe] !== pid &&
        hot.parentA[pid] !== probe
      ) {
        const pAge = ageYears(hot.birthWeek[probe], world.week);
        if (Math.abs(pAge - age) <= 10) {
          hot.spouseId[pid] = probe;
          hot.spouseId[probe] = pid;
          pushPersonEvent(
            world,
            pid,
            'family',
            'Married',
            `Married ${world.peopleCold[probe]?.displayName ?? 'resident'}. Debts remain separate.`,
            probe
          );
        }
      }
    }

    // Small seasonal health recovery/drift
    if (world.week % WEEKS_PER_YEAR === 0 && age > 55 && hot.health[pid] > 60) {
      hot.health[pid] = Math.max(40, hot.health[pid] - rng.int(0, 3));
    }
  }
}
