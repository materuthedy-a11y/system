// Read-only offline cache for safe GET endpoints.
// Stores API envelopes in localStorage with a short TTL so list pages can still
// render when the device is offline. Mutations and auth traffic are never cached.

const PREFIX = 'mizania.offline.v1.';
const TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 60;

// Only cache endpoints whose data is safe to show stale for a few minutes.
const CACHEABLE = [
  /^\/products(\/|$|\?)/,
  /^\/customers(\/|$|\?)/,
  /^\/suppliers(\/|$|\?)/,
  /^\/inventory(\/|$|\?)/,
];

function pathOf(url: string | undefined): string {
  if (!url) return '';
  // config.url is relative to baseURL (/api/v1) — strip it if present.
  return url.replace(/^\/api\/v1/, '');
}

export function isCacheableGet(method: string | undefined, url: string | undefined): boolean {
  if ((method || 'get').toLowerCase() !== 'get') return false;
  if (typeof window === 'undefined') return false;
  const path = pathOf(url);
  if (!path.startsWith('/')) return false;
  if (path.startsWith('/auth')) return false;
  return CACHEABLE.some((re) => re.test(path));
}

function storageKey(url: string | undefined): string | null {
  const path = pathOf(url);
  if (!path) return null;
  try {
    const user = JSON.parse(localStorage.getItem('genuine.user') || 'null') as { businessId?: string } | null;
    return `${PREFIX}${user?.businessId || 'anon'}|${path}`;
  } catch {
    return `${PREFIX}anon|${path}`;
  }
}

export function offlineCacheRead(url: string | undefined): unknown | null {
  const key = storageKey(url);
  if (!key || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; payload: unknown };
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.payload;
  } catch {
    return null;
  }
}

export function offlineCacheWrite(url: string | undefined, payload: unknown): void {
  const key = storageKey(url);
  if (!key || typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), payload }));
    // Simple size guard: drop oldest entries if we exceed the cap.
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length > MAX_ENTRIES) {
      keys.sort().slice(0, keys.length - MAX_ENTRIES).forEach((k) => localStorage.removeItem(k));
    }
  } catch {
    // Quota exceeded — ignore; cache is best-effort.
  }
}
