const overrides: Record<string, string> = { BOTH: 'Sales and purchases', MOBILE: 'Mobile money' };

/** Turns stored values such as WAREHOUSE or MONTHLY into words people read: "Warehouse", "Monthly". */
export function readable(value?: string | null): string {
  if (!value) return '';
  return overrides[value] ?? value.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
}
