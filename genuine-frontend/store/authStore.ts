import { create } from 'zustand';
import { authAPI, AuthUser, getApiError, isSessionRejected, RegisterRequest, tokenStorage } from '@/lib/api';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

// Set when a sign out could not reach the server: the HttpOnly refresh cookie and the server
// session are still valid, so the next load must finish the sign out instead of restoring it.
const PENDING_SIGN_OUT_KEY = 'mizania.pendingSignOut';
function pendingSignOut(value?: boolean) {
  try {
    if (value === undefined) return window.localStorage.getItem(PENDING_SIGN_OUT_KEY) === '1';
    if (value) window.localStorage.setItem(PENDING_SIGN_OUT_KEY, '1');
    else window.localStorage.removeItem(PENDING_SIGN_OUT_KEY);
  } catch {
    // Storage unavailable: nothing to remember or finish.
  }
  return false;
}

function resetDashboardWelcome() {
  try {
    window.sessionStorage.removeItem('mizania.dashboard.welcome.v2.shown');
  } catch {
    // The dashboard can still load if browser storage is unavailable.
  }
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  accessToken: string | null;
  idleExpiresAt: string | null;
  absoluteExpiresAt: string | null;
  idleTimeoutSeconds: number;
  error: string | null;
  /** `retryUnreachable`: keep retrying a refresh that failed because the server was unreachable (protected pages only). */
  initialize: (options?: { retryUnreachable?: boolean }) => Promise<void>;
  /** Resolves with whether the password used should be changed (it predates the strength rules). */
  login: (email: string, password: string) => Promise<{ passwordChangeRecommended: boolean }>;
  register: (input: RegisterRequest) => Promise<void>;
  /** `expired`: the session ran out (shows the expiry notice); otherwise a deliberate sign out. */
  logout: (options?: { expired?: boolean }) => Promise<void>;
  expireSession: () => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  clearError: () => void;
  syncToken: () => void;
  updateUser: (user: AuthUser) => void;
  refreshProfile: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  idleExpiresAt: null,
  absoluteExpiresAt: null,
  idleTimeoutSeconds: 30 * 60,
  error: null,

  initialize: async (options) => {
    if (pendingSignOut()) {
      set({ status: 'loading', error: null });
      try {
        await authAPI.refreshSession();
        await authAPI.logout();
        pendingSignOut(false);
      } catch (cause) {
        // Session already gone on the server: the sign out is complete.
        if (isSessionRejected(cause)) pendingSignOut(false);
      }
      tokenStorage.clear();
      set({ status: 'anonymous', user: null, accessToken: null, idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60, error: null });
      return;
    }
    const savedUser = tokenStorage.readUser();
    set({ status: 'loading', accessToken: tokenStorage.readAccess(), error: null });
    try {
      let accessToken = tokenStorage.readAccess();
      if (!accessToken) {
        // The access token lives in memory only, so every page load refreshes. If the server is
        // unreachable (restart, deploy), retry for ~60s before treating the user as signed out — the
        // login page cannot work while the server is down either.
        // The login page passes no option: it must never keep the Sign in button waiting.
        const retryDelays = savedUser && options?.retryUnreachable ? [1000, 2000, 4000, 8000, 15000, 15000, 15000] : [];
        let session: Awaited<ReturnType<typeof authAPI.refreshSession>> | undefined;
        for (let attempt = 0; !session; attempt += 1) {
          try {
            session = await authAPI.refreshSession();
          } catch (refreshError) {
            if (isSessionRejected(refreshError) || attempt >= retryDelays.length) throw refreshError;
            await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
          }
        }
        tokenStorage.updateTokens(session.accessToken, session);
        accessToken = session.accessToken;
      }
      const profile = await authAPI.getProfile();
      const current = savedUser || useAuthStore.getState().user;
      const sessionExpiry = tokenStorage.readSessionExpiry();
      set({
        status: 'authenticated',
        accessToken,
        idleExpiresAt: sessionExpiry.idleExpiresAt,
        absoluteExpiresAt: sessionExpiry.absoluteExpiresAt,
        idleTimeoutSeconds: sessionExpiry.idleTimeoutSeconds,
        user: { ...current, ...profile, businessName: profile.businessName || current?.businessName },
      });
    } catch (cause) {
      const savedAccess = tokenStorage.readAccess();
      if (!isSessionRejected(cause) && savedUser && savedAccess) {
        // Server unreachable while loading: keep the saved session instead of signing the user out.
        const sessionExpiry = tokenStorage.readSessionExpiry();
        set({
          status: 'authenticated',
          accessToken: savedAccess,
          user: savedUser,
          idleExpiresAt: sessionExpiry.idleExpiresAt,
          absoluteExpiresAt: sessionExpiry.absoluteExpiresAt,
          idleTimeoutSeconds: sessionExpiry.idleTimeoutSeconds,
          error: null,
        });
        return;
      }
      tokenStorage.clear();
      set({ status: 'anonymous', user: null, accessToken: null, idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60, error: null });
    }
  },

  login: async (email, password) => {
    set({ status: 'loading', error: null });
    try {
      const result = await authAPI.login({ email: email.trim(), password });
      pendingSignOut(false);
      tokenStorage.save(result.accessToken, result.user, result);
      resetDashboardWelcome();
      set({ status: 'authenticated', user: result.user, accessToken: result.accessToken, idleExpiresAt: result.idleExpiresAt, absoluteExpiresAt: result.absoluteExpiresAt, idleTimeoutSeconds: result.idleTimeoutSeconds, error: null });
      return { passwordChangeRecommended: result.passwordChangeRecommended === true };
    } catch (error) {
      const message = getApiError(error, 'Sign in failed. Check your details and try again.');
      set({ status: 'anonymous', error: message });
      throw new Error(message);
    }
  },

  register: async (input) => {
    set({ status: 'loading', error: null });
    try {
      const result = await authAPI.register(input);
      pendingSignOut(false);
      tokenStorage.save(result.accessToken, result.user, result);
      resetDashboardWelcome();
      set({ status: 'authenticated', user: result.user, accessToken: result.accessToken, idleExpiresAt: result.idleExpiresAt, absoluteExpiresAt: result.absoluteExpiresAt, idleTimeoutSeconds: result.idleTimeoutSeconds, error: null });
    } catch (error) {
      const message = getApiError(error, 'We could not create your account. Please try again.');
      set({ status: 'anonymous', error: message });
      throw new Error(message);
    }
  },

  logout: async (options) => {
    try {
      if (tokenStorage.readAccess()) await authAPI.logout();
    } catch (cause) {
      // Local sign out still completes if the API is unavailable or the session expired. When the
      // server was not reached, finish the server-side sign out on the next load.
      if (!isSessionRejected(cause)) pendingSignOut(true);
    } finally {
      resetDashboardWelcome();
      tokenStorage.notifySessionEnded(options?.expired ? 'session-ended' : 'signed-out');
      tokenStorage.clear();
      set({ status: 'anonymous', user: null, accessToken: null, idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60, error: null });
    }
  },

  expireSession: () => {
    tokenStorage.clear();
    set({ status: 'anonymous', user: null, accessToken: null, idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60, error: null });
  },

  changePassword: async (currentPassword, newPassword) => {
    await authAPI.changePassword(currentPassword, newPassword);
    // Every session was ended on purpose: tell open tabs it was a password change, not an expiry.
    tokenStorage.notifySessionEnded('password-changed');
    tokenStorage.clear();
    set({ status: 'anonymous', user: null, accessToken: null, idleExpiresAt: null, absoluteExpiresAt: null, idleTimeoutSeconds: 30 * 60, error: null });
  },

  clearError: () => set({ error: null }),
  syncToken: () => set({ accessToken: tokenStorage.readAccess(), ...tokenStorage.readSessionExpiry() }),
  updateUser: (user) => {
    tokenStorage.updateUser(user);
    set({ user });
  },
  refreshProfile: async () => {
    try {
      const profile = await authAPI.getProfile();
      const current = useAuthStore.getState().user;
      if (!current) return;
      const merged = { ...current, ...profile, businessName: profile.businessName || current.businessName };
      tokenStorage.updateUser(merged);
      set({ user: merged });
    } catch {
      // Keep the existing session if the profile refresh fails.
    }
  },
}));
