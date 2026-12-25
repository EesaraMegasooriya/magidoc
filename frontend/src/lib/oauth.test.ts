import { describe, expect, it } from 'vitest';
import type { AuthConfig } from '../types';
import { isFresh, oauthKey, oauthProblem, parseTokenResponse, tokenRequest } from './oauth';
import { buildRequest, newDraft } from './request';
import { buildScope } from './variables';

const scope = buildScope([{ source: 'Env', vars: [{ id: '1', key: 'cid', value: 'my app', enabled: true }, { id: '2', key: 'secret', value: 's3:cret', enabled: true }] }]);
const auth: AuthConfig = { type: 'oauth2', grantType: 'client_credentials', tokenUrl: 'https://auth.test/token', clientId: '{{cid}}', clientSecret: '{{secret}}', scope: 'read write', clientAuth: 'header' };

describe('tokenRequest', () => {
  it('sends client credentials as a Basic header with form-encoded body', () => {
    const r = tokenRequest(auth, scope);
    expect(r).toMatchObject({ method: 'POST', url: 'https://auth.test/token' });
    expect(r.body.raw).toBe('grant_type=client_credentials&scope=read+write');
    const basic = r.headers.find((h) => h.key === 'Authorization')!.value;
    expect(atob(basic.replace('Basic ', ''))).toBe('my%20app:s3%3Acret');
  });
  it('can put credentials in the body, and supports the password grant', () => {
    const r = tokenRequest({ ...auth, clientAuth: 'body', grantType: 'password', username: 'ada', password: 'pw&1' }, scope);
    const form = new URLSearchParams(r.body.raw);
    expect(Object.fromEntries(form)).toEqual({ grant_type: 'password', username: 'ada', password: 'pw&1', scope: 'read write', client_id: 'my app', client_secret: 's3:cret' });
    expect(r.headers.some((h) => h.key === 'Authorization')).toBe(false);
  });
});

describe('parseTokenResponse', () => {
  it('reads tokens and expiry, normalising "bearer"', () => {
    expect(parseTokenResponse(200, '{"access_token":"abc","token_type":"bearer","expires_in":3600}', 1000)).toEqual({ accessToken: 'abc', tokenType: 'Bearer', expiresAt: 3_601_000, obtainedAt: 1000 });
    expect(parseTokenResponse(200, 'access_token=xyz&token_type=MAC', 0)).toMatchObject({ accessToken: 'xyz', tokenType: 'MAC', expiresAt: null });
  });
  it('explains errors', () => {
    expect(() => parseTokenResponse(401, '{"error":"invalid_client","error_description":"Bad secret"}')).toThrow('401 (invalid_client: Bad secret)');
    expect(() => parseTokenResponse(200, '{"token":"nope"}')).toThrow('access_token');
  });
});

describe('helpers', () => {
  it('treats tokens as expired 30 s early', () => {
    expect(isFresh({ accessToken: 'a', tokenType: 'Bearer', expiresAt: 100_000, obtainedAt: 0 }, 60_000)).toBe(true);
    expect(isFresh({ accessToken: 'a', tokenType: 'Bearer', expiresAt: 100_000, obtainedAt: 0 }, 80_000)).toBe(false);
    expect(isFresh({ accessToken: 'a', tokenType: 'Bearer', expiresAt: null, obtainedAt: 0 })).toBe(true);
  });
  it('keys tokens by resolved settings and reports what is missing', () => {
    expect(oauthKey(auth, scope)).not.toBe(oauthKey({ ...auth, scope: 'read' }, scope));
    expect(oauthProblem({ type: 'oauth2' }, scope)).toBe('Add a token URL');
    expect(oauthProblem({ ...auth, tokenUrl: 'auth.test' }, scope)).toContain('http');
    expect(oauthProblem(auth, scope)).toBeNull();
  });
  it('sends the token as Authorization', () => {
    const draft = { ...newDraft(), url: 'https://api.test/me', auth };
    expect(buildRequest(draft, undefined, scope, { accessToken: 'T', tokenType: 'Bearer' }).headers).toContainEqual({ key: 'Authorization', value: 'Bearer T' });
    expect(buildRequest(draft, undefined, scope).headers.some((h) => h.key === 'Authorization')).toBe(false);
  });
});
