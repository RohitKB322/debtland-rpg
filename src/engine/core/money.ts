/**
 * Money representation: integer centi-CR (1 CR = 100 centi-CR).
 * All monetary amounts in the engine are integer centi-CR to avoid float drift.
 */
export type Money = number;

export const CENTI = 100;

/** Round half up to nearest integer. */
export function roundHalfUp(value: number): number {
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5);
}

/** Convert whole CR (or decimal CR) into integer centi-CR. */
export function cr(amountCr: number): Money {
  return roundHalfUp(amountCr * CENTI);
}

/** Convert centi-CR to float CR for display/ratios. */
export function toCr(centi: Money): number {
  return centi / CENTI;
}

/** Multiply Money by basis points (10000 bp = 100%) using round-half-up. */
export function mulBp(amount: Money, bp: number): Money {
  return roundHalfUp((amount * bp) / 10000);
}

/** Clamp a number between min and max. */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Format centi-CR as CR string (e.g. "CR 1,284,300" or "CR 1.28M"). */
export function formatCR(centi: Money, compact = false): string {
  const val = centi / CENTI;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (compact) {
    if (abs >= 1_000_000_000) return `${sign}CR ${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}CR ${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${sign}CR ${(abs / 1_000).toFixed(1)}k`;
  }
  const rounded = Math.round(abs);
  return `${sign}CR ${rounded.toLocaleString('en-US')}`;
}

/** Format compact value without CR prefix (for tight stat cards). */
export function formatShortCR(centi: Money): string {
  const val = centi / CENTI;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}
