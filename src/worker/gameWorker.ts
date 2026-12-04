import type { CreditorPolicy, WorldState } from '../engine/domain/types.ts';
import { generateWorld, type GenerateWorldOptions } from '../engine/gen/worldGenerator.ts';
import { IndexedDbStore } from '../engine/persistence/indexedDbStore.ts';
import {
  deserializeWorld,
  type SaveMeta,
  type SerializedSnapshot,
  serializeWorld,
} from '../engine/persistence/snapshot.ts';
import { QueryService } from '../engine/query/queryService.ts';
import type { PageRequest } from '../engine/query/types.ts';
import { checkInvariants } from '../engine/registry/centralRegistry.ts';
import { EngineCommands, fastForward, stepWeek } from '../engine/simEngine.ts';
import type { Money } from '../engine/core/money.ts';
import type { GoodId } from '../engine/domain/enums.ts';
import type { EngineRpcMethods, RpcRequest } from './protocol.ts';

export class GameEngineHost implements EngineRpcMethods {
  private world: WorldState | null = null;
  private queryCache = new Map<string, unknown>();
  private cacheWeek = -1;
  private onProgress?: (done: number, total: number) => void;
  private onSaveStatus?: (status: 'saving' | 'saved' | 'error') => void;

  constructor(callbacks?: {
    onProgress?: (done: number, total: number) => void;
    onSaveStatus?: (status: 'saving' | 'saved' | 'error') => void;
  }) {
    this.onProgress = callbacks?.onProgress;
    this.onSaveStatus = callbacks?.onSaveStatus;
  }

  private ensureWorld(): WorldState {
    if (!this.world) {
      this.world = generateWorld();
    }
    return this.world;
  }

  private clearCacheIfStale(): void {
    const w = this.ensureWorld();
    if (this.cacheWeek !== w.week) {
      this.queryCache.clear();
      this.cacheWeek = w.week;
    }
  }

  private invalidateCache(): void {
    this.queryCache.clear();
    this.cacheWeek = this.world?.week ?? -1;
  }

  private cached<T>(key: string, compute: () => T): T {
    this.clearCacheIfStale();
    if (this.queryCache.has(key)) {
      return this.queryCache.get(key) as T;
    }
    const val = compute();
    this.queryCache.set(key, val);
    return val;
  }

  private async maybeAutosave(): Promise<void> {
    const w = this.world;
    if (!w) return;
    if (w.week > 0 && w.week % w.config.autosaveIntervalWeeks === 0) {
      try {
        this.onSaveStatus?.('saving');
        await IndexedDbStore.saveRollingAutosave(w);
        this.onSaveStatus?.('saved');
      } catch {
        this.onSaveStatus?.('error');
      }
    }
  }

  async initOrResume(opts?: GenerateWorldOptions) {
    await IndexedDbStore.requestPersistence();
    const saves = await IndexedDbStore.listSaves();
    const latestAuto = saves.find((s) => s.isAutosave) ?? saves[0];
    if (latestAuto) {
      try {
        const loaded = await IndexedDbStore.loadSlot(latestAuto.slotId);
        this.world = loaded.world;
        this.invalidateCache();
        return {
          summary: QueryService.getDashboardSummary(this.world),
          resumedFrom: loaded.usedFallback ?? latestAuto.name,
        };
      } catch {
        // Fall through to fresh world
      }
    }
    this.world = generateWorld(opts);
    this.invalidateCache();
    return { summary: QueryService.getDashboardSummary(this.world) };
  }

  async newGame(opts?: GenerateWorldOptions) {
    this.world = generateWorld(opts);
    this.invalidateCache();
    try {
      this.onSaveStatus?.('saving');
      await IndexedDbStore.saveRollingAutosave(this.world);
      this.onSaveStatus?.('saved');
    } catch {
      this.onSaveStatus?.('error');
    }
    return QueryService.getDashboardSummary(this.world);
  }

  async endWeek() {
    const w = this.ensureWorld();
    const turn = stepWeek(w);
    this.invalidateCache();
    await this.maybeAutosave();
    return { turn, summary: QueryService.getDashboardSummary(w) };
  }

  async fastForward(weeks: number, stopOnNotable: boolean) {
    const w = this.ensureWorld();
    const res = fastForward(w, weeks, stopOnNotable, (done, total) => {
      this.onProgress?.(done, total);
    });
    this.invalidateCache();
    try {
      this.onSaveStatus?.('saving');
      await IndexedDbStore.saveRollingAutosave(w);
      this.onSaveStatus?.('saved');
    } catch {
      this.onSaveStatus?.('error');
    }
    return { ...res, summary: QueryService.getDashboardSummary(w) };
  }

  async getDashboard() {
    const w = this.ensureWorld();
    return this.cached('dashboard', () => QueryService.getDashboardSummary(w));
  }

