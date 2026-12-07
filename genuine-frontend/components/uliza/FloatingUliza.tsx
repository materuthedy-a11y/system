'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import { useBusinessProfileStore } from '@/store/businessProfileStore';
import { Loader2, Send, X } from 'lucide-react';
import { copilotAPI, type AnswerFeedback, type ChatMessage, type ChatResult } from '@/lib/api/copilot';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import { AssistantResponse } from './ChatMessageContent';
import { AskAttachmentPicker } from './AskAttachmentPicker';
import { pickSubtitle, shuffle, timeGreeting } from './welcome';

const MAX_HISTORY = 10;
const BUTTON_SIZE = 48;
const EDGE = 8;
const DRAG_THRESHOLD = 6;
const POSITION_KEY = 'mizania.askButtonPosition';
type Point = { x: number; y: number };

/** Keep the button fully on screen. */
function clampToViewport(point: Point): Point {
  if (typeof window === 'undefined') return point;
  return {
    x: Math.min(Math.max(EDGE, point.x), window.innerWidth - BUTTON_SIZE - EDGE),
    y: Math.min(Math.max(EDGE, point.y), window.innerHeight - BUTTON_SIZE - EDGE),
  };
}

function readSavedPosition(): Point | null {
  try {
    const raw = window.localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Point>;
    return typeof value.x === 'number' && typeof value.y === 'number' ? clampToViewport({ x: value.x, y: value.y }) : null;
  } catch {
    return null;
  }
}

function savePosition(point: Point) {
  try { window.localStorage.setItem(POSITION_KEY, JSON.stringify(point)); } catch { /* storage unavailable: position lasts for this visit */ }
}
type UiMessage = ChatMessage & Partial<Pick<ChatResult, 'sources' | 'followUps' | 'dataPeriod' | 'facts' | 'links' | 'citations' | 'messageId'>> & { feedback?: AnswerFeedback | null };

