import { PersonHot } from '../domain/person.ts';
import type {
  Assignment,
  ShareRegister,
  WeeklyAccountSummary,
  WorldState,
} from '../domain/types.ts';
import { rebuildDerivedIndexes } from '../registry/centralRegistry.ts';

export const SAVE_SCHEMA_VERSION = 1;

export interface SaveMeta {
  slotId: string;
  name: string;
  isAutosave: boolean;
  generation?: number;
  week: number;
  playerOrgName: string;
  netWorth: number;
  cash: number;
  population: number;
  savedAt: string;
  schemaVersion: number;
  checksum: string;
}

export interface SerializedSnapshot {
  meta: SaveMeta;
  bodyJson: string;
}

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function typedToBase64(arr: ArrayBufferView): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function restoreTyped<T extends ArrayBufferView>(
  b64: string,
  Ctor: { new (buffer: ArrayBuffer, byteOffset: number, length: number): T },
  count: number,
  targetCapacity: number,
  fillVal?: number
): T & { length: number; set: (src: ArrayLike<number>) => void } {
  const bytes = base64ToBytes(b64);
  const srcView = new Ctor(bytes.buffer as ArrayBuffer, bytes.byteOffset, count);
  const fullBytes = new ArrayBuffer(targetCapacity * (srcView.byteLength / Math.max(1, count)));
  const dst = new Ctor(fullBytes, 0, targetCapacity) as T & {
    length: number;
    set: (src: ArrayLike<number>) => void;
    fill?: (v: number) => void;
  };
  if (fillVal !== undefined && typeof dst.fill === 'function') dst.fill(fillVal);
  dst.set(srcView as unknown as ArrayLike<number>);
  return dst;
}

export function serializeWorld(
  world: WorldState,
  slotId: string,
  name: string,
  isAutosave = false,
  generation?: number
): SerializedSnapshot {
  const hot = world.peopleHot;
  const n = hot.count;

  const hotDump = {
    capacity: hot.capacity,
    count: n,
    wallet: typedToBase64(hot.wallet.subarray(0, n)),
    savings: typedToBase64(hot.savings.subarray(0, n)),
    weeklyWage: typedToBase64(hot.weeklyWage.subarray(0, n)),
    essentials: typedToBase64(hot.essentials.subarray(0, n)),
    totalDebt: typedToBase64(hot.totalDebt.subarray(0, n)),
    creditorId: typedToBase64(hot.creditorId.subarray(0, n)),
    workplaceId: typedToBase64(hot.workplaceId.subarray(0, n)),
    districtId: typedToBase64(hot.districtId.subarray(0, n)),
    birthWeek: typedToBase64(hot.birthWeek.subarray(0, n)),
    deathWeek: typedToBase64(hot.deathWeek.subarray(0, n)),
    parentA: typedToBase64(hot.parentA.subarray(0, n)),
    parentB: typedToBase64(hot.parentB.subarray(0, n)),
    spouseId: typedToBase64(hot.spouseId.subarray(0, n)),
    householdId: typedToBase64(hot.householdId.subarray(0, n)),
    communityId: typedToBase64(hot.communityId.subarray(0, n)),
    skill: typedToBase64(hot.skill.subarray(0, n)),
    efficiency: typedToBase64(hot.efficiency.subarray(0, n)),
    health: typedToBase64(hot.health.subarray(0, n)),
    energy: typedToBase64(hot.energy.subarray(0, n)),
    stress: typedToBase64(hot.stress.subarray(0, n)),
    trust: typedToBase64(hot.trust.subarray(0, n)),
    satisfaction: typedToBase64(hot.satisfaction.subarray(0, n)),
    freedom: typedToBase64(hot.freedom.subarray(0, n)),
    loyalty: typedToBase64(hot.loyalty.subarray(0, n)),
    organizing: typedToBase64(hot.organizing.subarray(0, n)),
    reliability: typedToBase64(hot.reliability.subarray(0, n)),
    creditGrade: typedToBase64(hot.creditGrade.subarray(0, n)),
    flags: typedToBase64(hot.flags.subarray(0, n)),
    walletAccountId: typedToBase64(hot.walletAccountId.subarray(0, n)),
    savingsAccountId: typedToBase64(hot.savingsAccountId.subarray(0, n)),
  };

  const body = {
    config: world.config,
    week: world.week,
    rngState: world.rngState,
    playerOrgId: world.playerOrgId,
    playerOwnedOrgIds: world.playerOwnedOrgIds,
    registryOperatorOrgId: world.registryOperatorOrgId,
    mintedTotal: world.mintedTotal,
    burnedTotal: world.burnedTotal,
    initialSupply: world.initialSupply,
    hotDump,
    peopleCold: world.peopleCold,
    households: world.households,
    districts: world.districts,
    orgs: world.orgs,
    accounts: world.accounts,
    claims: world.claims,
    assignments: Array.from(world.assignments.entries()),
    communities: world.communities,
    shareRegisters: Array.from(world.shareRegisters.entries()),
    debtListings: world.debtListings,
    bids: world.bids,
    shareListings: world.shareListings,
    transactions: world.transactions,
    accountSummaries: Array.from(world.accountSummaries.entries()),
    events: world.events,
    nextTxId: world.nextTxId,
    nextEventId: world.nextEventId,
    nextListingId: world.nextListingId,
    nextBidId: world.nextBidId,
    nextShareListingId: world.nextShareListingId,
    birthCounter: world.birthCounter,
    metrics: world.metrics,
    metricsHistory: world.metricsHistory,
    playerWeeklyFlow: world.playerWeeklyFlow,
  };

  const bodyJson = JSON.stringify(body);
  const checksum = fnv1aHex(bodyJson);
  const pOrg = world.orgs[world.playerOrgId];

  const meta: SaveMeta = {
    slotId,
    name,
    isAutosave,
    generation,
    week: world.week,
    playerOrgName: pOrg?.name ?? 'Company',
    netWorth: pOrg?.equityValue ?? 0,
    cash: pOrg ? world.accounts[pOrg.accountId]?.balance ?? 0 : 0,
    population: world.metrics.livingPopulation,
    savedAt: new Date().toISOString(),
    schemaVersion: SAVE_SCHEMA_VERSION,
    checksum,
  };

  return { meta, bodyJson };
}

