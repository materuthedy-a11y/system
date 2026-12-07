const KEY = 'mizania.lastPage';
const HELP_PATH = '/dashboard/help-feedback';
const ASK_PATH = '/dashboard/uliza';

/** Remember the page a person was on, so a help ticket can say where the problem happened. */
export function rememberPage(pathname: string) {
  // Help and Ask pages are where people ask about another page, so they are not remembered.
  if (typeof window === 'undefined' || !pathname || pathname.startsWith(HELP_PATH) || pathname.startsWith(ASK_PATH)) return;
  try { window.sessionStorage.setItem(KEY, pathname); } catch { /* storage may be blocked */ }
}

/** The last page visited before Help & feedback or Ask, or '' when unknown. */
export function lastVisitedPage(): string {
  if (typeof window === 'undefined') return '';
  try { return window.sessionStorage.getItem(KEY) || ''; } catch { return ''; }
}

const HELP_DRAFT_KEY = 'mizania.helpDraft';
export interface HelpDraft { subject: string; message: string; pagePath?: string }

/** Hand a prepared ticket to Help & feedback (session storage, never the URL). */
export function saveHelpDraft(draft: HelpDraft) {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(draft)); } catch { /* storage may be blocked */ }
}

/** The prepared ticket, read once. */
export function takeHelpDraft(): HelpDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(HELP_DRAFT_KEY);
    window.sessionStorage.removeItem(HELP_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as HelpDraft) : null;
  } catch { return null; }
}
