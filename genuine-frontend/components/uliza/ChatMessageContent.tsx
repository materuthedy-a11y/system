import type { ReactNode } from 'react';
import { Clock3, Database } from 'lucide-react';
import type { ChatFact } from '@/lib/api/copilot';

type MessageBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; text: string };

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;
const ORDERED_ITEM = /^\s*\d/;

/** Convert stray HTML the model may emit into Markdown; fenced code is left untouched. */
function sanitizeOutsideCode(content: string): string {
  return content
    .split(/(```[\s\S]*?```)/g)
    .map((part, index) => (index % 2 === 1 ? part : sanitizeHtml(part)))
    .join('');
}

function sanitizeHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(?:li|ul|ol|p|div|h[1-6])\s*>/gi, '\n')
    .replace(/<p[^>]*>/gi, '\n\n')
    .replace(/<\/?(?:b|strong)\s*>/gi, '**')
    .replace(/<\/?(?:i|em)\s*>/gi, '*')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9]*\b[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function pipeCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return null;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
  return cells.length >= 2 ? cells : null;
}

function isTableSeparator(cells: string[]): boolean {
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function parseBlocks(content: string): MessageBlock[] {
  const lines = sanitizeOutsideCode(content).replace(/\r/g, '').split('\n');
  const blocks: MessageBlock[] = [];

  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    if (line.startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      blocks.push({ type: 'heading', text: heading[1] });
      index += 1;
      continue;
    }

    const boldHeading = line.match(/^\*\*(.+)\*\*$/);
    if (boldHeading) {
      blocks.push({ type: 'heading', text: boldHeading[1] });
      index += 1;
      continue;
    }

    if (LIST_ITEM.test(lines[index])) {
      const ordered = ORDERED_ITEM.test(lines[index]);
      const items: string[] = [];
      while (index < lines.length && LIST_ITEM.test(lines[index])) {
        items.push(lines[index].replace(LIST_ITEM, '').trim());
        index += 1;
      }
      blocks.push({ type: 'list', items, ordered });
      continue;
    }

    const firstRow = pipeCells(lines[index]);
    if (firstRow) {
      const tableStart = index;
      const tableRows: string[][] = [];
      while (index < lines.length) {
        const cells = pipeCells(lines[index]);
        if (!cells) break;
        if (!isTableSeparator(cells)) tableRows.push(cells);
        index += 1;
      }
      if (tableRows.length >= 2) {
        const columnCount = Math.max(...tableRows.map((row) => row.length));
        const padRow = (row: string[]) =>
          Array.from({ length: columnCount }, (_, column) => row[column] || '');
        blocks.push({
          type: 'table',
          headers: padRow(tableRows[0]),
          rows: tableRows.slice(1).map(padRow),
        });
      } else {
        const remainingText = lines
          .slice(tableStart, index)
          .filter((line) => !isTableSeparator(pipeCells(line) || []))
          .join(' ')
          .trim();
        if (remainingText) blocks.push({ type: 'paragraph', text: remainingText });
      }
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^#{1,3}\s+/.test(lines[index].trim()) &&
      !/^\*\*.+\*\*$/.test(lines[index].trim()) &&
      !LIST_ITEM.test(lines[index]) &&
      !lines[index].trim().startsWith('```') &&
      !pipeCells(lines[index])
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
  }

  return blocks;
}

function inlineContent(text: string): ReactNode[] {
  const tokens = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*)/g;
  const nodes: ReactNode[] = [];
  let start = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokens.exec(text))) {
    if (match.index > start) nodes.push(text.slice(start, match.index));
    const token = match[0];
    if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--text-1)] dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-black/[0.05] px-1 py-0.5 font-mono text-[0.9em] dark:bg-white/10"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    start = tokens.lastIndex;
  }

  if (start < text.length) nodes.push(text.slice(start));
  return nodes;
}

