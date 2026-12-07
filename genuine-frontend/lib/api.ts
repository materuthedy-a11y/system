import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { clearBusinessDateSettings } from '@/lib/format/businessDate';

// Keep browser traffic same-origin. Next.js rewrites /api/v1 to the configured backend,
// so HttpOnly refresh cookies work without third-party cookies or browser-exposed API tokens.
export const API_URL = '/api/v1';

const LEGACY_ACCESS_TOKEN_KEY = 'genuine.accessToken';
const LEGACY_REFRESH_TOKEN_KEY = 'genuine.refreshToken';
const USER_KEY = 'genuine.user';
const AUTH_CHANNEL = 'mizania-auth';

// Earlier builds kept tenant API responses (products, customers, suppliers, inventory) in
// localStorage for offline reads. That cache was keyed only by business, survived logout and
// bypassed server authorization, so it is removed; purge any copies still on this device.
const RETIRED_OFFLINE_CACHE_PREFIX = 'mizania.offline.v1.';
if (typeof window !== 'undefined') {
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(RETIRED_OFFLINE_CACHE_PREFIX))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Storage unavailable (private mode / disabled): nothing was cached there either.
  }
}

let accessTokenInMemory: string | null = null;
let sessionExpiryInMemory: { idleExpiresAt: string | null; absoluteExpiresAt: string | null; idleTimeoutSeconds: number } = {
  idleExpiresAt: null,
  absoluteExpiresAt: null,
  idleTimeoutSeconds: 30 * 60,
};

type ApiEnvelope<T> = { data?: T; message?: string | string[] };

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  firstName: string;
  lastName: string;
  businessId: string;
  businessName?: string;
  roles: string[];
  permissions: string[];
  avatar?: string | null;
  /** Access to every location (business-wide reports). Missing on older sessions = unknown. */
  businessWideAccess?: boolean;
}

export interface ActiveAuthSession {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  isCurrent: boolean;
}

export interface AuthResponse {
  accessToken: string;
  expiresIn: number;
  idleTimeoutSeconds: number;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  /** Login only: the password used does not meet the current strength rules. */
  passwordChangeRecommended?: boolean;
  user: AuthUser;
}

type RetriableRequest = InternalAxiosRequestConfig & {
  _authRetry?: boolean;
  /** Automatic retries already made for a transient network failure (reads only). */
  _networkRetry?: number;
  _slowTimer?: ReturnType<typeof setTimeout>;
};

/** A request still running after this long tells the UI the connection is slow. */
const SLOW_REQUEST_MS = 6_000;
const READ_METHODS = new Set(['get', 'head', 'options']);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function clearSlowTimer(config?: RetriableRequest) {
  if (config?._slowTimer) {
    clearTimeout(config._slowTimer);
    config._slowTimer = undefined;
  }
}

/**
 * Network problems worth retrying for a read: no answer at all, a timeout, or a gateway that
 * briefly could not reach the API (deploys, cold starts, a flaky mobile connection).
 */
function isTransientFailure(error: AxiosError): boolean {
  if (error.code === 'ERR_CANCELED') return false;
  if (!error.response) return true;
  return [502, 503, 504].includes(error.response.status);
}

export const tokenStorage = {
  readAccess: () => accessTokenInMemory,
  readSessionExpiry: () => sessionExpiryInMemory,
  readUser: () => {
    if (typeof window === 'undefined') return null;
    try {
      const value = localStorage.getItem(USER_KEY);
      return value ? (JSON.parse(value) as AuthUser) : null;
    } catch {
      localStorage.removeItem(USER_KEY);
      return null;
    }
  },
  save(accessToken: string, user: AuthUser, session?: { idleExpiresAt: string; absoluteExpiresAt: string; idleTimeoutSeconds: number }) {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    accessTokenInMemory = accessToken;
    sessionExpiryInMemory = {
      idleExpiresAt: session?.idleExpiresAt || null,
      absoluteExpiresAt: session?.absoluteExpiresAt || null,
      idleTimeoutSeconds: session?.idleTimeoutSeconds || 30 * 60,
    };
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  updateAccess(accessToken: string) {
    accessTokenInMemory = accessToken;
  },
  updateTokens(accessToken: string, session: { idleExpiresAt: string; absoluteExpiresAt: string; idleTimeoutSeconds: number }) {
    accessTokenInMemory = accessToken;
    sessionExpiryInMemory = session;
  },
  updateUser(user: AuthUser) {
    if (typeof window !== 'undefined') localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  /** Tell other tabs (and this tab's layout) the session is over: 'signed-out' is a deliberate sign out. */
  notifySessionEnded(type: 'session-ended' | 'signed-out' | 'password-changed' = 'session-ended') {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(AUTH_CHANNEL);
    channel.postMessage({ type });
    channel.close();
  },
  clear() {
    if (typeof window === 'undefined') return;
    accessTokenInMemory = null;
    sessionExpiryInMemory = { idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60 };
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    clearBusinessDateSettings();
    document.cookie = 'genuine-session=; Path=/; Max-Age=0; SameSite=Lax';
  },
};

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  // Slow mobile networks and cold-started servers can take a while; reads are also retried.
  timeout: 60_000,
  withCredentials: true,
});

