export type ScorePeriod = { key:string; label:string; start:string; end:string };

const monthlyPeriodDefinitions = [
  // The dates are UTC equivalents of London midnight, including BST.
  ['2026-08', 'August 2026', '2026-07-31T23:00:00.000Z', '2026-08-31T23:00:00.000Z'],
  ['2026-09', 'September 2026', '2026-08-31T23:00:00.000Z', '2026-09-30T23:00:00.000Z'],
  // Gameweek 9 finishes after the calendar month. Keep the complete gameweek
  // in October's manager-of-the-month calculation.
  ['2026-10', 'October 2026', '2026-09-30T23:00:00.000Z', '2026-11-05T00:00:00.000Z'],
  ['2026-11', 'November 2026', '2026-11-05T00:00:00.000Z', '2026-12-01T00:00:00.000Z'],
  ['2026-12', 'December 2026', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'],
  ['2027-01', 'January 2027', '2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'],
  ['2027-02', 'February 2027', '2027-02-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z'],
  ['2027-03', 'March 2027', '2027-03-01T00:00:00.000Z', '2027-03-31T23:00:00.000Z'],
  ['2027-04', 'April 2027', '2027-03-31T23:00:00.000Z', '2027-04-30T23:00:00.000Z'],
  ['2027-05', 'May 2027', '2027-04-30T23:00:00.000Z', '2027-05-31T23:00:00.000Z'],
] as const;

export const monthlyScorePeriods:ScorePeriod[] = monthlyPeriodDefinitions.map(([key, label, start, end]) => ({ key, label, start, end }));

export function monthlyPeriods(shortLabels = false):ScorePeriod[] {
  return monthlyScorePeriods.map(period => ({ ...period, label:shortLabels ? period.label.replace('September', 'Sept').replace(/^(January|February|August|October|November|December|March|April|May) (\d{4})$/, (_match, month, year) => `${month.slice(0, 3)} ${year}`) : period.label }));
}