export function deserializeWorld(snap: SerializedSnapshot): WorldState {
  if (snap.meta.schemaVersion !== SAVE_SCHEMA_VERSION) {
    throw new Error(`Unsupported save schema v${snap.meta.schemaVersion}`);
  }
  const actualChecksum = fnv1aHex(snap.bodyJson);
  if (actualChecksum !== snap.meta.checksum) {
    throw new Error('Save checksum mismatch: file may be corrupted.');
  }

  const raw = JSON.parse(snap.bodyJson);
  const hd = raw.hotDump;
  const cap = Math.max(hd.capacity, hd.count + 128);
  const n = hd.count;

  const hot = new PersonHot(cap);
  hot.count = n;
  hot.wallet = restoreTyped(hd.wallet, Float64Array, n, cap);
  hot.savings = restoreTyped(hd.savings, Float64Array, n, cap);
  hot.weeklyWage = restoreTyped(hd.weeklyWage, Float64Array, n, cap);
  hot.essentials = restoreTyped(hd.essentials, Float64Array, n, cap);
  hot.totalDebt = restoreTyped(hd.totalDebt, Float64Array, n, cap);

  hot.creditorId = restoreTyped(hd.creditorId, Int32Array, n, cap, -1);
  hot.workplaceId = restoreTyped(hd.workplaceId, Int32Array, n, cap, -1);
  hot.districtId = restoreTyped(hd.districtId, Uint8Array, n, cap);
  hot.birthWeek = restoreTyped(hd.birthWeek, Int32Array, n, cap, 0);
  hot.deathWeek = restoreTyped(hd.deathWeek, Int32Array, n, cap, -1);
  hot.parentA = restoreTyped(hd.parentA, Int32Array, n, cap, -1);
  hot.parentB = restoreTyped(hd.parentB, Int32Array, n, cap, -1);
  hot.spouseId = restoreTyped(hd.spouseId, Int32Array, n, cap, -1);
  hot.householdId = restoreTyped(hd.householdId, Int32Array, n, cap, -1);
  hot.communityId = restoreTyped(hd.communityId, Int32Array, n, cap, -1);

  hot.skill = restoreTyped(hd.skill, Uint8Array, n, cap);
  hot.efficiency = restoreTyped(hd.efficiency, Uint8Array, n, cap);
  hot.health = restoreTyped(hd.health, Uint8Array, n, cap);
  hot.energy = restoreTyped(hd.energy, Uint8Array, n, cap);
  hot.stress = restoreTyped(hd.stress, Uint8Array, n, cap);
  hot.trust = restoreTyped(hd.trust, Uint8Array, n, cap);
  hot.satisfaction = restoreTyped(hd.satisfaction, Uint8Array, n, cap);
  hot.freedom = restoreTyped(hd.freedom, Uint8Array, n, cap);
  hot.loyalty = restoreTyped(hd.loyalty, Uint8Array, n, cap);
  hot.organizing = restoreTyped(hd.organizing, Uint8Array, n, cap);
  hot.reliability = restoreTyped(hd.reliability, Uint8Array, n, cap);
  hot.creditGrade = restoreTyped(hd.creditGrade, Uint8Array, n, cap);
  hot.flags = restoreTyped(hd.flags, Uint32Array, n, cap);
  hot.walletAccountId = restoreTyped(hd.walletAccountId, Int32Array, n, cap, -1);
  hot.savingsAccountId = restoreTyped(hd.savingsAccountId, Int32Array, n, cap, -1);

  const world: WorldState = {
    config: raw.config,
    week: raw.week,
    rngState: raw.rngState,
    playerOrgId: raw.playerOrgId,
    playerOwnedOrgIds: raw.playerOwnedOrgIds,
    registryOperatorOrgId: raw.registryOperatorOrgId,
    mintedTotal: raw.mintedTotal,
    burnedTotal: raw.burnedTotal,
    initialSupply: raw.initialSupply,
    peopleHot: hot,
    peopleCold: raw.peopleCold,
    households: raw.households,
    districts: raw.districts,
    orgs: raw.orgs,
    accounts: raw.accounts,
    claims: raw.claims,
    assignments: new Map<number, Assignment>(raw.assignments),
    communities: raw.communities,
    shareRegisters: new Map<number, ShareRegister>(raw.shareRegisters),
    debtListings: raw.debtListings,
    bids: raw.bids,
    shareListings: raw.shareListings,
    transactions: raw.transactions,
    accountSummaries: new Map<number, WeeklyAccountSummary[]>(raw.accountSummaries),
    events: raw.events,
    nextTxId: raw.nextTxId,
    nextEventId: raw.nextEventId,
    nextListingId: raw.nextListingId,
    nextBidId: raw.nextBidId,
    nextShareListingId: raw.nextShareListingId,
    birthCounter: raw.birthCounter,
    childrenByParent: new Map(),
    claimsByDebtor: new Map(),
    orgClaimsByDebtor: new Map(),
    claimsByCreditor: new Map(),
    workersByOrg: new Map(),
    metrics: raw.metrics,
    metricsHistory: raw.metricsHistory,
    playerWeeklyFlow: raw.playerWeeklyFlow,
  };

  rebuildDerivedIndexes(world);
  return world;
}

/** Deterministic state hash for testing save/load round trips and determinism. */
export function worldStateHash(world: WorldState): string {
  const accPart = world.accounts.map((a) => `${a.id}:${a.balance}`).join(',');
  const claimPart = world.claims.map((c) => `${c.id}:${c.creditorOrgId}:${c.balance}:${c.status}`).join(',');
  const popPart = `${world.week}|${world.peopleHot.count}|${world.metrics.totalDebtBalance}|${world.rngState.a}`;
  return fnv1aHex(`${popPart}|${accPart}|${claimPart}`);
}