apiClient.interceptors.request.use((config) => {
  const token = tokenStorage.readAccess();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (typeof window !== 'undefined') {
    const request = config as RetriableRequest;
    clearSlowTimer(request);
    request._slowTimer = setTimeout(() => {
      window.dispatchEvent(new CustomEvent('mizania:slow-request'));
    }, SLOW_REQUEST_MS);
  }
  return config;
});

/**
 * True only when the server answered and rejected the session (invalid/expired refresh token).
 * A network failure or 5xx (server restarting, deploy, proxy down) is not a rejection and must
 * not sign the user out.
 */
export function isSessionRejected(error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 400 || status === 401 || status === 403;
}

let refreshInFlight: Promise<{ accessToken: string; expiresIn: number; idleTimeoutSeconds: number; idleExpiresAt: string; absoluteExpiresAt: string }> | null = null;

async function rotateRefreshToken(): Promise<{ accessToken: string; expiresIn: number; idleTimeoutSeconds: number; idleExpiresAt: string; absoluteExpiresAt: string }> {
  const rotate = async () => {
    const response = await apiClient.post<ApiEnvelope<{ accessToken: string; expiresIn: number; idleTimeoutSeconds: number; idleExpiresAt: string; absoluteExpiresAt: string }>>(
      '/auth/refresh',
      {},
    );
    const payload = response.data.data ?? (response.data as unknown as { accessToken: string; expiresIn: number; idleTimeoutSeconds: number; idleExpiresAt: string; absoluteExpiresAt: string });
    if (!payload?.accessToken || !payload.idleExpiresAt || !payload.absoluteExpiresAt || !payload.idleTimeoutSeconds) {
      throw new Error('Refresh response did not include session details');
    }
    tokenStorage.updateTokens(payload.accessToken, payload);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('genuine:token-refreshed', { detail: payload }));
    return payload;
  };

  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('genuine-auth-token-refresh', rotate);
  }
  return rotate();
}

apiClient.interceptors.response.use(
  (response) => {
    clearSlowTimer(response.config as RetriableRequest);
    return response;
  },
  async (error: AxiosError<ApiEnvelope<unknown>>) => {
    const original = error.config as RetriableRequest | undefined;
    clearSlowTimer(original);
    // Reads are safe to repeat: ride out a dropped connection or a slow server before telling
    // the user anything. Writes are never repeated automatically (they could be saved twice).
    const method = (original?.method || 'get').toLowerCase();
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (original && READ_METHODS.has(method) && online && isTransientFailure(error)) {
      const attempt = original._networkRetry ?? 0;
      const maxRetries = error.code === 'ECONNABORTED' ? 1 : 2;
      if (attempt < maxRetries) {
        original._networkRetry = attempt + 1;
        await sleep(1_500 * 2 ** attempt);
        return apiClient(original);
      }
    }
    const isAuthEntryRequest = /\/auth\/(login|register|refresh|forgot-password|reset-password|restore-workspace)(\?|$)/.test(
      original?.url || '',
    );

    if (error.response?.status === 401 && original && !original._authRetry && !isAuthEntryRequest) {
      if (typeof window !== 'undefined') {
        original._authRetry = true;
        try {
          refreshInFlight ??= rotateRefreshToken().finally(() => {
            refreshInFlight = null;
          });
          const session = await refreshInFlight;
          original.headers.Authorization = `Bearer ${session.accessToken}`;
          return apiClient(original);
        } catch (refreshError) {
          if (!isSessionRejected(refreshError)) {
            // Server unreachable or failing: keep the session and surface a connection error.
            window.dispatchEvent(new CustomEvent('mizania:api-error', {
              detail: { message: getApiError(refreshError, 'We could not reach Mizania. Check your internet connection and try again.') },
            }));
            return Promise.reject(refreshError);
          }
          tokenStorage.notifySessionEnded();
          tokenStorage.clear();
          if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
            window.location.assign('/login?reason=session-expired');
          }
        }
      }
    }
    if (typeof window !== 'undefined' && !isAuthEntryRequest && error.response?.status !== 401) {
      const message = getApiError(error, 'Could not complete this request.');
      window.dispatchEvent(new CustomEvent('mizania:api-error', { detail: { message } }));
    }
    return Promise.reject(error);
  },
);

