/* eslint-disable react-hooks/refs -- the auth token ref is only read inside HttpClient's async request path, never during render; the compiler lint cannot prove that deferral */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { AuthApi, isMfaChallenge, sendLogout } from '@/core/api/auth';
import { classifyLoginError } from '@/core/auth-errors';
import { OctopApiError } from '@/core/api/errors';
import { HttpClient } from '@/core/api/http';
import { normalizeBaseUrl } from '@/core/api/urls';
import type { AgentSummary, LoginResult, MfaChallenge, OctopUser } from '@/core/api/types';
import { AgentsApi } from '@/core/api/agents';
import { resetChatEntry } from '@/features/chat-entry';
import { canListBridgeExperts, fetchBridgeRoster, mergeAgentRosters } from '@/core/bridge/roster';
import {
  classifySessionCheckError,
  parseCachedProfile,
  resolveRestoredSession,
  sameProfile,
  serializeCachedProfile,
  type SessionCheck,
} from '@/core/session-restore';
import { AppState, Linking } from 'react-native';
import { classifyFetchFailure } from '@/platform/network-failure';
import { StorageKeys, type SecureStorage } from '@/platform/secure-storage';

interface AuthContextValue {
  /** Null until the stored session (if any) is restored and validated. */
  ready: boolean;
  baseUrl: string | null;
  token: string | null;
  user: OctopUser | null;
  /** True after the server rejected a token — LoginScreen shows session_expired. */
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  /** Drop the active session (socket 4001 / explicit invalidate). */
  dropSession: () => void;
  login: (
    rawBaseUrl: string,
    username: string,
    password: string,
    captchaToken?: string,
  ) => Promise<void>;
  /** Finish a password login that came back as an MFA challenge. */
  completeMfa: (
    rawBaseUrl: string,
    mfaToken: string,
    method: 'totp' | 'recovery',
    code: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  /** Updates password; HttpClient persists any slid token automatically. */
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  /** Thrown errors from login carry a stable code for the UI. */
  httpClient: HttpClient;
  /** Bumps when login/logout/drop run — callers scope in-flight work to it. */
  sessionGeneration: number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const BASE_URL_KEY = StorageKeys.baseUrl;
const TOKEN_KEY = StorageKeys.accessToken;
const PROFILE_KEY = StorageKeys.cachedProfile;

/** How often a session restored from the cached profile asks the server again. */
const SESSION_RETRY_MS = 30_000;

/** Dev-only deep link that seeds a session for E2E runs. */
const DEV_SESSION_PREFIX = 'octopbot://dev-session';

export class LoginFlowError extends Error {
  constructor(
    readonly code:
      | 'invalid_url'
      | 'unreachable'
      | 'cors'
      | 'offline'
      | 'bad_credentials'
      | 'captcha_failed'
      | 'captcha'
      | 'mfa_required'
      | 'mfa_invalid'
      | 'locked'
      | 'disabled'
      | 'setup'
      | 'unavailable'
      | 'unknown',
    message: string,
    /** For `locked`: minutes until sign-in opens again, when the server says. */
    readonly minutes: number | null = null,
  ) {
    super(message);
  }
}

export class MfaRequiredError extends LoginFlowError {
  readonly challenge: MfaChallenge;

  constructor(challenge: MfaChallenge) {
    super('mfa_required', 'mfa required');
    this.challenge = challenge;
  }
}

function anonymousClient(base: string): HttpClient {
  return new HttpClient({
    baseUrl: base,
    getToken: () => Promise.resolve(null),
    onTokenRenewed: () => Promise.resolve(),
    onUnauthorized: () => undefined,
  });
}

function throwLoginError(error: unknown): never {
  if (error instanceof OctopApiError && error.code === 'MFA_INVALID') {
    throw new LoginFlowError('mfa_invalid', 'mfa invalid');
  }
  // Health is open even on a server with no users yet, so setup, lockout
  // and account state only surface here (or on MFA verify).
  const failure = classifyLoginError(error);
  // Tip captcha UI keys off captcha_failed; map both captcha kinds to it.
  const code = failure.kind === 'captcha' ? 'captcha_failed' : failure.kind;
  throw new LoginFlowError(
    code,
    `sign-in failed (${failure.kind})`,
    failure.kind === 'locked' ? failure.minutes : null,
  );
}

export function AuthProvider({
  children,
  storage,
}: {
  children: ReactNode;
  storage: SecureStorage;
}) {
  const [ready, setReady] = useState(false);
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<OctopUser | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  // False while the app runs on the cached profile because the server could
  // not be asked; drives the background re-check.
  const [sessionVerified, setSessionVerified] = useState(true);
  // Mirrored to React state so consumers can re-scope in-flight work.
  const [sessionGeneration, setSessionGeneration] = useState(0);

  // Token lives in a ref so the client identity is stable across sliding
  // renewals — a new client would tear down live chat sockets mid-turn.
  const tokenRef = useRef<string | null>(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  // Bumped on login / logout / drop so late renewals and 401s from a prior
  // session cannot rewrite the active one (audit finding #3).
  const sessionGenRef = useRef(0);

  const bumpSessionGeneration = useCallback(() => {
    sessionGenRef.current += 1;
    setSessionGeneration(sessionGenRef.current);
  }, []);

  const dropSession = useCallback(() => {
    // Only flag "session expired" when a token was actually present — logout
    // and post-clear 401s must not show that copy on the login screen.
    const hadSession = tokenRef.current !== null;
    bumpSessionGeneration();
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setSessionVerified(true);
    if (hadSession) {
      setSessionExpired(true);
    }
    void storage.delete(TOKEN_KEY);
    void storage.delete(PROFILE_KEY);
  }, [storage, bumpSessionGeneration]);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const persistToken = useCallback(
    async (value: string, expectedGen: number) => {
      if (expectedGen !== sessionGenRef.current) {
        return;
      }
      tokenRef.current = value;
      setToken(value);
      await storage.set(TOKEN_KEY, value);
    },
    [storage],
  );

  // Set once a check could not reach the server: the next good answer then
  // hands out a fresh `user` so screens keyed on it retry their loads.
  const checkFailedRef = useRef(false);

  /**
   * Asks the server who the stored token belongs to and applies the answer
   * to the session that was active when the check started. `cached` is the
   * profile the app shows meanwhile (null when it waits on this check).
   */
  const checkSession = useCallback(
    async (client: HttpClient, base: string, cached: OctopUser | null) => {
      const gen = sessionGenRef.current;
      let check: SessionCheck;
      try {
        check = { kind: 'valid', user: await new AuthApi(client).me() };
      } catch (error) {
        check = { kind: classifySessionCheckError(error) };
      }
      // Logout, login, or a 401 elsewhere already replaced this session.
      if (gen !== sessionGenRef.current) {
        return;
      }
      const outcome = resolveRestoredSession({ hasToken: true, cached, check });
      if (outcome.phase === 'signedIn') {
        if (outcome.verified) {
          const recovered = checkFailedRef.current;
          checkFailedRef.current = false;
          void storage
            .set(PROFILE_KEY, serializeCachedProfile(base, outcome.user))
            .catch(() => undefined);
          setUser(prev =>
            prev && !recovered && sameProfile(prev, outcome.user) ? prev : outcome.user,
          );
        } else {
          checkFailedRef.current = true;
          setUser(prev => prev ?? outcome.user);
        }
        setSessionVerified(outcome.verified);
      } else if (outcome.phase === 'signedOut' && outcome.expired) {
        // 401s already dropped the session via onUnauthorized; this covers
        // USER_DISABLED (403), which the client does not treat as auth loss.
        dropSession();
      }
    },
    [storage, dropSession],
  );

  // Keyed into httpClient deps so login/logout on the same baseUrl still
  // rebuilds the client against the new session generation.
  const sessionKey = user?.id ?? null;
  const httpClient = useMemo(() => {
    void sessionKey;
    const gen = sessionGenRef.current;
    return new HttpClient({
      baseUrl: baseUrl ?? 'http://localhost',
      getToken: () => Promise.resolve(tokenRef.current),
      onTokenRenewed: value => persistToken(value, gen),
      onUnauthorized: () => {
        if (sessionGenRef.current !== gen) {
          return;
        }
        dropSession();
      },
    });
  }, [baseUrl, sessionKey, persistToken, dropSession]);

  // Restore a persisted session, then validate it against the server.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let storedBase: string | null = null;
      let storedToken: string | null = null;
      let storedProfile: string | null = null;
      try {
        [storedBase, storedToken, storedProfile] = await Promise.all([
          storage.get(BASE_URL_KEY),
          storage.get(TOKEN_KEY),
          storage.get(PROFILE_KEY),
        ]);
        // Dev builds only: E2E can seed a session via
        // octopbot://dev-session?url=<base>&token=<jwt> (cold launch).
        if (__DEV__) {
          const initialUrl = await Linking.getInitialURL();
          if (initialUrl?.startsWith(DEV_SESSION_PREFIX)) {
            // Manual parse — the URL global is not guaranteed in every engine.
            const query = initialUrl.slice(initialUrl.indexOf('?') + 1);
            const param = (key: string) => {
              const hit = query.split('&').find(p => p.startsWith(`${key}=`));
              return hit ? decodeURIComponent(hit.slice(key.length + 1)) : null;
            };
            const seededUrl = param('url');
            const seededToken = param('token');
            if (seededUrl && seededToken) {
              storedBase = seededUrl;
              storedToken = seededToken;
              storedProfile = null;
              tokenRef.current = seededToken;
              await Promise.all([
                storage.set(BASE_URL_KEY, seededUrl),
                storage.set(TOKEN_KEY, seededToken),
                storage.delete(PROFILE_KEY),
              ]);
            }
          }
        }
      } catch {
        // Keychain/keystore unavailable: fall through to the login gate.
      }
      if (cancelled) {
        return;
      }
      if (!storedBase || !storedToken) {
        setReady(true);
        return;
      }
      tokenRef.current = storedToken;
      setBaseUrl(storedBase);
      setToken(storedToken);
      // A client built HERE from the restored values — the memoized one
      // still points at the pre-restore baseUrl on this render.
      const restoreGen = sessionGenRef.current;
      const restoreClient = new HttpClient({
        baseUrl: storedBase,
        getToken: () => Promise.resolve(tokenRef.current),
        onTokenRenewed: renewed => persistToken(renewed, restoreGen),
        onUnauthorized: () => {
          if (sessionGenRef.current !== restoreGen) {
            return;
          }
          dropSession();
        },
      });
      // With a cached profile the app opens at once and the check runs in
      // the background; an unreachable server must not mean the sign-in
      // screen. Without one, the launch screen waits for the check.
      const cached = parseCachedProfile(storedProfile, storedBase);
      const initial = resolveRestoredSession({
        hasToken: true,
        cached,
        check: { kind: 'pending' },
      });
      if (initial.phase === 'signedIn') {
        setUser(initial.user);
        setReady(true);
      }
      await checkSession(restoreClient, storedBase, cached);
      if (!cancelled) {
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // httpClient identity changes with baseUrl/token; restore runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage]);

  // Running on the cached profile: ask again every so often and whenever the
  // app returns to the foreground, until the server answers.
  useEffect(() => {
    if (sessionVerified || !user || !baseUrl) {
      return;
    }
    const retry = () => {
      void checkSession(httpClient, baseUrl, user);
    };
    const timer = setInterval(retry, SESSION_RETRY_MS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        retry();
      }
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [sessionVerified, user, baseUrl, httpClient, checkSession]);

  const commitSession = useCallback(
    async (base: string, result: LoginResult) => {
      // New generation before publishing credentials so in-flight renewals
      // from a previous session cannot overwrite this login.
      bumpSessionGeneration();
      await Promise.all([
        storage.set(BASE_URL_KEY, base),
        storage.set(TOKEN_KEY, result.access_token),
        storage.set(PROFILE_KEY, serializeCachedProfile(base, result.user)),
      ]);
      // Ref BEFORE state: child effects (app-shell reload) run before this
      // provider's token-sync effect in the same commit — the first
      // authenticated request must already carry the fresh token.
      tokenRef.current = result.access_token;
      setBaseUrl(base);
      setToken(result.access_token);
      setUser(result.user);
      setSessionVerified(true);
      checkFailedRef.current = false;
      setSessionExpired(false);
    },
    [storage, bumpSessionGeneration],
  );

  const login = useMemo<AuthContextValue['login']>(
    () => async (rawBaseUrl, username, password, captchaToken) => {
      let base: string;
      try {
        base = normalizeBaseUrl(rawBaseUrl);
      } catch {
        throw new LoginFlowError('invalid_url', 'invalid server URL');
      }
      const api = new AuthApi(anonymousClient(base));
      try {
        await api.health();
      } catch (error) {
        if (error instanceof OctopApiError && error.code === 'NETWORK_ERROR') {
          const failure = await classifyFetchFailure(`${base}/api/health`);
          throw new LoginFlowError(failure, `cannot reach server (${failure})`);
        }
        if (error instanceof OctopApiError && error.isSetupRequired) {
          throw new LoginFlowError('setup', 'server needs first-run setup');
        }
        throw error;
      }
      let result;
      try {
        result = await api.login(username, password, captchaToken);
      } catch (error) {
        throwLoginError(error);
      }
      if (isMfaChallenge(result)) {
        throw new MfaRequiredError(result);
      }
      await commitSession(base, result);
    },
    [commitSession],
  );

  const completeMfa = useMemo<AuthContextValue['completeMfa']>(
    () => async (rawBaseUrl, mfaToken, method, code) => {
      let base: string;
      try {
        base = normalizeBaseUrl(rawBaseUrl);
      } catch {
        throw new LoginFlowError('invalid_url', 'invalid server URL');
      }
      let result;
      try {
        result = await new AuthApi(anonymousClient(base)).verifyMfa(mfaToken, { method, code });
      } catch (error) {
        throwLoginError(error);
      }
      if (isMfaChallenge(result)) {
        throw new LoginFlowError('mfa_invalid', 'mfa invalid');
      }
      await commitSession(base, result);
    },
    [commitSession],
  );

  const logout = useMemo<AuthContextValue['logout']>(
    () => async () => {
      // The server records auth.logout only for an authenticated request:
      // send it with the token captured here, before anything is cleared.
      // Not awaited — offline, a sign-out must not wait on the network.
      const signingOut = tokenRef.current;
      if (baseUrl && signingOut) {
        void sendLogout(baseUrl, signingOut);
      }
      // New generation before clearing, so late renewals and 401s from this
      // session cannot touch the next one or flip sessionExpired.
      bumpSessionGeneration();
      resetChatEntry();
      tokenRef.current = null;
      await Promise.all([storage.delete(TOKEN_KEY), storage.delete(PROFILE_KEY)]);
      setToken(null);
      setUser(null);
      setSessionVerified(true);
      setSessionExpired(false);
    },
    [baseUrl, storage, bumpSessionGeneration],
  );

  const changePassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      await new AuthApi(httpClient).changePassword(oldPassword, newPassword);
    },
    [httpClient],
  );

  // Warm-launch seeds: the cold-start path reads getInitialURL, but an
  // intent delivered while the app is running arrives as a `url` event.
  useEffect(() => {
    if (!__DEV__) {
      return;
    }
    const sub = Linking.addEventListener('url', ({ url: initialUrl }) => {
      if (!initialUrl.startsWith(DEV_SESSION_PREFIX)) {
        return;
      }
      const query = initialUrl.slice(initialUrl.indexOf('?') + 1);
      const param = (key: string) => {
        const hit = query.split('&').find(p => p.startsWith(`${key}=`));
        return hit ? decodeURIComponent(hit.slice(key.length + 1)) : null;
      };
      const seededUrl = param('url');
      const seededToken = param('token');
      if (seededUrl && seededToken) {
        bumpSessionGeneration();
        const seedGen = sessionGenRef.current;
        tokenRef.current = seededToken;
        setBaseUrl(seededUrl);
        setToken(seededToken);
        void Promise.all([
          storage.set(BASE_URL_KEY, seededUrl),
          storage.set(TOKEN_KEY, seededToken),
          storage.delete(PROFILE_KEY),
        ]).then(() => {
          const restoreClient = new HttpClient({
            baseUrl: seededUrl,
            getToken: () => Promise.resolve(tokenRef.current),
            onTokenRenewed: value => persistToken(value, seedGen),
            onUnauthorized: () => {
              if (sessionGenRef.current !== seedGen) {
                return;
              }
              dropSession();
            },
          });
          new AuthApi(restoreClient)
            .me()
            .then(me => {
              if (sessionGenRef.current === seedGen) {
                setUser(me);
              }
            })
            .catch(() => undefined);
        });
      }
    });
    return () => sub.remove();
  }, [storage, persistToken, dropSession, bumpSessionGeneration]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      baseUrl,
      token,
      user,
      sessionExpired,
      clearSessionExpired,
      dropSession,
      login,
      completeMfa,
      logout,
      changePassword,
      httpClient,
      sessionGeneration,
    }),
    [
      ready,
      baseUrl,
      token,
      user,
      sessionExpired,
      clearSessionExpired,
      dropSession,
      login,
      completeMfa,
      logout,
      changePassword,
      httpClient,
      sessionGeneration,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return value;
}

/**
 * Agents fetch helper shared by the shell (drawer groups, home, experts).
 * Holders of cloud collab also receive experts on links that are connected
 * right now. A bridge failure leaves the local roster in place.
 */
export async function fetchAgents(
  httpClient: HttpClient,
  user?: Pick<OctopUser, 'role' | 'permissions'> | null,
): Promise<AgentSummary[]> {
  const local = await new AgentsApi(httpClient).list();
  if (!canListBridgeExperts(user)) {
    return local;
  }
  const remote = await fetchBridgeRoster(httpClient);
  return mergeAgentRosters(local, remote);
}
