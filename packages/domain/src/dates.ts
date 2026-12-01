const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Calendar months in UTC; clamps to the last day of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * Adds working days (Mon–Fri, UTC). Public holidays can be passed as
 * YYYY-MM-DD strings; Nigerian public holidays are not built in because
 * several are set each year by the government.
 */
export function addWorkingDays(date: Date, days: number, holidays: readonly string[] = []): Date {
  const skip = new Set(holidays);
  let d = new Date(date.getTime());
  let added = 0;
  while (added < days) {
    d = addDays(d, 1);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    if (skip.has(d.toISOString().slice(0, 10))) continue;
    added++;
  }
  return d;
}

/** Monday 00:00 UTC of the ISO week containing `date`. */
export function startOfIsoWeek(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dow = d.getUTCDay() || 7;
  return addDays(d, 1 - dow);
}
