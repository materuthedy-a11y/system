import type { ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, BookOpen, Clock3, Database, Info, Lightbulb } from 'lucide-react';
import type { AnswerFeedback as Feedback, ChatCitation, ChatFact, ChatLink } from '@/lib/api/copilot';
import { AnswerFeedback } from './AnswerFeedback';

type Tone = 'note' | 'warning' | 'tip';
type MessageBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'callout'; tone: Tone; text: string }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; text: string };

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;
const ORDERED_ITEM = /^\s*\d/;
/** "Kumbuka:", "Note:", "Tahadhari:", "Tip:" … (any of the user's languages the model uses most). */
const CALLOUT = /^(?:>\s*)?(?:\*\*)?(kumbuka|note|muhimu|important|tahadhari|warning|onyo|tip|ushauri|dokezo)(?:\*\*)?\s*:(?:\*\*)?\s*/i;
const toneOf = (word: string): Tone =>
  /tahadhari|warning|onyo|muhimu|important/i.test(word) ? 'warning' : /tip|ushauri|dokezo/i.test(word) ? 'tip' : 'note';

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

export function parseBlocks(content: string): MessageBlock[] {
  const lines = sanitizeOutsideCode(content).replace(/\r/g, '').split('\n');
  const blocks: MessageBlock[] = [];

  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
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

    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      blocks.push({ type: 'heading', text: heading[1].replace(/^\*\*(.+)\*\*$/, '$1') });
      index += 1;
      continue;
    }

    const boldHeading = line.match(/^\*\*([^*]+)\*\*:?$/);
    if (boldHeading) {
      blocks.push({ type: 'heading', text: boldHeading[1] });
      index += 1;
      continue;
    }

    if (line.startsWith('>')) {
      // A quote is one callout: every consecutive "> " line.
      const parts: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith('>')) {
        parts.push(lines[index].trim().replace(/^>\s?/, ''));
        index += 1;
      }
      const text = parts.join(' ').trim();
      const label = text.match(CALLOUT);
      blocks.push({ type: 'callout', tone: label ? toneOf(label[1]) : 'note', text: text.replace(CALLOUT, '') });
      continue;
    }

    const callout = line.match(CALLOUT);
    if (callout) {
      // "Kumbuka: …" plus the plain lines that continue it.
      const parts = [line.replace(CALLOUT, '')];
      index += 1;
      while (
        index < lines.length &&
        lines[index].trim() &&
        !LIST_ITEM.test(lines[index]) &&
        !CALLOUT.test(lines[index].trim()) &&
        !/^(#{1,4}\s|>|```)/.test(lines[index].trim()) &&
        !pipeCells(lines[index])
      ) {
        parts.push(lines[index].trim());
        index += 1;
      }
      blocks.push({ type: 'callout', tone: toneOf(callout[1]), text: parts.join(' ') });
      continue;
    }

    if (LIST_ITEM.test(lines[index])) {
      const ordered = ORDERED_ITEM.test(lines[index]);
      const items: string[] = [];
      while (index < lines.length && LIST_ITEM.test(lines[index])) {
        let item = lines[index].replace(LIST_ITEM, '').trim();
        index += 1;
        // Indented continuation lines belong to the item above.
        while (index < lines.length && /^\s{2,}\S/.test(lines[index]) && !LIST_ITEM.test(lines[index])) {
          item += ` ${lines[index].trim()}`;
          index += 1;
        }
        items.push(item);
      }
      const last = blocks[blocks.length - 1];
      // A list split by blank lines (1. … 2. …) is one list.
      if (last?.type === 'list' && last.ordered === ordered && ordered) last.items.push(...items);
      else blocks.push({ type: 'list', items, ordered });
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
          .filter((row) => !isTableSeparator(pipeCells(row) || []))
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
      !/^#{1,4}\s+/.test(lines[index].trim()) &&
      !/^\*\*[^*]+\*\*:?$/.test(lines[index].trim()) &&
      !CALLOUT.test(lines[index].trim()) &&
      !lines[index].trim().startsWith('>') &&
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

/** Bold, italics, code and in-app links ([New invoice](/dashboard/sales/invoices/new)). */
function inlineContent(text: string): ReactNode[] {
  const tokens = /(\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*)/g;
  const nodes: ReactNode[] = [];
  let start = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokens.exec(text))) {
    if (match.index > start) nodes.push(text.slice(start, match.index));
    const token = match[0];
    if (token.startsWith('[')) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) || [];
      nodes.push(
        href?.startsWith('/dashboard') ? (
          <Link key={key++} href={href} className="font-semibold text-[var(--accent-strong)] underline decoration-[var(--accent)]/40 underline-offset-2 hover:decoration-[var(--accent)]">
            {label}
          </Link>
        ) : (
          <span key={key++}>{label}</span>
        ),
      );
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--text-1)] dark:text-white">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={key++} className="rounded-md bg-[var(--surface-3)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--text-1)] dark:bg-white/10 dark:text-white">
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    start = tokens.lastIndex;
  }

  if (start < text.length) nodes.push(text.slice(start));
  return nodes;
}

