import { generateWorld } from '../src/engine/gen/worldGenerator.ts';
import { checkInvariants } from '../src/engine/registry/centralRegistry.ts';
import { stepWeek } from '../src/engine/simEngine.ts';

const world = generateWorld({ seed: 204901, initialPopulation: 3000 });
const t0 = performance.now();
const weeks = 52;
for (let i = 0; i < weeks; i++) {
  stepWeek(world);
}
const elapsed = performance.now() - t0;
const violations = checkInvariants(world);

console.log(`3,000 NPCs x ${weeks} weeks: ${elapsed.toFixed(1)} ms total (${(elapsed / weeks).toFixed(2)} ms/week)`);
console.log(`Living pop: ${world.metrics.livingPopulation}, Total debt: ${(world.metrics.totalDebtBalance / 100).toLocaleString()} CR`);
console.log(`Invariants violations: ${violations.length}`);
if (violations.length > 0) {
  console.error(violations);
  throw new Error(`Invariant violations: ${violations.length}`);
}
