export const WEEKS_PER_YEAR = 52;

export function weekToYear(week: number, baseYear = 17): number {
  return baseYear + Math.floor(week / WEEKS_PER_YEAR);
}

export function weekOfYear(week: number): number {
  return (week % WEEKS_PER_YEAR) + 1;
}

export function formatWeekShort(week: number, baseYear = 17): string {
  const y = weekToYear(week, baseYear);
  const w = weekOfYear(week);
  return `Y${y} · W${w < 10 ? '0' + w : w}`;
}

export function ageYears(birthWeek: number, currentWeek: number): number {
  if (currentWeek <= birthWeek) return 0;
  return Math.floor((currentWeek - birthWeek) / WEEKS_PER_YEAR);
}