export function FloatingUliza() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [provider, setProvider] = useState('rules-engine');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [welcomeLine, setWelcomeLine] = useState(pickSubtitle);
  const [convId, setConvId] = useState<string | undefined>();
  const brand = useBusinessProfileStore((s) => s.brand);
  const [logoFailed, setLogoFailed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  // null = default corner (bottom-right). Otherwise the button's top-left in viewport pixels.
  const [position, setPosition] = useState<Point | null>(null);
  const drag = useRef<{ pointerId: number; start: Point; origin: Point; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    setPosition(readSavedPosition());
    const onResize = () => setPosition((current) => (current ? clampToViewport(current) : current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const currentOrigin = useCallback((button: HTMLElement): Point => {
    const rect = button.getBoundingClientRect();
    return { x: rect.left, y: rect.top };
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    drag.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: currentOrigin(event.currentTarget), moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.start.x;
    const dy = event.clientY - state.start.y;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.moved = true;
    setPosition(clampToViewport({ x: state.origin.x + dx, y: state.origin.y + dy }));
  };
  const onPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (state.moved) {
      // A drag is not a click: keep the panel as it was and remember where the button was left.
      suppressClick.current = true;
      setPosition((current) => { if (current) savePosition(current); return current; });
    }
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    // Alt + arrow keys move the button for keyboard users.
    if (!event.altKey) return;
    const step = event.shiftKey ? 64 : 24;
    const delta: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    const origin = currentOrigin(event.currentTarget);
    // Build on the latest state so quick repeated presses accumulate.
    setPosition((current) => {
      const base = current ?? origin;
      const next = clampToViewport({ x: base.x + move.x, y: base.y + move.y });
      savePosition(next);
      return next;
    });
  };

  // Open the panel beside the button, on whichever side has room.
  const panelStyle = (): React.CSSProperties | undefined => {
    if (!position || typeof window === 'undefined') return undefined;
    const width = Math.min(400, window.innerWidth - 32);
    const gap = 12;
    const onRight = position.x + BUTTON_SIZE / 2 > window.innerWidth / 2;
    // Use the side (above/below the button) with more room and never cover the button.
    const spaceAbove = position.y - gap - EDGE;
    const spaceBelow = window.innerHeight - (position.y + BUTTON_SIZE) - gap - EDGE;
    const below = spaceBelow >= spaceAbove;
    const height = Math.max(240, Math.min(640, window.innerHeight * 0.75, below ? spaceBelow : spaceAbove));
    const left = onRight ? position.x + BUTTON_SIZE - width : position.x;
    const top = below ? position.y + BUTTON_SIZE + gap : position.y - gap - height;
    return {
      left: Math.min(Math.max(EDGE, left), window.innerWidth - width - EDGE),
      top: Math.max(EDGE, top),
      height,
      right: 'auto',
      bottom: 'auto',
    };
  };

  useEffect(() => {
    if (!open) return;
    void copilotAPI.status().then((s) => setProvider(s.provider)).catch(() => undefined);
    void copilotAPI.suggestions().then((s) => setSuggestions(shuffle(s.suggestions))).catch(() => undefined);
  }, [open]);

  useEffect(() => {
    if (messages.length === 0) setWelcomeLine(pickSubtitle());
  }, [messages.length]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading, open]);

  const send = async (text?: string) => {
    const message = (text ?? input).trim() || (files.length ? 'Please analyze the attached file(s).' : '');
    if (!message || loading) return;
    setInput('');
    const history = messages.slice(-MAX_HISTORY).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: 'user', content: message }]);
    setLoading(true);
    try {
      const res = await copilotAPI.chat(message, history, files, convId, pathname || undefined);
      const { answer, ...metadata } = res;
      setMessages((m) => [...m, { role: 'assistant', content: answer, ...metadata }]);
      if (res.conversationId) setConvId(res.conversationId);
      if (res.followUps?.length) setSuggestions(res.followUps);
    } catch (e) {
      notify.error(getApiError(e, 'Ask could not answer — please try again'));
    } finally {
      setLoading(false);
    }
  };

  // The Ask page is the full version of this panel; a second button there would cover its input.
  if (pathname?.startsWith('/dashboard/uliza')) return null;

  return (
    <>
      {/* Floating button */}
      <button
        type="button"
        onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } setOpen((o) => !o); }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        aria-label={open ? 'Close Ask' : 'Open Ask assistant'}
        aria-expanded={open}
        title="Ask — drag to move (Alt + arrow keys)"
        style={position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}
        className={`fixed z-[87] grid h-12 w-12 touch-none select-none place-items-center rounded-full bg-emerald-800 text-white shadow-lg shadow-emerald-900/25 transition-[background-color,transform] hover:scale-105 hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 ${position ? '' : 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] sm:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:right-5'} ${drag.current?.moved ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        {open ? <X size={18} /> : <AskAvatar logoUrl={brand?.logoUrl} name={brand?.name} size={20} />}
        {!open && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
            <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-amber-500 dark:border-[var(--border-2)]" />
          </span>
        )}
      </button>

      {/* Chat panel */}
      {open && (
        <div
          role="dialog"
          aria-label="Ask assistant"
          style={panelStyle()}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] z-[87] flex h-[min(640px,calc(100dvh-7rem-env(safe-area-inset-bottom,0px)-env(safe-area-inset-top,0px)))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-[#e1e6dd] bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)] sm:bottom-20 sm:right-5"
        >
          <header className="flex items-center justify-between gap-2 border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <AskAvatar logoUrl={brand?.logoUrl} name={brand?.name} size={18} logoFailed={logoFailed} onError={() => setLogoFailed(true)} />
              <div>
                <p className="text-sm font-bold text-[var(--text-1)] dark:text-white">Ask</p>
                <p className="text-xs text-[var(--text-3)] dark:text-white/55">
                  {provider === 'rules-engine' ? 'Offline mode' : 'AI mode'} · data-grounded
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button type="button" title="New chat" aria-label="Start a new chat"
                  onClick={() => { setMessages([]); setInput(''); setFiles([]); setConvId(undefined); }}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-[var(--text-3)] hover:bg-[var(--surface-2)] dark:text-white/55 dark:hover:bg-white/10">
                  New
                </button>
              )}
              <Link href="/dashboard/uliza" onClick={() => setOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-[var(--accent-strong)] hover:bg-[var(--accent-soft)] dark:hover:bg-white/10">
                Full page
              </Link>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
                <AskAvatar logoUrl={brand?.logoUrl} name={brand?.name} size={40} />
                <p className="text-sm font-semibold text-[var(--text-1)] dark:text-white">
                  {timeGreeting()}
                  {brand?.name ? `, ${brand.name}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-3)] dark:text-white/55">{welcomeLine}</p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {suggestions.slice(0, 4).map((s) => (
                    <button key={s} type="button" onClick={() => void send(s)}
                      className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-strong)] transition hover:border-[var(--accent)]">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`flex min-w-0 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`min-w-0 max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed sm:max-w-[85%] ${
                  m.role === 'user'
                    ? 'whitespace-pre-wrap bg-[var(--brand-charcoal)] text-white shadow-sm dark:bg-white/[0.12]'
                    : 'w-full border border-[var(--border-1)] bg-white text-[var(--text-1)] shadow-[0_1px_3px_rgba(20,23,19,0.06)] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/90'
                }`}>
                  {m.role === 'assistant' ? (
                    <AssistantResponse
                      answer={m.content}
                      facts={m.facts}
                      sources={m.sources}
                      dataPeriod={m.dataPeriod}
                      followUps={m.followUps}
                      links={m.links}
                      citations={m.citations}
                      messageId={m.messageId}
                      feedback={m.feedback}
                      question={messages[i - 1]?.role === 'user' ? messages[i - 1].content : undefined}
                      page={pathname || undefined}
                      onFollowUp={(question) => void send(question)}
                      onNavigate={() => setOpen(false)}
                    />
                  ) : m.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-1)] bg-[var(--surface-2)] px-3.5 py-2 text-[13px] text-[var(--text-3)] dark:border-white/10 dark:bg-white/[0.05] dark:text-white/55">
                  <Loader2 size={14} className="animate-spin" /> Checking the guide and your records…
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-1.5 border-t border-[var(--border-1)] p-2.5 dark:border-white/10">
            <AskAttachmentPicker files={files} onChange={setFiles} disabled={loading} />
            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask anything…"
                aria-label="Message Ask"
                maxLength={2000}
                className="min-h-10 flex-1 rounded-xl border border-[#d9dfd5] bg-white px-3 text-[13px] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 dark:border-white/10 dark:bg-[#111310] dark:text-white"
              />
              <button type="submit" disabled={loading || (!input.trim() && !files.length)} aria-label="Send"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] transition hover:brightness-95 disabled:opacity-40">
                <Send size={16} />
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}


function AskAvatar({ logoUrl, name, size, logoFailed, onError }: { logoUrl?: string | null; name?: string | null; size: number; logoFailed?: boolean; onError?: () => void }) {
  const letter = (name || 'B').trim().charAt(0).toUpperCase();
  const px = Math.round(size * 2.4);
  if (logoUrl && !logoFailed) {
    return (
      <span className="relative block overflow-hidden rounded-full bg-emerald-800" style={{ width: px, height: px }}>
        <Image src={logoUrl} alt={name || 'Business'} width={px} height={px} unoptimized onError={onError} className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span className="grid place-items-center rounded-full bg-emerald-800 font-bold text-white dark:bg-emerald-700" style={{ width: Math.round(size * 2.4), height: Math.round(size * 2.4), fontSize: Math.max(12, Math.round(size * 0.9)) }}>
      {letter}
    </span>
  );
}