export function unwrap<T>(response: { data: ApiEnvelope<T> | T }): T {
  const body = response.data as ApiEnvelope<T>;
  return body && typeof body === 'object' && 'data' in body
    ? (body.data as T)
    : (body as T);
}

export function getApiError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 429) {
      const seconds = Number(error.response.headers?.['retry-after']);
      if (Number.isFinite(seconds) && seconds > 0) {
        const minutes = Math.ceil(seconds / 60);
        return seconds < 60
          ? `Too many attempts. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
          : `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
      }
      return 'Too many attempts. Please wait a few minutes and try again.';
    }
    const message = error.response?.data?.message;
    if (Array.isArray(message)) return message.join('. ');
    // Framework route-not-found text ("Cannot GET /api/v1/…") is not for users: the app and the
    // API are out of step (e.g. mid-deploy), so fall through to the page's own message.
    if (typeof message === 'string' && /^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \//.test(message))
      return fallback;
    if (typeof message === 'string' && message.trim()) return message;
    const saving = ['post', 'put', 'patch', 'delete'].includes((error.config?.method || '').toLowerCase());
    if (!error.response && typeof navigator !== 'undefined' && navigator.onLine === false)
      return 'You are offline. Check your internet connection and try again — nothing on this page has been lost.';
    if (error.code === 'ECONNABORTED')
      return saving
        ? 'This is taking longer than usual, probably because the connection is slow. Check whether your change was saved before trying again.'
        : 'This is taking longer than usual, probably because the connection is slow. Please try again.';
    if (!error.response) return 'We could not reach Mizania. Check your internet connection and try again.';
    // A 5xx without an API message comes from the proxy: the API itself is not answering.
    if ((error.response?.status ?? 0) >= 500)
      return 'Mizania is having a temporary problem on our side. Please try again in a moment.';
  }
  return fallback;
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  businessName: string;
  businessType: string;
}

export interface UserProfile extends AuthUser {
  phone?: string;
  avatar?: string;
}

/** The signed-in user's own account (Account → Profile). */
export interface AccountProfile extends AuthUser {
  phone: string | null;
  memberSince: string | null;
  lastSignIn: string | null;
  /** Set when the user has a cover photo; fetch it with authAPI.getCoverPhoto(). */
  coverPhoto: string | null;
  allLocations: boolean;
  locations: string[];
}

export interface UpdateAccountProfileInput {
  firstName?: string;
  lastName?: string;
  /** Empty string clears the number. */
  phone?: string;
}

export const authAPI = {
  async refreshSession() {
    return rotateRefreshToken();
  },
  async login(data: { email: string; password: string }) {
    return unwrap<AuthResponse>(await apiClient.post('/auth/login', data));
  },
  async register(data: RegisterRequest) {
    return unwrap<AuthResponse>(await apiClient.post('/auth/register', data));
  },
  async forgotPassword(email: string) {
    return unwrap<{ message: string }>(await apiClient.post('/auth/forgot-password', { email }));
  },
  async restoreWorkspace(email: string, password: string) {
    return unwrap<{ message: string }>(await apiClient.post('/auth/restore-workspace', { email, password }));
  },
  async resetPassword(token: string, newPassword: string) {
    return unwrap<{ message: string }>(await apiClient.post('/auth/reset-password', { token, newPassword }));
  },
  async changePassword(currentPassword: string, newPassword: string) {
    return unwrap<{ message: string }>(await apiClient.patch('/auth/change-password', { currentPassword, newPassword }));
  },
  async getProfile() {
    return unwrap<UserProfile>(await apiClient.get('/auth/me'));
  },
  async getAccountProfile() {
    return unwrap<AccountProfile>(await apiClient.get('/auth/profile'));
  },
  async updateAccountProfile(input: UpdateAccountProfileInput) {
    return unwrap<{ firstName: string; lastName: string; phone: string | null; name: string }>(await apiClient.patch('/auth/profile', input));
  },
  async updateCoverPhoto(coverPhoto: string) {
    return unwrap<{ coverPhoto: string | null }>(await apiClient.patch('/auth/profile/cover', { coverPhoto }));
  },
  async getCoverPhoto() {
    return (await apiClient.get('/auth/profile/cover', { responseType: 'blob' })).data as Blob;
  },
  async updateAvatar(avatar: string) {
    return unwrap<{ avatar: string | null }>(await apiClient.patch('/auth/profile/avatar', { avatar }));
  },
  async getAvatar() {
    return (await apiClient.get('/auth/profile/avatar', { responseType: 'blob' })).data as Blob;
  },
  async logout() {
    return unwrap<{ message: string }>(await apiClient.post('/auth/logout', {}));
  },
  async listSessions() {
    return unwrap<ActiveAuthSession[]>(await apiClient.get('/auth/sessions'));
  },
  async revokeSession(sessionId: string) {
    return unwrap<{ message: string }>(await apiClient.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`));
  },
};
