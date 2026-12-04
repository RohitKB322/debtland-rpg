import { describe, expect, it } from 'vitest';
import { ageYears } from '../src/engine/core/calendar.ts';
import { cr } from '../src/engine/core/money.ts';
import { PersonFlags } from '../src/engine/domain/enums.ts';
import { generateWorld } from '../src/engine/gen/worldGenerator.ts';
import { CentralRegistry, checkInvariants } from '../src/engine/registry/centralRegistry.ts';

describe('v0.1.0 Foundation: World Gen, Central Registry & Invariants', () => {
  it('generates a deterministic 540-NPC world with zero invariant violations', () => {
    const w1 = generateWorld({ seed: 4242, initialPopulation: 540 });
    const w2 = generateWorld({ seed: 4242, initialPopulation: 540 });

    expect(w1.peopleHot.count).toBe(540);
    expect(w1.peopleHot.totalDebt[0]).toBe(w2.peopleHot.totalDebt[0]);
    expect(w1.initialSupply).toBe(w2.initialSupply);

    const violations = checkInvariants(w1);
    expect(violations).toEqual([]);
  });

  it('includes the canonical Daniel Mercer family, split creditors, and debt-free children', () => {
    const world = generateWorld({ seed: 204901, initialPopulation: 540 });
    const danielName = world.peopleCold[0].displayName;
    expect(danielName).toBe('Daniel Mercer');
    expect(ageYears(world.peopleHot.birthWeek[0], world.week)).toBe(34);
    expect(world.peopleHot.totalDebt[0]).toBe(cr(50_000));

    const meridianId = world.orgs.find((o) => o.name === 'Meridian Holdings')!.id;
    const northstarId = world.orgs.find((o) => o.name === 'Northstar Financial')!.id;
    expect(world.peopleHot.creditorId[0]).toBe(meridianId);

    const spouseId = world.peopleHot.spouseId[0];
    expect(spouseId).toBe(1);
    expect(world.peopleHot.creditorId[spouseId]).toBe(northstarId);

    const children = world.childrenByParent.get(0) ?? [];
    expect(children.length).toBe(2);
    for (const cid of children) {
      expect(world.peopleHot.totalDebt[cid]).toBe(0);
      expect(world.peopleHot.creditorId[cid]).toBe(-1);
      expect((world.peopleHot.flags[cid] & PersonFlags.MINOR) !== 0).toBe(true);
    }
  });

  it('scales world generation cleanly to 3,000 NPCs within budget', () => {
    const t0 = performance.now();
    const world = generateWorld({ seed: 9999, initialPopulation: 3000 });
    const elapsed = performance.now() - t0;

    expect(world.peopleHot.count).toBe(3000);
    expect(checkInvariants(world)).toEqual([]);
    expect(elapsed).toBeLessThan(2000);
  });

  it('enforces community >= 20 members eligibility and transfers employment authority on claim sale', () => {
    const world = generateWorld({ seed: 101, initialPopulation: 540 });
    const newDawn = world.communities.find((c) => c.name === 'New Dawn Cooperative')!;
    expect(newDawn.memberIds.length).toBe(18);
    expect(CentralRegistry.canOrgBuyDebt(world, newDawn.orgId)).toBe(false);

    const regAttempt = CentralRegistry.registerCommunity(world, newDawn);
    expect(regAttempt.ok).toBe(false);

    // Find Daniel's claim and transfer to Northstar
    const danielClaimId = world.claimsByDebtor.get(0)![0];
    const northstarId = world.orgs.find((o) => o.name === 'Northstar Financial')!.id;
    const res = CentralRegistry.transferClaim(world, danielClaimId, northstarId, cr(42_000), cr(630));
    expect(res.ok).toBe(true);
    expect(world.peopleHot.creditorId[0]).toBe(northstarId);
    expect(world.assignments.get(0)?.controllingCreditorId).toBe(northstarId);
    expect(world.assignments.get(0)?.status).toBe('IN_TRANSITION');
    expect(checkInvariants(world)).toEqual([]);
  });
});
