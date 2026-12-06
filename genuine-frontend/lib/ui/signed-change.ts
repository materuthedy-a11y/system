/** Shared, accessible colors and formatting for signed business changes. */
export function signedChangeClass(value: number, higherIsBetter = true): string {
  // Green means good news, red bad news: for costs or money owed, a rise is bad.
  const good = higherIsBetter ? value > 0 : value < 0;
  const bad = higherIsBetter ? value < 0 : value > 0;
  if (good) return 'font-semibold text-emerald-700 dark:text-emerald-300';
  if (bad) return 'font-semibold text-rose-700 dark:text-rose-300';
  return 'font-semibold text-[#30332e] dark:text-[var(--text-1)]';
}

export function formatSignedChange(value: number, maximumFractionDigits = 4): string {
  const formatted = Math.abs(value).toLocaleString(undefined, { maximumFractionDigits });
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `−${formatted}`;
  return formatted;
}
