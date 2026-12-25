import { describe, expect, it } from 'vitest';
import type { ExecuteResponse } from '../types';
import {
  evaluateAssertion,
  extractCapture,
  getAt,
  looseEquals,
  newAssertion,
  newCapture,
  normalizeTests,
  parsePath,
  runAssertions,
  upsertVariable,
} from './tests';
import { buildScope } from './variables';

const res = (body: unknown, patch: Partial<ExecuteResponse> = {}): ExecuteResponse => ({
  status: 200,
  statusText: 'OK',
  headers: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }, { key: 'X-Request-Id', value: 'abc-123' }],
  body: typeof body === 'string' ? body : JSON.stringify(body),
  bodyEncoding: 'text',
  contentType: 'application/json',
  durationMs: 120,
  size: 512,
  truncated: false,
  error: null,
  ...patch,
});

const LOGIN = {
  token: 'eyJhbGciOi.payload.sig',
  user: { id: 42, name: 'Ada', active: true, roles: ['admin', 'dev'], manager: null },
  items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  'odd.key': 'x',
};

describe('parsePath', () => {
  it('reads dots, indexes, quotes and a leading $', () => {
    expect(parsePath('user.id')).toEqual(['user', 'id']);
    expect(parsePath('$.items[0].id')).toEqual(['items', 0, 'id']);
    expect(parsePath('$items[-1]')).toEqual(['items', -1]);
    expect(parsePath('items.2')).toEqual(['items', 2]);
    expect(parsePath('["odd.key"]')).toEqual(['odd.key']);
    expect(parsePath('')).toEqual([]);
    expect(parsePath('$')).toEqual([]);
  });

  it('rejects broken paths', () => {
    expect(parsePath('user.')).toBeNull();
    expect(parsePath('a..b')).toBeNull();
    expect(parsePath('items[0')).toBeNull();
    expect(parsePath('items[x]')).toBeNull();
  });

  it('walks objects and arrays, including length and negative indexes', () => {
    expect(getAt(LOGIN, parsePath('items[-1].id')!)).toEqual({ found: true, value: 'c' });
    expect(getAt(LOGIN, parsePath('items.length')!)).toEqual({ found: true, value: 3 });
    expect(getAt(LOGIN, parsePath('user.manager')!)).toEqual({ found: true, value: null });
    expect(getAt(LOGIN, parsePath('user.missing')!).found).toBe(false);
    expect(getAt(LOGIN, parsePath('items[9]')!).found).toBe(false);
    expect(getAt(LOGIN, parsePath('token.x')!).found).toBe(false);
  });
});

describe('looseEquals', () => {
  it('compares typed values with what the user typed', () => {
    expect(looseEquals(200, '200')).toBe(true);
    expect(looseEquals(200, ' 200 ')).toBe(true);
    expect(looseEquals(200, '')).toBe(false);
    expect(looseEquals(true, 'TRUE')).toBe(true);
    expect(looseEquals(null, 'null')).toBe(true);
    expect(looseEquals('Ada', 'Ada')).toBe(true);
    expect(looseEquals('Ada', '"Ada"')).toBe(true);
    expect(looseEquals('200', '200')).toBe(true);
    expect(looseEquals({ b: 2, a: 1 }, '{"a":1,"b":2}')).toBe(true);
    expect(looseEquals(['x'], '["x"]')).toBe(true);
    expect(looseEquals({ a: 1 }, 'not json')).toBe(false);
  });
});

