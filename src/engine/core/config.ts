import { cr, type Money } from './money.ts';

export interface WorldConfig {
  seed: number;
  initialPopulation: number;
  populationCap: number;
  baseYear: number;
  minCommunityMembers: number;
  minCommunityFund: Money;
  marketFeeBp: number;
  coolOffWeeks: number;
  maxAllocationBp: number;
  laborSurplusHaircut: number;
  historyLength: number;
  autosaveIntervalWeeks: number;
  workingAgeYears: number;
}

export function createDefaultConfig(overrides?: Partial<WorldConfig>): WorldConfig {
  return {
    seed: 204901,
    initialPopulation: 540,
    populationCap: 3000,
    baseYear: 17,
    minCommunityMembers: 20,
    minCommunityFund: cr(100_000),
    marketFeeBp: 150, // 1.5%
    coolOffWeeks: 4,
    maxAllocationBp: 8000, // 80% max wage allocation
    laborSurplusHaircut: 0.65,
    historyLength: 104,
    autosaveIntervalWeeks: 4,
    workingAgeYears: 18,
    ...overrides,
  };
}
