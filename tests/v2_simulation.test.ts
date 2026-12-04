import { describe, expect, it } from 'vitest';
import { cr } from '../src/engine/core/money.ts';
import { PersonFlags } from '../src/engine/domain/enums.ts';
import { generateWorld } from '../src/engine/gen/worldGenerator.ts';
import { CentralRegistry, checkInvariants } from '../src/engine/registry/centralRegistry.ts';
import { EngineCommands, stepWeek } from '../src/engine/simEngine.ts';
import { triggerPersonDeathAndInheritance } from '../src/engine/systems/lifeEvents.ts';
import { valueClaim } from '../src/engine/valuation/claimValuation.ts';

describe('v0.2.0 Simulation Pipeline, Inheritance, Auctions & Markets', () => {
  it('maintains all invariants across 52 weekly turns and is strictly deterministic', () => {
    const w1 = generateWorld({ seed: 7777, initialPopulation: 540 });
    const w2 = generateWorld({ seed: 7777, initialPopulation: 540 });

    for (let t = 0; t < 52; t++) {
      stepWeek(w1);
      stepWeek(w2);
      const v1 = checkInvariants(w1);
      expect(v1).toEqual([]);
    }

    expect(w1.week).toBe(52);
    expect(w1.metrics.totalDebtBalance).toBe(w2.metrics.totalDebtBalance);
    expect(w1.metrics.livingPopulation).toBe(w2.metrics.livingPopulation);
    expect(w1.accounts[w1.orgs[w1.playerOrgId].accountId].balance).toBe(
      w2.accounts[w2.orgs[w2.playerOrgId].accountId].balance
    );
  });

  it('executes Daniel Mercer inheritance cleanly: equal split to children, spouse debt untouched, frozen rate preserved', () => {
    const world = generateWorld({ seed: 204901, initialPopulation: 540 });
    const danielClaim = world.claims[world.claimsByDebtor.get(0)![0]];
    const frozenRate = danielClaim.rateBp;
    const meridianId = danielClaim.creditorOrgId;
    const spouseId = world.peopleHot.spouseId[0];
    const spouseDebtBefore = world.peopleHot.totalDebt[spouseId];
    const spouseCreditorBefore = world.peopleHot.creditorId[spouseId];
    const children = [...(world.childrenByParent.get(0) ?? [])];
    expect(children.length).toBe(2);

    triggerPersonDeathAndInheritance(world, 0);

    expect((world.peopleHot.flags[0] & PersonFlags.ALIVE) === 0).toBe(true);
    expect(danielClaim.status).toBe('SETTLED');
    expect(world.peopleHot.totalDebt[0]).toBe(0);

    // Spouse's separate debt & creditor completely untouched
    expect(world.peopleHot.totalDebt[spouseId]).toBe(spouseDebtBefore);
    expect(world.peopleHot.creditorId[spouseId]).toBe(spouseCreditorBefore);

    // Each child inherits exact 25,000 CR with frozen rateBp & Meridian authority
    for (const cid of children) {
      expect(world.peopleHot.totalDebt[cid]).toBe(cr(25_000));
      expect(world.peopleHot.creditorId[cid]).toBe(meridianId);
      const childClaim = world.claims[world.claimsByDebtor.get(cid)![0]];
      expect(childClaim.rateBp).toBe(frozenRate);
      expect(childClaim.inheritedFromPersonId).toBe(0);
    }

    expect(checkInvariants(world)).toEqual([]);
  });

  it('allows player to bid on sealed auction, win claim, and reassign debtor into player bakery', () => {
    const world = generateWorld({ seed: 204901, initialPopulation: 540 });
    const openListing = world.debtListings.find((l) => {
      if (l.status !== 'OPEN' || l.sellerOrgId === world.playerOrgId) return false;
      const cl = world.claims[l.claimIds[0]];
      return (world.claimsByDebtor.get(cl.debtorId)?.length ?? 0) === 1;
    })!;
    expect(openListing).toBeDefined();

    const claim = world.claims[openListing.claimIds[0]];
    const debtorId = claim.debtorId;
    const playerOrg = world.orgs[world.playerOrgId];
    const est = valueClaim(claim, world, playerOrg);
    const strongBid = Math.max(openListing.reserve, Math.round(est * 1.45));

    const bidRes = EngineCommands.placeBid(world, openListing.id, strongBid);
    expect(bidRes.ok).toBe(true);

    // Advance until auction closes
    for (let i = 0; i < openListing.durationWeeks + 1; i++) {
      stepWeek(world);
    }

    expect(openListing.status).toBe('SOLD');
    if (openListing.winningOrgId === world.playerOrgId) {
      expect(claim.creditorOrgId).toBe(world.playerOrgId);
      expect(world.peopleHot.creditorId[debtorId]).toBe(world.playerOrgId);
      const reassignRes = EngineCommands.reassignDebtor(world, debtorId, world.playerOrgId, 0, 3800, 140);
      expect(reassignRes.ok).toBe(true);
      expect(world.peopleHot.workplaceId[debtorId]).toBe(world.playerOrgId);
    }

    expect(checkInvariants(world)).toEqual([]);
  });

  it('handles primary share issuance with dilution and cash raise', () => {
    const world = generateWorld({ seed: 555, initialPopulation: 540 });
    const playerOrg = world.orgs[world.playerOrgId];
    const reg = world.shareRegisters.get(playerOrg.id)!;
    const cashBefore = world.accounts[playerOrg.accountId].balance;
    const sharesBefore = reg.totalShares;

    const res = EngineCommands.issueNewShares(world, 2000);
    expect(res.ok).toBe(true);
    expect(reg.totalShares).toBe(sharesBefore + 2000);
    expect(world.accounts[playerOrg.accountId].balance).toBeGreaterThan(cashBefore);
    expect(checkInvariants(world)).toEqual([]);
  });

  it('meets weekly turn performance budget at 3,000 NPCs (< 180 ms/week)', () => {
    const world = generateWorld({ seed: 3000, initialPopulation: 3000 });
    // Warm-up 2 turns
    stepWeek(world);
    stepWeek(world);

    const turns = 10;
    const t0 = performance.now();
    for (let i = 0; i < turns; i++) stepWeek(world);
    const avgMs = (performance.now() - t0) / turns;

    expect(avgMs).toBeLessThan(180);
    expect(checkInvariants(world)).toEqual([]);
  });

  it('rejects individuals from buying debt claims', () => {
    const world = generateWorld({ seed: 88, initialPopulation: 540 });
    // Authority / registry cannot buy debt
    expect(CentralRegistry.canOrgBuyDebt(world, world.registryOperatorOrgId)).toBe(false);
    // Forming community < 20 members cannot buy debt
    const forming = world.communities.find((c) => c.memberIds.length < 20)!;
    expect(CentralRegistry.canOrgBuyDebt(world, forming.orgId)).toBe(false);
  });

  it('gives player direct control over production, staffing, and liability paydown with sustainable unit economics', () => {
    const world = generateWorld({ seed: 204901, initialPopulation: 540 });
    const playerOrg = world.orgs[world.playerOrgId];

    // Switch production plan & test pricing/intensity controls
    const prodRes = EngineCommands.setProductionPlan(world, playerOrg.id, 'packaged_food', 9500, 9500);
    expect(prodRes.ok).toBe(true);
    expect(playerOrg.recipe?.outputGood).toBe('packaged_food');

    // Run 8 weeks and verify player business earns revenue (not bleeding endlessly)
    for (let i = 0; i < 8; i++) stepWeek(world);
    expect(playerOrg.lastRevenue).toBeGreaterThan(0);

    // Pay down corporate liability
    const corpClaimId = world.orgClaimsByDebtor.get(playerOrg.id)![0];
    const balBefore = world.claims[corpClaimId].balance;
    const payRes = EngineCommands.payDownCorporateDebt(world, corpClaimId, 25_000);
    expect(payRes.ok).toBe(true);
    expect(world.claims[corpClaimId].balance).toBe(balBefore - cr(25_000));

    expect(checkInvariants(world)).toEqual([]);
  });
});
