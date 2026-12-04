import { PersonFlags } from '../domain/enums.ts';
import type { EventCategory } from '../domain/enums.ts';
import type { Org, WorldEvent, WorldState } from '../domain/types.ts';
import { addToMapArray, removeFromMapArray } from '../registry/centralRegistry.ts';

export function pushWorldEvent(
  world: WorldState,
  ev: Omit<WorldEvent, 'id' | 'week'>
): void {
  world.events.push({
    id: world.nextEventId++,
    week: world.week,
    ...ev,
  });
  if (world.events.length > 600) {
    world.events.splice(0, world.events.length - 600);
  }
}

export function pushPersonEvent(
  world: WorldState,
  personId: number,
  category: EventCategory,
  title: string,
  detail: string,
  entityId?: number
): void {
  const cold = world.peopleCold[personId];
  if (!cold) return;
  cold.events.push({ week: world.week, category, title, detail, entityId });
  if (cold.events.length > 100) cold.events.shift();
}

export function pushOrgEvent(
  world: WorldState,
  orgId: number,
  category: EventCategory,
  title: string,
  detail: string
): void {
  const org = world.orgs[orgId];
  if (!org) return;
  org.events.push({ week: world.week, category, title, detail });
  if (org.events.length > 120) org.events.shift();
}

export function movePersonToOrgDept(
  world: WorldState,
  personId: number,
  targetOrg: Org,
  deptId: number
): boolean {
  const dept = targetOrg.departments.find((d) => d.id === deptId);
  if (!dept || dept.headcount >= dept.capacity) return false;
  const hot = world.peopleHot;
  if ((hot.flags[personId] & PersonFlags.ALIVE) === 0 || (hot.flags[personId] & PersonFlags.MINOR) !== 0) {
    return false;
  }

  // Vacate old workplace
  const oldOrgId = hot.workplaceId[personId];
  const oldAssign = world.assignments.get(personId);
  if (oldOrgId >= 0) {
    const oldOrg = world.orgs[oldOrgId];
    if (oldOrg && oldAssign && oldAssign.departmentId >= 0) {
      const oldDept = oldOrg.departments.find((d) => d.id === oldAssign.departmentId);
      if (oldDept && oldDept.headcount > 0) oldDept.headcount--;
    }
    removeFromMapArray(world.workersByOrg, oldOrgId, personId);
  }

  // Occupy new workplace
  dept.headcount++;
  hot.workplaceId[personId] = targetOrg.id;
  hot.weeklyWage[personId] = dept.baseWage;
  hot.flags[personId] &= ~PersonFlags.UNEMPLOYED;
  addToMapArray(world.workersByOrg, targetOrg.id, personId);

  const creditorId = hot.creditorId[personId];
  const credOrg = creditorId >= 0 ? world.orgs[creditorId] : undefined;
  world.assignments.set(personId, {
    personId,
    controllingCreditorId: creditorId,
    workplaceOrgId: targetOrg.id,
    departmentId: dept.id,
    role: dept.name,
    weeklyWage: dept.baseWage,
    allocationBp: creditorId >= 0 && credOrg ? credOrg.policy.defaultAllocationBp : 0,
    freedomLevel: creditorId >= 0 && credOrg ? credOrg.policy.defaultFreedom : 255,
    restrictions: creditorId >= 0 && credOrg && credOrg.policy.harshness > 140 ? 1 : 0,
    sinceWeek: world.week,
    transitionWeeksLeft: 0,
    status: 'ACTIVE',
  });
  return true;
}
