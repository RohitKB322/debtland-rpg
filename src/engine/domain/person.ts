import type { Money } from '../core/money.ts';
import type { EventCategory } from './enums.ts';

/**
 * Structure-of-arrays hot storage for all individually simulated people.
 * Supports smooth scaling up to 3,000+ NPCs with zero GC pressure per turn.
 */
export class PersonHot {
  capacity: number;
  count = 0;

  // Economy (centi-CR)
  wallet: Float64Array;
  savings: Float64Array;
  weeklyWage: Float64Array;
  essentials: Float64Array;
  totalDebt: Float64Array;

  // Control and placement
  creditorId: Int32Array; // controlling creditor orgId, -1 = debt-free
  workplaceId: Int32Array; // orgId where assigned/working, -1 = none
  districtId: Uint8Array;

  // Family & household
  birthWeek: Int32Array;
  deathWeek: Int32Array; // -1 if alive
  parentA: Int32Array;
  parentB: Int32Array;
  spouseId: Int32Array;
  householdId: Int32Array;

  // Community
  communityId: Int32Array;

  // State (0-255)
  skill: Uint8Array;
  efficiency: Uint8Array;
  health: Uint8Array;
  energy: Uint8Array;
  stress: Uint8Array;
  trust: Uint8Array;
  satisfaction: Uint8Array;
  freedom: Uint8Array;
  loyalty: Uint8Array;
  organizing: Uint8Array;
  reliability: Uint8Array;
  creditGrade: Uint8Array; // 0..4 => A..E

  // Bitmask flags
  flags: Uint32Array;

  // Account ids mapped 1:1 to Central Registry accounts
  walletAccountId: Int32Array;
  savingsAccountId: Int32Array;

  constructor(initialCapacity = 1024) {
    this.capacity = initialCapacity;
    this.wallet = new Float64Array(initialCapacity);
    this.savings = new Float64Array(initialCapacity);
    this.weeklyWage = new Float64Array(initialCapacity);
    this.essentials = new Float64Array(initialCapacity);
    this.totalDebt = new Float64Array(initialCapacity);

    this.creditorId = new Int32Array(initialCapacity).fill(-1);
    this.workplaceId = new Int32Array(initialCapacity).fill(-1);
    this.districtId = new Uint8Array(initialCapacity);

    this.birthWeek = new Int32Array(initialCapacity);
    this.deathWeek = new Int32Array(initialCapacity).fill(-1);
    this.parentA = new Int32Array(initialCapacity).fill(-1);
    this.parentB = new Int32Array(initialCapacity).fill(-1);
    this.spouseId = new Int32Array(initialCapacity).fill(-1);
    this.householdId = new Int32Array(initialCapacity).fill(-1);

    this.communityId = new Int32Array(initialCapacity).fill(-1);

    this.skill = new Uint8Array(initialCapacity);
    this.efficiency = new Uint8Array(initialCapacity);
    this.health = new Uint8Array(initialCapacity);
    this.energy = new Uint8Array(initialCapacity);
    this.stress = new Uint8Array(initialCapacity);
    this.trust = new Uint8Array(initialCapacity);
    this.satisfaction = new Uint8Array(initialCapacity);
    this.freedom = new Uint8Array(initialCapacity);
    this.loyalty = new Uint8Array(initialCapacity);
    this.organizing = new Uint8Array(initialCapacity);
    this.reliability = new Uint8Array(initialCapacity);
    this.creditGrade = new Uint8Array(initialCapacity);

    this.flags = new Uint32Array(initialCapacity);
    this.walletAccountId = new Int32Array(initialCapacity).fill(-1);
    this.savingsAccountId = new Int32Array(initialCapacity).fill(-1);
  }

  ensureCapacity(needed: number): void {
    if (needed <= this.capacity) return;
    let newCap = this.capacity * 2;
    while (newCap < needed) newCap *= 2;

    const growF64 = (src: Float64Array) => {
      const dst = new Float64Array(newCap);
      dst.set(src);
      return dst;
    };
    const growI32 = (src: Int32Array, fillVal = -1) => {
      const dst = new Int32Array(newCap).fill(fillVal);
      dst.set(src);
      return dst;
    };
    const growU8 = (src: Uint8Array) => {
      const dst = new Uint8Array(newCap);
      dst.set(src);
      return dst;
    };
    const growU32 = (src: Uint32Array) => {
      const dst = new Uint32Array(newCap);
      dst.set(src);
      return dst;
    };

    this.wallet = growF64(this.wallet);
    this.savings = growF64(this.savings);
    this.weeklyWage = growF64(this.weeklyWage);
    this.essentials = growF64(this.essentials);
    this.totalDebt = growF64(this.totalDebt);

    this.creditorId = growI32(this.creditorId, -1);
    this.workplaceId = growI32(this.workplaceId, -1);
    this.districtId = growU8(this.districtId);

    this.birthWeek = growI32(this.birthWeek, 0);
    this.deathWeek = growI32(this.deathWeek, -1);
    this.parentA = growI32(this.parentA, -1);
    this.parentB = growI32(this.parentB, -1);
    this.spouseId = growI32(this.spouseId, -1);
    this.householdId = growI32(this.householdId, -1);
    this.communityId = growI32(this.communityId, -1);

    this.skill = growU8(this.skill);
    this.efficiency = growU8(this.efficiency);
    this.health = growU8(this.health);
    this.energy = growU8(this.energy);
    this.stress = growU8(this.stress);
    this.trust = growU8(this.trust);
    this.satisfaction = growU8(this.satisfaction);
    this.freedom = growU8(this.freedom);
    this.loyalty = growU8(this.loyalty);
    this.organizing = growU8(this.organizing);
    this.reliability = growU8(this.reliability);
    this.creditGrade = growU8(this.creditGrade);

    this.flags = growU32(this.flags);
    this.walletAccountId = growI32(this.walletAccountId, -1);
    this.savingsAccountId = growI32(this.savingsAccountId, -1);

    this.capacity = newCap;
  }

  allocatePerson(): number {
    const id = this.count;
    this.ensureCapacity(id + 1);
    this.count = id + 1;
    return id;
  }
}

export interface PersonNameParts {
  culture: number;
  first: number;
  last: number;
  sex: 'M' | 'F';
}

export interface PersonHistory {
  weeks: number[];
  wallet: Money[];
  totalDebt: Money[];
  income: Money[];
  stress: number[];
}

export interface PersonEventRef {
  week: number;
  category: EventCategory;
  title: string;
  detail: string;
  entityId?: number;
}

export interface PersonCold {
  id: number;
  nameParts: PersonNameParts;
  displayName: string;
  formerOccupation: string;
  traits: string[];
  goals: string[];
  relationships: { otherId: number; kind: 'friend' | 'rival' | 'coworker' | 'family'; quality: number }[];
  history: PersonHistory;
  events: PersonEventRef[];
}
