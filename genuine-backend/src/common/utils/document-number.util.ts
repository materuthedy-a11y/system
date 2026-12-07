/** Removes trailing separator dashes so user-entered prefixes cannot create doubled separators. */
export function normalizeDocumentPrefix(
  value: string | null | undefined,
  fallback: string,
): string {
  const normalized = (value ?? '').trim().replace(/-+$/, '');
  return normalized || fallback;
}

/**
 * Next code after the highest `<prefix>-NNNNN` already used (e.g. SUP-00012). Counting rows instead
 * breaks once a record is deleted: the count points at a code that is still taken.
 */
export function nextSequentialCode(existing: Array<string | null | undefined>, prefix: string) {
  const head = `${prefix}-`;
  const highest = existing.reduce<number>((max, code) => {
    if (!code || !code.toUpperCase().startsWith(head.toUpperCase())) return max;
    const digits = code.slice(head.length);
    const value = /^[0-9]+$/.test(digits) ? Number(digits) : NaN;
    return Number.isSafeInteger(value) ? Math.max(max, value) : max;
  }, 0);
  return `${head}${String(highest + 1).padStart(5, '0')}`;
}