const plain = (cell: string) => cell.replace(/\*\*|__|`/g, '').trim();
/** Money, counts, percentages: "TZS 9,572", "-1,700", "25.0%", "≈ 42". */
const NUMERIC = /^[≈~+\-−]?\s*(?:[A-Z]{3}\s*)?[+\-−]?\s*[\d.,]+\s*(?:%|[A-Z]{3}|btl|pcs|x)?$/i;
const isNumericColumn = (rows: string[][], column: number) => {
  const cells = rows.map((row) => plain(row[column] || '')).filter((cell) => cell && cell !== '—' && cell !== '-');
  return cells.length > 0 && cells.filter((cell) => NUMERIC.test(cell)).length / cells.length >= 0.6;
};
const isTotalRow = (row: string[]) => /^(total|jumla|grand total|jumla kuu|net)\b/i.test(plain(row[0] || ''));

function ResponseTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const numeric = headers.map((_, column) => isNumericColumn(rows, column));
  return (
    <figure className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--border-2)] bg-white shadow-[0_1px_2px_rgba(20,23,19,0.06)] dark:border-white/10 dark:bg-[var(--surface-1)]">
      <div data-chat-table className="hidden max-w-full overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr>
              {headers.map((header, column) => (
                <th
                  key={column}
                  scope="col"
                  className={`whitespace-nowrap border-b-2 border-[var(--accent)] bg-[var(--brand-charcoal)] px-3 py-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#ffffff] dark:bg-[#2a2c31] ${numeric[column] ? 'text-right' : ''}`}
                >
                  {plain(header) || 'Details'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => {
              const total = isTotalRow(row);
              return (
                <tr
                  key={rowIndex}
                  className={
                    total
                      ? 'border-t-2 border-[var(--text-1)]/70 bg-[var(--accent-soft)] font-bold dark:border-white/40'
                      : 'border-t border-[var(--border-1)] odd:bg-white even:bg-[var(--surface-2)] hover:bg-[var(--accent-soft)]/60 dark:border-white/[0.06] dark:odd:bg-transparent dark:even:bg-white/[0.03] dark:hover:bg-white/[0.06]'
                  }
                >
                  {row.map((cell, column) => (
                    <td
                      key={column}
                      className={`px-3 py-2 align-top ${numeric[column] ? 'whitespace-nowrap text-right font-semibold tabular-nums text-[var(--text-1)] dark:text-white' : 'min-w-[7rem] break-words [overflow-wrap:anywhere]'} ${column === 0 && !numeric[column] ? 'font-semibold text-[var(--text-1)] dark:text-white' : ''}`}
                    >
                      {inlineContent(cell || '—')}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {/* Phones: one card per row, first column as the card title. */}
      <div className="divide-y divide-[var(--border-1)] sm:hidden dark:divide-white/10">
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} className={`p-3 ${isTotalRow(row) ? 'bg-[var(--accent-soft)]' : ''}`}>
            <p className="mb-2 text-sm font-bold text-[var(--text-1)] dark:text-white">{inlineContent(row[0] || '—')}</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
              {row.slice(1).map((cell, offset) => (
                <div key={offset} className="min-w-0">
                  <dt className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)] dark:text-white/55">
                    {plain(headers[offset + 1] || '')}
                  </dt>
                  <dd className={`break-words text-[13px] [overflow-wrap:anywhere] ${numeric[offset + 1] ? 'font-semibold tabular-nums' : ''}`}>
                    {inlineContent(cell || '—')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {rows.length > 6 && (
        <figcaption className="border-t border-[var(--border-1)] bg-[var(--surface-2)] px-3 py-1.5 text-right text-[11px] font-semibold text-[var(--text-3)] dark:border-white/10 dark:bg-white/[0.03] dark:text-white/55">
          {rows.filter((row) => !isTotalRow(row)).length} rows
        </figcaption>
      )}
    </figure>
  );
}

const CALLOUT_STYLE: Record<Tone, { box: string; icon: ReactNode }> = {
  note: {
    box: 'border-[var(--info)]/30 bg-[var(--info-soft)] text-[var(--text-1)]',
    icon: <Info size={15} className="mt-0.5 shrink-0 text-[var(--info)]" aria-hidden="true" />,
  },
  warning: {
    box: 'border-[var(--warning)]/35 bg-[var(--warning-soft)] text-[var(--text-1)]',
    icon: <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />,
  },
  tip: {
    box: 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--text-1)]',
    icon: <Lightbulb size={15} className="mt-0.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />,
  },
};

export function ChatMessageContent({ content }: { content: string }) {
  return (
    <div className="w-full min-w-0 max-w-full space-y-3 break-words [overflow-wrap:anywhere]">
      {parseBlocks(content).map((block, index) => {
        if (block.type === 'heading') {
          return (
            <h3 key={index} className="flex items-center gap-2 pt-0.5 text-[15px] font-bold leading-snug text-[var(--text-1)] dark:text-white">
              <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
              <span>{inlineContent(block.text)}</span>
            </h3>
          );
        }
        if (block.type === 'callout') {
          const style = CALLOUT_STYLE[block.tone];
          return (
            <div key={index} role="note" className={`flex gap-2 rounded-xl border px-3 py-2.5 text-[13px] leading-relaxed dark:text-white/90 ${style.box}`}>
              {style.icon}
              <p className="min-w-0">{inlineContent(block.text)}</p>
            </div>
          );
        }
        if (block.type === 'list') {
          if (block.ordered) {
            return (
              <ol key={index} className="space-y-0">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="relative flex gap-3 pb-3 last:pb-0">
                    {itemIndex < block.items.length - 1 && (
                      <span aria-hidden="true" className="absolute left-[11px] top-6 bottom-0 w-px bg-[var(--border-2)] dark:bg-white/15" />
                    )}
                    <span aria-hidden="true" className="relative z-[1] grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--brand-charcoal)] text-[11px] font-bold text-[#ffffff] ring-2 ring-[var(--accent)]/70 dark:bg-[var(--accent)] dark:text-[#141519] dark:ring-[var(--accent)]/40">
                      {itemIndex + 1}
                    </span>
                    <span className="min-w-0 pt-0.5">{inlineContent(item)}</span>
                  </li>
                ))}
              </ol>
            );
          }
          return (
            <ul key={index} className="space-y-1.5 pl-1">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex items-start gap-2">
                  <span aria-hidden="true" className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  <span className="min-w-0">{inlineContent(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'table') return <ResponseTable key={index} headers={block.headers} rows={block.rows} />;
        if (block.type === 'code') {
          return (
            <pre key={index} className="overflow-x-auto rounded-lg bg-[var(--brand-charcoal)] p-3 text-xs leading-relaxed text-white">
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
  searchHelp: 'User guide',
  getSalesSummary: 'Sales invoices & payments',
  getTopProducts: 'Product sales',
  getInventoryStatus: 'Stock balances',
  findProduct: 'Products & stock',
  getOutstandingInvoices: 'Outstanding invoices',
  findCustomer: 'Customer accounts',
  getSupplierPayables: 'Supplier payables',
  findDocument: 'Invoices & purchase orders',
  getExpenseSummary: 'Expense records',
  getPurchaseOrders: 'Purchase orders',
  getBusinessInsights: 'Business insights',
  getStockoutPredictions: 'Stock forecasts',
  getDemandForecast: 'Demand forecast',
  getCashflowForecast: 'Cash flow forecast',
  getChurnRisks: 'Customer activity',
  getReorderRecommendations: 'Reorder suggestions',
};

export function AssistantResponse({
  answer,
  facts = [],
  sources = [],
  dataPeriod,
  followUps = [],
  links = [],
  citations = [],
  messageId,
  feedback,
  question,
  page,
  onFollowUp,
  onNavigate,
}: {
  answer: string;
  facts?: ChatFact[];
  sources?: string[];
  dataPeriod?: string;
  followUps?: string[];
  links?: ChatLink[];
  citations?: ChatCitation[];
  /** Stored answer id: shows 👍/👎. */
  messageId?: string;
  feedback?: Feedback | null;
  /** The question this answers (for a Help desk ticket). */
  question?: string;
  page?: string;
  onFollowUp: (question: string) => void;
  /** Called when an "Open" button is used (e.g. to close the floating panel). */
  onNavigate?: () => void;
}) {
  const sourceLabels = [...new Set(sources.map((source) => sourceNames[source] || 'Business records'))];
  const visibleFacts = facts.slice(0, 4);

  return (
    <div className="space-y-3">
      {visibleFacts.length > 0 && (
        <div className={`grid gap-2 ${visibleFacts.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`} aria-label="Key figures">
          {visibleFacts.map((fact, i) => (
            <div
              key={fact.label}
              className={`min-w-0 rounded-xl border px-3 py-2.5 ${i === 0 ? 'border-[var(--brand-charcoal)] bg-[var(--brand-charcoal)] text-white dark:border-white/15' : 'border-[var(--border-2)] bg-white dark:border-white/10 dark:bg-white/[0.04]'}`}
            >
              <p className={`truncate text-[10px] font-bold uppercase tracking-[0.08em] ${i === 0 ? 'text-white/70' : 'text-[var(--text-3)] dark:text-white/55'}`}>
                {fact.label}
              </p>
              <p className={`mt-1 break-words text-base font-bold tabular-nums ${i === 0 ? 'text-white' : 'text-[var(--text-1)] dark:text-white'}`}>
                {fact.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <ChatMessageContent content={answer} />

      {links.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Open in Mizania">
          {links.map((link, i) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                i === 0
                  ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-sm hover:brightness-95'
                  : 'border border-[var(--border-2)] bg-white text-[var(--text-1)] hover:border-[var(--accent)] dark:border-white/15 dark:bg-white/[0.04] dark:text-white'
              }`}
            >
              Open {link.label}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      {(citations.length > 0 || sourceLabels.length > 0 || dataPeriod) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border-1)] pt-2 text-xs text-[var(--text-3)] dark:border-white/10 dark:text-white/55">
          {citations.map((citation) => (
            <span key={citation.id} className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--surface-3)] px-2 py-0.5 font-semibold text-[var(--text-2)] dark:bg-white/10 dark:text-white/75">
              <BookOpen size={12} className="shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span className="truncate">User guide {citation.id} · {citation.title}</span>
            </span>
          ))}
          {sourceLabels.filter((label) => label !== 'User guide').length > 0 && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Database size={12} className="shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span className="truncate">{sourceLabels.filter((label) => label !== 'User guide').join(', ')}</span>
            </span>
          )}
          {dataPeriod && (
            <span className="inline-flex items-center gap-1">
              <Clock3 size={12} className="shrink-0" aria-hidden="true" />
              {dataPeriod}
            </span>
          )}
        </div>
      )}

      {followUps.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">Continue with</p>
          <div className="flex flex-wrap gap-1.5">
            {followUps.slice(0, 3).map((question) => (
              <button
                key={question}
                type="button"
                onClick={() => onFollowUp(question)}
                className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-left text-xs font-semibold leading-snug text-[var(--accent-strong)] transition hover:border-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] dark:text-[var(--accent-strong)]"
              >
                {question}
              </button>
            ))}
          </div>
        </div>
      )}

      {messageId && (
        <div className="border-t border-[var(--border-1)] pt-2 dark:border-white/10">
          <AnswerFeedback messageId={messageId} initial={feedback} question={question} answer={answer} page={page} onNavigate={onNavigate} />
        </div>
      )}
    </div>
  );
}
