/**
 * OAuth 2.0 (client credentials and password grants). Tokens are cached in this browser only, keyed by the
 * resolved settings, so they are never saved with a request or shared with the workspace.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthConfig } from '../types';
import { utf8Base64 } from './request';
import { runRequest } from './runner';
import { resolve, type VarMap } from './variables';

export interface OAuthToken {
  accessToken: string;
  tokenType: string;
  /** ms since epoch; null when the server didn't say */
  expiresAt: number | null;
  obtainedAt: number;
}

interface TokenStore {
  tokens: Record<string, OAuthToken>;
  set: (key: string, token: OAuthToken) => void;
  remove: (key: string) => void;
}

export const useOAuthTokens = create<TokenStore>()(
  persist(
    (set) => ({
      tokens: {},
      set: (key, token) => set((s) => ({ tokens: { ...s.tokens, [key]: token } })),
      remove: (key) =>
        set((s) => {
          const tokens = { ...s.tokens };
          delete tokens[key];
          return { tokens };
        }),
    }),
    { name: 'magidoc-oauth-tokens' },
  ),
);

/** Settings that identify a token (resolved, so {{variables}} for different environments get different tokens). */
export function oauthKey(auth: AuthConfig, scope: VarMap): string {
  const r = (s?: string) => resolve(s ?? '', scope).trim();
  return [auth.grantType ?? 'client_credentials', r(auth.tokenUrl), r(auth.clientId), r(auth.scope), r(auth.audience), auth.grantType === 'password' ? r(auth.username) : ''].join('\u0001');
}

/** Tokens count as expired 30 s early, so a request never goes out with one that dies in flight. */
export const isFresh = (t: OAuthToken | undefined, now = Date.now()): t is OAuthToken => !!t && (t.expiresAt === null || t.expiresAt - 30_000 > now);

export function cachedToken(auth: AuthConfig, scope: VarMap): OAuthToken | undefined {
  const t = useOAuthTokens.getState().tokens[oauthKey(auth, scope)];
  return isFresh(t) ? t : undefined;
}

/** What's missing before a token can be requested; null when ready. */
export function oauthProblem(auth: AuthConfig, scope: VarMap): string | null {
  const r = (s?: string) => resolve(s ?? '', scope).trim();
  if (!r(auth.tokenUrl)) return 'Add a token URL';
  if (!/^https?:\/\//i.test(r(auth.tokenUrl))) return 'The token URL must start with http:// or https://';
  if (!r(auth.clientId)) return 'Add a client ID';
  if (auth.grantType === 'password' && !r(auth.username)) return 'Add a username';
  return null;
}

/** The token request, exactly as it will be sent (exported for tests). */
export function tokenRequest(auth: AuthConfig, scope: VarMap) {
  const r = (s?: string) => resolve(s ?? '', scope).trim();
  const form = new URLSearchParams();
  form.set('grant_type', auth.grantType ?? 'client_credentials');
  if (auth.grantType === 'password') {
    form.set('username', r(auth.username));
    form.set('password', resolve(auth.password ?? '', scope));
  }
  if (r(auth.scope)) form.set('scope', r(auth.scope));
  if (r(auth.audience)) form.set('audience', r(auth.audience));
  const headers = [
    { key: 'Content-Type', value: 'application/x-www-form-urlencoded' },
    { key: 'Accept', value: 'application/json' },
  ];
  const secret = resolve(auth.clientSecret ?? '', scope);
  if ((auth.clientAuth ?? 'header') === 'header') {
    headers.push({ key: 'Authorization', value: `Basic ${utf8Base64(`${encodeURIComponent(r(auth.clientId))}:${encodeURIComponent(secret)}`)}` });
  } else {
    form.set('client_id', r(auth.clientId));
    if (secret) form.set('client_secret', secret);
  }
  return { method: 'POST', url: r(auth.tokenUrl), headers, body: { mode: 'raw', raw: form.toString() } };
}

/** Reads a token endpoint's answer (JSON, or form-encoded as some old servers do). */
export function parseTokenResponse(status: number, body: string, now = Date.now()): OAuthToken {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(body);
  } catch {
    data = Object.fromEntries(new URLSearchParams(body));
  }
  if (status >= 400 || data.error) {
    const why = [data.error, data.error_description].filter(Boolean).join(': ');
    throw new Error(`The token URL answered ${status || 'with an error'}${why ? ` (${why})` : ''}`);
  }
  const accessToken = typeof data.access_token === 'string' ? data.access_token : '';
  if (!accessToken) throw new Error('The token URL did not return an access_token');
  const expiresIn = Number(data.expires_in);
  const tokenType = typeof data.token_type === 'string' && data.token_type ? data.token_type : 'Bearer';
  return {
    accessToken,
    // "bearer" (lower case) is common; servers expect "Bearer" in the header
    tokenType: tokenType.toLowerCase() === 'bearer' ? 'Bearer' : tokenType,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : null,
    obtainedAt: now,
  };
}

/** Asks the token URL for a new token and caches it. */
export async function fetchToken(wsId: string, auth: AuthConfig, scope: VarMap): Promise<OAuthToken> {
  const problem = oauthProblem(auth, scope);
  if (problem) throw new Error(problem);
  const res = await runRequest(wsId, { ...tokenRequest(auth, scope), requestName: 'OAuth 2.0 token' });
  if (res.error) throw new Error(res.error);
  const token = parseTokenResponse(res.status, res.bodyEncoding === 'text' ? res.body : '');
  useOAuthTokens.getState().set(oauthKey(auth, scope), token);
  return token;
}

/** A valid token: the cached one, or a new one when there is none or it expired. */
export async function ensureToken(wsId: string, auth: AuthConfig, scope: VarMap): Promise<OAuthToken> {
  return cachedToken(auth, scope) ?? fetchToken(wsId, auth, scope);
}
