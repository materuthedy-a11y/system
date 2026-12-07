import { apiClient, unwrap } from '@/lib/api';

export interface ChatResult {
  answer: string;
  sources: string[];
  provider: string;
  toolCalls: string[];
  followUps?: string[];
  dataPeriod?: string;
  facts?: ChatFact[];
  /** "Open page" buttons — only pages this user may open. */
  links?: ChatLink[];
  /** User-guide sections the answer came from. */
  citations?: ChatCitation[];
  conversationId?: string;
  /** The stored answer — used for 👍/👎. */
  messageId?: string;
}
export type FeedbackRating = 'UP' | 'DOWN';
export type FeedbackReason = 'WRONG' | 'UNCLEAR' | 'WRONG_NUMBERS' | 'OTHER';
export interface AnswerFeedback { rating: FeedbackRating; reason?: FeedbackReason | null; comment?: string | null }
export interface AskQualityReport {
  days: number;
  total: number;
  helpful: number;
  notHelpful: number;
  helpfulRate: number | null;
  reasons: Record<FeedbackReason, number>;
  recentNotHelpful: Array<{ question: string; answer: string; reason: FeedbackReason | null; comment: string | null; by: string; at: string }>;
  manualGaps: Array<{ question: string; askedAt: string }>;
}
export interface ChatFact { label: string; value: string }
export interface ChatLink { label: string; href: string }
export interface ChatCitation { id: string; title: string }
export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}
export interface ConversationDetail extends ConversationSummary {
  messages: Array<ChatMessage & { id: string; createdAt: string; feedback?: AnswerFeedback | null }>;
}

const MAX_HISTORY_MESSAGES = 10;
const MAX_HISTORY_MESSAGE_LENGTH = 2000;
const safePage = (page?: string) =>
  page && /^\/dashboard[A-Za-z0-9/_-]*$/.test(page) && page.length <= 160 ? page : undefined;

export const copilotAPI = {
  status: () => apiClient.get('/copilot/status').then((r) => unwrap<{ assistant: string; provider: string; llmConfigured: boolean }>(r)),
  suggestions: () => apiClient.get('/copilot/suggestions').then((r) => unwrap<{ suggestions: string[] }>(r)),
  /** `page` is the route the user asked from (no form data), so "what do I do here?" works. */
  chat: (message: string, history: ChatMessage[], files: File[] = [], conversationId?: string, page?: string) => {
    const safeHistory = history.slice(-MAX_HISTORY_MESSAGES).map(({ role, content }) => ({
      role,
      content: content.slice(0, MAX_HISTORY_MESSAGE_LENGTH),
    }));
    if (!files.length) {
      return apiClient
        .post('/copilot/chat', { message, history: safeHistory, conversationId, page: safePage(page) })
        .then((r) => unwrap<ChatResult>(r));
    }
    const body = new FormData();
    body.append('message', message);
    body.append('history', JSON.stringify(safeHistory));
    if (conversationId) body.append('conversationId', conversationId);
    if (safePage(page)) body.append('page', safePage(page)!);
    files.forEach((file) => body.append('files', file));
    return apiClient
      .post('/copilot/chat', body, { headers: { 'Content-Type': 'multipart/form-data' } })
      .then((r) => unwrap<ChatResult>(r));
  },
  conversations: () =>
    apiClient.get('/copilot/conversations').then((r) => unwrap<ConversationSummary[]>(r)),
  conversation: (id: string) =>
    apiClient.get(`/copilot/conversations/${id}`).then((r) => unwrap<ConversationDetail>(r)),
  /** 👍/👎 on one of your own answers; kept in this business only. */
  feedback: (messageId: string, body: AnswerFeedback) =>
    apiClient.post(`/copilot/messages/${messageId}/feedback`, body).then((r) => unwrap<AnswerFeedback>(r)),
  /** Ask quality report — Help desk agents (Owner/Admin) only. */
  quality: (days = 30) =>
    apiClient.get('/copilot/feedback/summary', { params: { days } }).then((r) => unwrap<AskQualityReport>(r)),
  deleteConversation: (id: string) =>
    apiClient.delete(`/copilot/conversations/${id}`).then((r) => unwrap<{ deleted: boolean }>(r)),
};