  async getPeoplePage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`people:${JSON.stringify(req)}`, () => QueryService.getPeoplePage(w, req));
  }

  async getPersonDetail(personId: number) {
    const w = this.ensureWorld();
    return this.cached(`person:${personId}`, () => QueryService.getPersonDetail(w, personId));
  }

  async getPortfolioPage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`portfolio:${JSON.stringify(req)}`, () => QueryService.getPortfolioPage(w, req));
  }

  async getClaimDetail(claimId: number) {
    const w = this.ensureWorld();
    return this.cached(`claim:${claimId}`, () => QueryService.getClaimDetail(w, claimId));
  }

  async getDebtMarketPage(tab: 'browse' | 'my_listings' | 'my_bids' | 'results', req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`dm:${tab}:${JSON.stringify(req)}`, () =>
      QueryService.getDebtMarketPage(w, tab, req)
    );
  }

  async getAuctionDetail(listingId: number) {
    const w = this.ensureWorld();
    return this.cached(`auction:${listingId}`, () => QueryService.getAuctionDetail(w, listingId));
  }

  async getOrgsPage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`orgs:${JSON.stringify(req)}`, () => QueryService.getOrgsPage(w, req));
  }

  async getOrgDetail(orgId: number) {
    const w = this.ensureWorld();
    return this.cached(`org:${orgId}`, () => QueryService.getOrgDetail(w, orgId));
  }

  async getAvailableWorkers(search = '') {
    const w = this.ensureWorld();
    return QueryService.getAvailableWorkers(w, search);
  }

  async previewPolicyImpact(orgId: number, allocationBp: number, freedom: number, harshness: number) {
    const w = this.ensureWorld();
    return QueryService.previewPolicyImpact(w, orgId, allocationBp, freedom, harshness);
  }

  async getCommunitiesPage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`comms:${JSON.stringify(req)}`, () => QueryService.getCommunitiesPage(w, req));
  }

  async getCommunityDetail(orgId: number) {
    const w = this.ensureWorld();
    return this.cached(`comm:${orgId}`, () => QueryService.getCommunityDetail(w, orgId));
  }

  async getShareMarketView() {
    const w = this.ensureWorld();
    return this.cached('shares', () => QueryService.getShareMarketView(w));
  }

  async getFinanceView() {
    const w = this.ensureWorld();
    return this.cached('finance', () => QueryService.getFinanceView(w));
  }

  async getLedgerPage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`ledger:${JSON.stringify(req)}`, () => QueryService.getLedgerPage(w, req));
  }

  async getDistrictsOverview() {
    const w = this.ensureWorld();
    return this.cached('districts', () => QueryService.getDistrictsOverview(w));
  }

  async getEventsPage(req: PageRequest) {
    const w = this.ensureWorld();
    return this.cached(`events:${JSON.stringify(req)}`, () => QueryService.getEventsPage(w, req));
  }

  async getInsightsView() {
    const w = this.ensureWorld();
    return this.cached('insights', () => QueryService.getInsightsView(w));
  }

  async globalSearch(query: string) {
    const w = this.ensureWorld();
    return QueryService.globalSearch(w, query);
  }

  // Commands
  async placeBid(listingId: number, amount: Money) {
    const w = this.ensureWorld();
    const result = EngineCommands.placeBid(w, listingId, amount);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async listClaimsForSale(
    claimIds: number[],
    mode: 'AUCTION' | 'FIXED_PRICE',
    durationWeeks: number,
    reserve: Money,
    isFireSale: boolean
  ) {
    const w = this.ensureWorld();
    const result = EngineCommands.listClaimsForSale(w, claimIds, mode, durationWeeks, reserve, isFireSale);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async cancelListing(listingId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.cancelListing(w, listingId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async reassignDebtor(
    personId: number,
    workplaceOrgId: number,
    departmentId: number,
    allocationBp?: number,
    freedomLevel?: number
  ) {
    const w = this.ensureWorld();
    const result = EngineCommands.reassignDebtor(
      w,
      personId,
      workplaceOrgId,
      departmentId,
      allocationBp,
      freedomLevel
    );
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async setCreditorPolicy(orgId: number, patch: Partial<CreditorPolicy>) {
    const w = this.ensureWorld();
    const result = EngineCommands.setCreditorPolicy(w, orgId, patch);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async restructureClaim(
    claimId: number,
    forgivenessCr: number,
    newCyclePaymentCr: number,
    newAllocationBp?: number
  ) {
    const w = this.ensureWorld();
    const result = EngineCommands.restructureClaim(
      w,
      claimId,
      forgivenessCr,
      newCyclePaymentCr,
      newAllocationBp
    );
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async writeOffClaim(claimId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.writeOffClaim(w, claimId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async issueNewShares(newShares: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.issueNewShares(w, newShares);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async buyShares(businessId: number, shares: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.buyShares(w, businessId, shares);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async donateToCommunity(communityOrgId: number, amountCr: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.donateToCommunity(w, communityOrgId, amountCr);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async toggleFollowOrg(orgId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.toggleFollowOrg(w, orgId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async switchPlayerOrg(orgId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.switchPlayerOrg(w, orgId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async markAllEventsRead() {
    const w = this.ensureWorld();
    const result = EngineCommands.markAllEventsRead(w);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async setProductionPlan(
    orgId: number,
    outputGood: GoodId,
    intensityBp: number,
    priceMarkupBp: number
  ) {
    const w = this.ensureWorld();
    const result = EngineCommands.setProductionPlan(w, orgId, outputGood, intensityBp, priceMarkupBp);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async hireWorker(personId: number, orgId: number, departmentId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.hireWorker(w, personId, orgId, departmentId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async moveWorkerDepartment(personId: number, orgId: number, departmentId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.moveWorkerDepartment(w, personId, orgId, departmentId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async releaseWorker(personId: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.releaseWorker(w, personId);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async expandDepartment(orgId: number, departmentId: number, addSlots = 5) {
    const w = this.ensureWorld();
    const result = EngineCommands.expandDepartment(w, orgId, departmentId, addSlots);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async setDepartmentWage(orgId: number, departmentId: number, newWageCr: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.setDepartmentWage(w, orgId, departmentId, newWageCr);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  async payDownCorporateDebt(claimId: number, amountCr: number) {
    const w = this.ensureWorld();
    const result = EngineCommands.payDownCorporateDebt(w, claimId, amountCr);
    this.invalidateCache();
    return { result, summary: QueryService.getDashboardSummary(w) };
  }

  // Persistence
  async listSaves(): Promise<SaveMeta[]> {
    return IndexedDbStore.listSaves();
  }

  async saveToSlot(slotId: string, name: string): Promise<SaveMeta> {
    const w = this.ensureWorld();
    this.onSaveStatus?.('saving');
    try {
      const meta = await IndexedDbStore.saveToSlot(w, slotId, name, false);
      this.onSaveStatus?.('saved');
      return meta;
    } catch (e) {
      this.onSaveStatus?.('error');
      throw e;
    }
  }

  async loadSlot(slotId: string) {
    const res = await IndexedDbStore.loadSlot(slotId);
    this.world = res.world;
    this.invalidateCache();
    return {
      summary: QueryService.getDashboardSummary(this.world),
      usedFallback: res.usedFallback,
    };
  }

  async deleteSlot(slotId: string) {
    await IndexedDbStore.deleteSlot(slotId);
    return IndexedDbStore.listSaves();
  }

  async exportSnapshot(): Promise<SerializedSnapshot> {
    const w = this.ensureWorld();
    return serializeWorld(w, 'export', `${w.orgs[w.playerOrgId]?.name ?? 'DEBTLAND'} W${w.week}`);
  }

  async importSnapshot(snap: SerializedSnapshot) {
    const loaded = deserializeWorld(snap);
    const violations = checkInvariants(loaded);
    if (violations.length > 0) {
      throw new Error(`Imported save failed integrity check: ${violations[0].rule}`);
    }
    this.world = loaded;
    this.invalidateCache();
    try {
      await IndexedDbStore.saveRollingAutosave(loaded);
    } catch {
      // non-fatal
    }
    return QueryService.getDashboardSummary(loaded);
  }
}

// Worker entrypoint when running inside a Web Worker context
interface WorkerScopeLike {
  postMessage: (msg: unknown) => void;
  onmessage: ((ev: MessageEvent<RpcRequest>) => void) | null;
}

const isWorkerContext =
  typeof globalThis !== 'undefined' &&
  typeof (globalThis as { window?: unknown }).window === 'undefined' &&
  typeof (globalThis as unknown as WorkerScopeLike).postMessage === 'function';

if (isWorkerContext) {
  const workerScope = globalThis as unknown as WorkerScopeLike;
  const host = new GameEngineHost({
    onProgress: (done, total) => workerScope.postMessage({ kind: 'progress', done, total }),
    onSaveStatus: (status) => workerScope.postMessage({ kind: 'saveStatus', status }),
  });

  workerScope.onmessage = async (ev: MessageEvent<RpcRequest>) => {
    const { id, method, args } = ev.data;
    try {
      const fn = host[method] as (...a: unknown[]) => Promise<unknown>;
      const data = await fn.apply(host, args);
      workerScope.postMessage({ kind: 'res', id, ok: true, data });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      workerScope.postMessage({ kind: 'res', id, ok: false, error: msg });
    }
  };
}
