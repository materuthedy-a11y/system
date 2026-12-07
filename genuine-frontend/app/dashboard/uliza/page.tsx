'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useBusinessProfileStore } from '@/store/businessProfileStore';
import { BarChart3, History, Loader2, MessageSquarePlus, Send, Trash2, X } from 'lucide-react';
import { copilotAPI, type AnswerFeedback, type ChatMessage, type ChatResult, type ConversationSummary } from '@/lib/api/copilot';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import { AssistantResponse } from '@/components/uliza/ChatMessageContent';
import { AskAttachmentPicker } from '@/components/uliza/AskAttachmentPicker';
import { pickSubtitle, shuffle, timeGreeting } from '@/components/uliza/welcome';
import { lastVisitedPage } from '@/lib/navigation/lastPage';
import { useAuthStore } from '@/store/authStore';
import { AskQualityPanel } from '@/components/uliza/AskQualityPanel';

const surface = 'rounded-2xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)]';
type UiMessage = ChatMessage & Partial<Pick<ChatResult, 'sources' | 'followUps' | 'dataPeriod' | 'facts' | 'links' | 'citations' | 'messageId'>> & { feedback?: AnswerFeedback | null };

export default function UlizaPage() {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [provider, setProvider] = useState('rules-engine');
  const brand = useBusinessProfileStore((s) => s.brand);
  const [logoFailed, setLogoFailed] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [welcomeLine, setWelcomeLine] = useState(pickSubtitle);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | undefined>();
  const [showHistory, setShowHistory] = useState(false);
  // Help desk agents (Owner/Admin) also see how answers are rated.
  const canSeeQuality = useAuthStore((state) => state.user?.permissions.includes('settings.edit') ?? false);
  const [showQuality, setShowQuality] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const refreshConversations = () =>
    void copilotAPI.conversations().then(setConversations).catch(() => undefined);

  useEffect(() => {
    void copilotAPI.status().then((s) => setProvider(s.provider)).catch(() => undefined);
    void copilotAPI.suggestions().then((s) => setSuggestions(shuffle(s.suggestions))).catch(() => undefined);
    refreshConversations();
  }, []);

  useEffect(() => {
    if (messages.length === 0) setWelcomeLine(pickSubtitle());
  }, [messages.length]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading]);

  const send = async (text?: string) => {
    const message = (text ?? input).trim() || (files.length ? 'Please analyze the attached file(s).' : '');
    if (!message || loading) return;
    setInput('');
    const history = messages.slice(-10).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: 'user', content: message }]);
    setLoading(true);
    try {
      const res = await copilotAPI.chat(message, history, files, activeConvId, lastVisitedPage() || undefined);
      const { answer, ...metadata } = res;
      setMessages((m) => [...m, { role: 'assistant', content: answer, ...metadata }]);
      if (res.conversationId) setActiveConvId(res.conversationId);
      refreshConversations();
      if (res.followUps?.length) setSuggestions(res.followUps);
    } catch (e) {
      notify.error(getApiError(e, 'Ask could not answer — please try again'));
    } finally {
      setLoading(false);
    }
  };

  const newChat = () => {
    setMessages([]);
    setInput('');
    setFiles([]);
    setActiveConvId(undefined);
    setShowHistory(false);
  };

  const openConversation = async (id: string) => {
    try {
      const conv = await copilotAPI.conversation(id);
      setMessages(conv.messages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content, messageId: m.role === 'assistant' ? m.id : undefined, feedback: m.feedback })));
      setActiveConvId(conv.id);
      setShowHistory(false);
    } catch {
      notify.error('Could not load that conversation');
    }
  };

  const removeConversation = async (id: string) => {
    try {
      await copilotAPI.deleteConversation(id);
      if (activeConvId === id) newChat();
      refreshConversations();
    } catch {
      notify.error('Could not delete that conversation');
    }
  };

  return (
    <main data-fill-screen className="mx-auto flex h-[calc(100dvh-8.75rem-env(safe-area-inset-bottom,0px)-env(safe-area-inset-top,0px))] min-h-[320px] w-full min-w-0 max-w-[1600px] flex-col gap-4 p-0 md:h-[calc(100dvh-9rem)] lg:h-[calc(100dvh-12rem)]">
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AskAvatar logoUrl={brand?.logoUrl} name={brand?.name} size={22} logoFailed={logoFailed} onError={() => setLogoFailed(true)} />
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[var(--text-1)] dark:text-white">Ask</h1>
            <p className="truncate text-xs text-[var(--text-3)] dark:text-white/55">
              Ask · your business assistant · {provider === 'rules-engine' ? 'offline mode' : 'AI mode'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={newChat} title="New chat"
            className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-1)] text-[var(--text-2)] transition hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white/70 dark:hover:bg-white/5">
            <MessageSquarePlus size={16} />
          </button>
          {canSeeQuality && (
            <button type="button" onClick={() => setShowQuality((v) => !v)} title="Answer quality" aria-label="Answer quality" aria-pressed={showQuality}
              className={`grid h-9 w-9 place-items-center rounded-xl border transition ${showQuality ? 'border-[var(--brand-charcoal)] bg-[var(--brand-charcoal)] text-white dark:border-white/20 dark:bg-white/15' : 'border-[var(--border-1)] text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white/70 dark:hover:bg-white/5'}`}>
              <BarChart3 size={16} />
            </button>
          )}
          <button type="button" onClick={() => setShowHistory((v) => !v)} title="Chat history"
            className={`grid h-9 w-9 place-items-center rounded-xl border transition ${showHistory ? 'border-[var(--brand-charcoal)] bg-[var(--brand-charcoal)] text-white dark:border-white/20 dark:bg-white/15' : 'border-[var(--border-1)] text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white/70 dark:hover:bg-white/5'}`}>
            <History size={16} />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 gap-4">
      {showHistory && (
        <aside className={`${surface} flex w-full min-w-0 max-w-none flex-col overflow-hidden md:w-72 md:max-w-xs md:shrink-0`} aria-label="Chat history">
          <div className="flex items-center justify-between border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10">
            <span className="text-sm font-semibold text-[var(--text-1)] dark:text-white">Chats</span>
            <button type="button" onClick={() => setShowHistory(false)} aria-label="Close history"
              className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-3)] hover:bg-[var(--surface-2)] dark:text-white/55 dark:hover:bg-white/5">
              <X size={15} />
            </button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {conversations.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-[var(--text-3)] dark:text-white/45">
                No saved chats yet — send a message and it will appear here.
              </p>
            )}
            {conversations.map((c) => (
              <div key={c.id}
                className={`group flex items-center gap-1 rounded-xl px-2 py-2 text-sm transition ${c.id === activeConvId ? 'bg-[var(--accent-soft)] font-semibold text-[var(--text-1)] dark:text-white' : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:text-white/70 dark:hover:bg-white/5'}`}>
                <button type="button" onClick={() => void openConversation(c.id)} className="min-w-0 flex-1 truncate text-left">
                  {c.title}
                </button>
                <button type="button" onClick={() => void removeConversation(c.id)} aria-label={`Delete ${c.title}`}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-[var(--text-3)] opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 dark:text-white/45 dark:hover:bg-red-950/40">
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </aside>
      )}

      {showQuality && <AskQualityPanel onClose={() => setShowQuality(false)} />}
      <section className={`${surface} ${showHistory || showQuality ? 'hidden' : 'flex'} ${showHistory && !showQuality ? 'md:flex' : ''} min-h-0 min-w-0 flex-1 flex-col overflow-hidden`} aria-label="Chat">
        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-3 sm:p-6">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <AskAvatar logoUrl={brand?.logoUrl} name={brand?.name} size={40} />
              <div>
                <p className="font-semibold text-[var(--text-1)] dark:text-white">
                  {timeGreeting()}
                  {brand?.name ? `, ${brand.name}` : ''}
                </p>
                <p className="mt-1 max-w-sm text-sm text-[var(--text-3)] dark:text-white/55">{welcomeLine}</p>
              </div>
              <div className="flex max-w-lg flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)}
                    className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-strong)] transition hover:border-[var(--accent)]">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex min-w-0 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`min-w-0 max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[85%] ${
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
                    page={lastVisitedPage() || undefined}
                    onFollowUp={(question) => void send(question)}
                  />
                ) : m.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-1)] bg-[var(--surface-2)] px-4 py-2.5 text-sm text-[var(--text-3)] dark:border-white/10 dark:bg-white/[0.05] dark:text-white/55">
                <Loader2 size={15} className="animate-spin" /> Ask is checking the guide and your records…
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void send(); }}
          className="space-y-2 border-t border-[var(--border-1)] p-3 dark:border-white/10"
        >
          <AskAttachmentPicker files={files} onChange={setFiles} disabled={loading} />
          <div className="flex items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask how to do something, or about your sales, stock, debts…"
              aria-label="Message Ask"
              maxLength={2000}
              className="min-h-11 flex-1 rounded-xl border border-[var(--border-1)] bg-white px-4 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 dark:border-white/10 dark:bg-[var(--surface-0)] dark:text-white"
            />
            <button type="submit" disabled={loading || (!input.trim() && !files.length)} aria-label="Send"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] transition hover:brightness-95 disabled:opacity-40">
              <Send size={17} />
            </button>
          </div>
        </form>
      </section>
      </div>
    </main>
  );
}


function AskAvatar({ logoUrl, name, size, logoFailed, onError }: { logoUrl?: string | null; name?: string | null; size: number; logoFailed?: boolean; onError?: () => void }) {
  const letter = (name || 'B').trim().charAt(0).toUpperCase();
  const px = Math.round(size * 2.2);
  if (logoUrl && !logoFailed) {
    return (
      <span className="relative block overflow-hidden rounded-2xl bg-emerald-800 shadow-sm" style={{ width: px, height: px }}>
        <Image src={logoUrl} alt={name || 'Business'} width={px} height={px} unoptimized onError={onError} className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span className="grid place-items-center rounded-2xl bg-emerald-800 font-bold text-white shadow-sm dark:bg-emerald-700" style={{ width: px, height: px, fontSize: Math.max(14, Math.round(size * 0.8)) }}>
      {letter}
    </span>
  );
}
