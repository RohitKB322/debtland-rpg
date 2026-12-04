import { clamp } from '../core/money.ts';
import { PersonFlags } from '../domain/enums.ts';
import type { CreditGradeLetter } from '../domain/enums.ts';
import { GRADE_LETTERS } from '../domain/enums.ts';
import type { WorldState } from '../domain/types.ts';

export function gradeIndexToLetter(idx: number): CreditGradeLetter {
  return GRADE_LETTERS[clamp(idx, 0, 4)];
}

/**
 * Compute and cache credit grade (0=A .. 4=E) for a person.
 */
export function computePersonCreditGrade(world: WorldState, personId: number): number {
  const hot = world.peopleHot;
  if ((hot.flags[personId] & PersonFlags.ALIVE) === 0) return 4;

  const reliability = hot.reliability[personId] / 255; // 0..1
  const stressPenalty = (hot.stress[personId] / 255) * 0.2;
  const employedBonus = hot.workplaceId[personId] >= 0 ? 0.15 : -0.25;

  const claims = world.claimsByDebtor.get(personId) ?? [];
  let maxMissed = 0;
  let hasDefault = false;
  let totalScheduledWeekly = 0;

  for (let i = 0; i < claims.length; i++) {
    const c = world.claims[claims[i]];
    if (!c || c.status === 'SETTLED') continue;
    if (c.status === 'DEFAULT') hasDefault = true;
    if (c.missedInstallments > maxMissed) maxMissed = c.missedInstallments;
    totalScheduledWeekly += c.scheduledPerCycle / Math.max(1, c.intervalWeeks);
  }

  const wage = Math.max(1, hot.weeklyWage[personId]);
  const dti = totalScheduledWeekly / wage;
  const dtiPenalty = clamp((dti - 0.35) * 0.45, 0, 0.35);
  const defaultPenalty = hasDefault ? 0.35 : clamp(maxMissed * 0.08, 0, 0.25);

  const score = reliability * 0.85 + employedBonus - stressPenalty - dtiPenalty - defaultPenalty;

  let grade = 4;
  if (score >= 0.78 && !hasDefault) grade = 0; // A
  else if (score >= 0.62 && !hasDefault) grade = 1; // B
  else if (score >= 0.45) grade = 2; // C
  else if (score >= 0.28) grade = 3; // D
  else grade = 4; // E

  hot.creditGrade[personId] = grade;
  return grade;
}