export function ChatMessageContent({ content }: { content: string }) {
  return (
    <div className="w-full min-w-0 max-w-full space-y-2 break-words [overflow-wrap:anywhere]">
      {parseBlocks(content).map((block, index) => {
        if (block.type === 'heading') {
          return (
            <h3
              key={index}
              className="text-sm font-bold leading-snug text-[var(--text-1)] dark:text-white"
            >
              {inlineContent(block.text)}
            </h3>
          );
        }
        if (block.type === 'list') {
          if (block.ordered) {
            return (
              <ol key={index} className="list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-emerald-700 dark:marker:text-emerald-400">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{inlineContent(item)}</li>
                ))}
              </ol>
            );
          }
          return (
            <ul key={index} className="space-y-1.5 pl-1">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-700 dark:bg-emerald-400"
                  />
                  <span>{inlineContent(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'table') {
          return (
            <div
              key={index}
              className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--border-1)] dark:border-white/10"
            >
              <div className="hidden max-w-full overflow-x-auto sm:block">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--text-2)] dark:bg-white/[0.06] dark:text-white/65">
                    <tr>
                      {block.headers.map((header, column) => (
                        <th key={column} scope="col" className="px-3 py-2.5 font-bold">
                          {inlineContent(header || 'Details')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/10">
                    {block.rows.map((row, rowIndex) => (
                      <tr
                        key={rowIndex}
                        className="odd:bg-white even:bg-[var(--surface-2)] dark:odd:bg-transparent dark:even:bg-white/[0.03]"
                      >
                        {row.map((cell, column) => (
                          <td key={column} className="min-w-0 break-words px-3 py-2.5 align-top [overflow-wrap:anywhere]">
                            {inlineContent(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="min-w-0 divide-y divide-[var(--border-1)] sm:hidden dark:divide-white/10">
                {block.rows.map((row, rowIndex) => (
                  <dl key={rowIndex} className="grid min-w-0 gap-3 bg-white p-3 dark:bg-transparent">
                    {row.map((cell, column) => (
                      <div key={column} className="min-w-0">
                        <dt className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)] dark:text-white/55">
                          {block.headers[column] || 'Details'}
                        </dt>
                        <dd className="min-w-0 break-words text-sm leading-5 font-medium [overflow-wrap:anywhere]">
                          {inlineContent(cell)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ))}
              </div>
            </div>
          );
        }
        if (block.type === 'code') {
          return (
            <pre
              key={index}
              className="overflow-x-auto rounded-lg bg-[var(--brand-charcoal)] p-3 text-xs leading-relaxed text-white"
            >
              <code>{block.text}</code>
            </pre>
          );
        }
        return (
          <p key={index} className="leading-relaxed">
            {inlineContent(block.text)}
          </p>
        );
      })}
    </div>
  );
}

const sourceNames: Record<string, string> = {
  getSalesSummary: 'Sales invoices & payments',
  getTopProducts: 'Product sales',
  getInventoryStatus: 'Stock balances',
  getOutstandingInvoices: 'Outstanding invoices',
  getExpenseSummary: 'Expense records',
  getPurchaseOrders: 'Purchase orders',
  getBusinessInsights: 'Business insights',
  getStockoutPredictions: 'Stock forecasts',
  getDemandForecast: 'Demand forecast',
  getCashflowForecast: 'Cash flow forecast',
  getChurnRisks: 'Customer activity',
};

export function AssistantResponse({
  answer,
  facts = [],
  sources = [],
  dataPeriod,
  followUps = [],
  onFollowUp,
}: {
  answer: string;
  facts?: ChatFact[];
  sources?: string[];
  dataPeriod?: string;
  followUps?: string[];
  onFollowUp: (question: string) => void;
}) {
  const sourceLabels = [...new Set(sources.map((source) => sourceNames[source] || source))];
  const visibleFacts = facts.slice(0, 4);

  return (
    <div className="space-y-3">
      {visibleFacts.length > 0 && (
        <div
          className={`grid gap-2 ${visibleFacts.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}
          aria-label="Key figures"
        >
          {visibleFacts.map((fact) => (
            <div
              key={fact.label}
              className="min-w-0 rounded-xl border border-emerald-100 bg-white/80 px-3 py-2 dark:border-emerald-900/40 dark:bg-white/[0.04]"
            >
              <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-[var(--text-3)] dark:text-white/55">
                {fact.label}
              </p>
              <p className="mt-1 break-words text-base font-bold tabular-nums text-emerald-900 dark:text-emerald-200">
                {fact.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <ChatMessageContent content={answer} />

      {(sourceLabels.length > 0 || dataPeriod) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border-1)] pt-2 text-[10px] text-[var(--text-3)] dark:border-white/10 dark:text-white/55">
          {sourceLabels.length > 0 && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Database size={12} className="shrink-0 text-emerald-700 dark:text-emerald-300" />
              <span className="truncate">{sourceLabels.join(', ')}</span>
            </span>
          )}
          {dataPeriod && (
            <span className="inline-flex items-center gap-1">
              <Clock3 size={12} className="shrink-0" />
              {dataPeriod}
            </span>
          )}
        </div>
      )}

      {followUps.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-3)] dark:text-white/55">
            Continue with
          </p>
          <div className="flex flex-wrap gap-1.5">
            {followUps.slice(0, 3).map((question) => (
              <button
                key={question}
                type="button"
                onClick={() => onFollowUp(question)}
                className="rounded-full border border-emerald-200 bg-white px-2.5 py-1.5 text-left text-[10px] font-semibold leading-snug text-emerald-900 transition hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 dark:border-white/15 dark:bg-white/[0.04] dark:text-emerald-200 dark:hover:bg-white/10"
              >
                {question}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