describe('evaluateAssertion', () => {
  const r = res(LOGIN);
  const check = (patch: Parameters<typeof newAssertion>[0]) => evaluateAssertion(newAssertion(patch), r);

  it('checks status, time and size', () => {
    expect(check({ source: 'status', op: 'eq', value: '200' }).pass).toBe(true);
    expect(check({ source: 'status', op: 'eq', value: '201' })).toMatchObject({ pass: false, message: 'Got 200' });
    expect(check({ source: 'time', op: 'lt', value: '500' }).pass).toBe(true);
    expect(check({ source: 'size', op: 'gte', value: '513' }).pass).toBe(false);
  });

  it('checks JSON body paths with every operator', () => {
    expect(check({ source: 'body', path: 'user.id', op: 'eq', value: '42' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user.name', op: 'neq', value: 'Bob' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user.roles', op: 'contains', value: 'admin' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user.roles', op: 'notContains', value: 'guest' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user', op: 'contains', value: 'active' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'token', op: 'exists' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'error', op: 'notExists' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'token', op: 'matches', value: '^eyJ' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'token', op: 'matches', value: '/^EYJ/i' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'items', op: 'type', value: 'array' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user.manager', op: 'type', value: 'null' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'items.length', op: 'gt', value: '2' }).pass).toBe(true);
    expect(check({ source: 'body', path: 'user.active', op: 'eq', value: 'true' }).pass).toBe(true);
  });

  it('explains failures instead of throwing', () => {
    expect(check({ source: 'body', path: 'user.email', op: 'eq', value: 'x' })).toMatchObject({ pass: false, message: 'Not found: no "email"' });
    expect(check({ source: 'body', path: 'user.', op: 'exists' })).toMatchObject({ pass: false, message: 'Not found: "user." is not a valid path' });
    expect(check({ source: 'body', path: 'user.name', op: 'gt', value: '1' }).message).toContain('not a number');
    expect(check({ source: 'body', path: 'token', op: 'matches', value: '(' }).message).toContain('not a valid pattern');
    expect(evaluateAssertion(newAssertion({ source: 'body', path: 'a', op: 'exists' }), res('<html>')).message).toContain('not JSON');
    expect(evaluateAssertion(newAssertion(), res('', { status: 0, error: 'Connection refused' })).pass).toBe(false);
  });

  it('reads headers case-insensitively and body text', () => {
    expect(check({ source: 'header', path: 'content-type', op: 'contains', value: 'json' }).pass).toBe(true);
    expect(check({ source: 'header', path: 'X-Missing', op: 'exists' }).pass).toBe(false);
    expect(check({ source: 'text', op: 'contains', value: '"Ada"' }).pass).toBe(true);
  });

  it('fills {{variables}} in the expected value', () => {
    const scope = buildScope([{ source: 'Env', vars: [{ id: '1', key: 'userId', value: '42', enabled: true }] }]);
    expect(evaluateAssertion(newAssertion({ source: 'body', path: 'user.id', op: 'eq', value: '{{userId}}' }), r, scope).pass).toBe(true);
  });

  it('skips disabled checks', () => {
    const results = runAssertions({ assertions: [newAssertion(), newAssertion({ enabled: false })], captures: [] }, r);
    expect(results).toHaveLength(1);
  });
});

describe('extractCapture', () => {
  const r = res(LOGIN);
  it('saves strings as-is and other values as JSON', () => {
    expect(extractCapture(newCapture({ path: 'token', variable: 'token' }), r)).toMatchObject({ ok: true, value: LOGIN.token });
    expect(extractCapture(newCapture({ path: 'user.id', variable: 'userId' }), r)).toMatchObject({ ok: true, value: '42' });
    expect(extractCapture(newCapture({ path: 'user.roles', variable: 'roles' }), r)).toMatchObject({ ok: true, value: '["admin","dev"]' });
    expect(extractCapture(newCapture({ source: 'header', path: 'x-request-id', variable: 'rid' }), r)).toMatchObject({ ok: true, value: 'abc-123' });
    expect(extractCapture(newCapture({ source: 'status', variable: 'lastStatus' }), r)).toMatchObject({ ok: true, value: '200' });
  });

  it('refuses missing values, nulls, bad names and failed requests', () => {
    expect(extractCapture(newCapture({ path: 'nope', variable: 't' }), r).ok).toBe(false);
    expect(extractCapture(newCapture({ path: 'user.manager', variable: 't' }), r).message).toContain('null');
    expect(extractCapture(newCapture({ path: 'token', variable: '' }), r).message).toBe('No variable name');
    expect(extractCapture(newCapture({ path: 'token', variable: 'my token' }), r).ok).toBe(false);
    expect(extractCapture(newCapture({ path: 'token', variable: 't' }), res('', { status: 0, error: 'x' })).ok).toBe(false);
  });
});

describe('normalizeTests', () => {
  it('cleans unknown input and fills defaults', () => {
    expect(normalizeTests(null)).toEqual({ assertions: [], captures: [] });
    const t = normalizeTests({ assertions: [{ source: 'bogus', op: 'eq', value: 200 }, 'junk'], captures: [{ variable: 'x', scope: 'nowhere' }] });
    expect(t.assertions).toHaveLength(1);
    expect(t.assertions[0]).toMatchObject({ source: 'status', op: 'eq', value: '200', enabled: true });
    expect(t.assertions[0].id).toBeTruthy();
    expect(t.captures[0]).toMatchObject({ source: 'body', scope: 'environment', variable: 'x' });
  });
});

describe('upsertVariable', () => {
  const make = () => ({ id: 'new', key: '', value: '', enabled: true });
  it('updates in place, appends new keys and reports no-op writes', () => {
    const rows = [{ id: '1', key: 'token', value: 'old', enabled: false, secret: true }];
    const up = upsertVariable(rows, 'token', 'new', make);
    expect(up.changed).toBe(true);
    expect(up.rows[0]).toEqual({ id: '1', key: 'token', value: 'new', enabled: true, secret: true });
    expect(upsertVariable(up.rows, 'token', 'new', make).changed).toBe(false);
    const added = upsertVariable(rows, 'userId', '42', make);
    expect(added.rows).toHaveLength(2);
    expect(added.rows[1]).toMatchObject({ key: 'userId', value: '42', enabled: true });
  });
});
