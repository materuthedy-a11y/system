/**
 * Loading placeholders shaped like the content that is coming, instead of a "Loading…" line.
 * Announced once to screen readers through the label; the grey bars themselves are hidden.
 */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`block animate-pulse rounded-md bg-[var(--surface-3,#e7eadf)] dark:bg-white/[0.08] ${className}`} />;
}

const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/12', 'w-7/12', 'w-1/3'];

/** Table body rows for a list that is loading. */
export function TableSkeletonRows({ columns, rows = 6, label = 'Loading' }: { columns: number; rows?: number; label?: string }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} aria-hidden={row > 0 || undefined}>
          {Array.from({ length: columns }, (_, column) => (
            <td key={column} className="px-4 py-3.5">
              {row === 0 && column === 0 ? <span className="sr-only" role="status">{label}</span> : null}
              <Skeleton className={`h-3.5 ${widths[(row + column) % widths.length]}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Card/list placeholder for non-table lists. */
export function ListSkeleton({ rows = 5, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
      <span className="sr-only" role="status">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} aria-hidden="true" className="flex items-center gap-4 px-4 py-4">
          <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={`h-3.5 ${widths[row % widths.length]}`} />
            <Skeleton className={`h-3 ${widths[(row + 3) % widths.length]}`} />
          </div>
          <Skeleton className="hidden h-3.5 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}
