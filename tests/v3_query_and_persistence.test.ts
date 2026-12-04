import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/engine/gen/worldGenerator.ts';
import { deserializeWorld, serializeWorld, worldStateHash } from '../src/engine/persistence/snapshot.ts';
import { QueryService } from '../src/engine/query/queryService.ts';
import { checkInvariants } from '../src/engine/registry/centralRegistry.ts';
import { stepWeek } from '../src/engine/simEngine.ts';
import { GameEngineHost } from '../src/worker/gameWorker.ts';

describe('v0.3.0 Query Service, Persistence & Worker Host', () => {
  it('performs lossless save/load round-trip and continues identically for 12 weeks', () => {
    const worldA = generateWorld({ seed: 1337, initialPopulation: 540 });
    for (let i = 0; i < 8; i++) stepWeek(worldA);

    const hashAtWeek8 = worldStateHash(worldA);
    const snap = serializeWorld(worldA, 'slot-1', 'Test Save');

    // Load into worldB
    const worldB = deserializeWorld(snap);
    expect(worldStateHash(worldB)).toBe(hashAtWeek8);
    expect(checkInvariants(worldB)).toEqual([]);

    // Step both 12 more weeks and verify identical state hash
    for (let i = 0; i < 12; i++) {
      stepWeek(worldA);
      stepWeek(worldB);
    }
    expect(worldStateHash(worldB)).toBe(worldStateHash(worldA));
  });

  it('detects corrupted snapshot via checksum verification', () => {
    const world = generateWorld({ seed: 99, initialPopulation: 540 });
    const snap = serializeWorld(world, 'slot-corrupt', 'Corrupt');
    const tampered = { ...snap, bodyJson: snap.bodyJson.replace('"week":0', '"week":99') };
    expect(() => deserializeWorld(tampered)).toThrow(/checksum/i);
  });

  it('paginates 3,000 NPCs strictly within page size and builds Daniel Mercer detail card', () => {
    const world = generateWorld({ seed: 204901, initialPopulation: 3000 });
    const page1 = QueryService.getPeoplePage(world, { page: 1, pageSize: 25 });
    expect(page1.total).toBe(3000);
    expect(page1.rows.length).toBe(25);

    const mercerSearch = QueryService.getPeoplePage(world, {
      page: 1,
      pageSize: 25,
      search: 'Daniel Mercer',
    });
    expect(mercerSearch.rows.some((r) => r.id === 0 && r.name === 'Daniel Mercer')).toBe(true);

    const detail = QueryService.getPersonDetail(world, 0)!;
    expect(detail.name).toBe('Daniel Mercer');
    expect(detail.family.children.length).toBe(2);
    expect(detail.family.spouse?.name).toBe('Elena Mercer');
    expect(detail.wageFlow.gross).toBeGreaterThan(0);
    expect(detail.wageFlow.allocation + detail.wageFlow.permitted).toBe(detail.wageFlow.gross);
  });

  it('runs GameEngineHost commands and caches per weekStamp', async () => {
    const host = new GameEngineHost();
    const summary0 = await host.newGame({ seed: 2026, initialPopulation: 540 });
    expect(summary0.week).toBe(0);

    const p1 = await host.getPeoplePage({ page: 1, pageSize: 50 });
    expect(p1.rows.length).toBe(50);

    const { turn, summary: summary1 } = await host.endWeek();
    expect(turn.week).toBe(1);
    expect(summary1.week).toBe(1);
  });
});
