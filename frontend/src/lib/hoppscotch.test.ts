import { describe, expect, it } from 'vitest';
import { convertVars, fromHoppscotch, isHoppscotchExport, keyValueLines } from './hoppscotch';
import { parseImport } from './interchange';
import type { ExportItem } from '../types';

const auth = (authType: string, extra: Record<string, unknown> = {}) => ({ authType, authActive: true, ...extra });
const req = (name: string, extra: Record<string, unknown> = {}) => ({
  v: '17',
  name,
  method: 'GET',
  endpoint: '<<baseUrl>>/x',
  params: [],
  headers: [],
  body: { body: null, contentType: null },
  auth: auth('inherit'),
  responses: {},
  requestVariables: [],
  ...extra,
});
const folder = (name: string, extra: Record<string, unknown> = {}) => ({ v: 12, name, folders: [], requests: [], auth: auth('inherit'), headers: [], ...extra });

const sample = {
  v: 12,
  id: 'c1',
  name: 'CMS',
  description: 'Docs',
  auth: auth('api-key', { key: 'x-api-key', value: '<<apiKey>>', addTo: 'HEADERS' }),
  variables: [
    { key: 'baseUrl', initialValue: 'https://api.test', currentValue: '', secret: false },
    { key: 'apiKey', initialValue: 'k', currentValue: 'k2', secret: true },
  ],
  headers: [],
  requests: [],
  folders: [
    folder('External User', {
      folders: [
        folder('Auth', {
          auth: auth('none'),
          headers: [{ key: 'X-Client', value: 'web', active: true }],
          requests: [
            req('Login', {
              method: 'post',
              body: { contentType: 'multipart/form-data', body: [{ key: 'username', value: 'demo', active: true, isFile: false }, { key: 'photo', value: [{}], active: true, isFile: true }] },
              requestVariables: [{ key: 'baseUrl', value: 'http://localhost:8081', active: true }, { key: 'confId', value: 'conf-1', active: true }],
              responses: {
                OK: { name: 'OK', code: 200, status: 'OK', body: '{"ok":true}', headers: [{ key: 'Content-Type', value: 'application/json' }] },
                'No code': { name: 'No code', body: '' },
              },
            }),
            req('OTP', { body: { contentType: 'application/x-www-form-urlencoded', body: 'email: <<email>>\n#debug: 1\n\n' } }),
            req('Me', { auth: auth('bearer', { token: '<<jwt>>' }), headers: [{ key: 'X-Client', value: 'mobile', active: true }] }),
          ],
        }),
      ],
      requests: [
        req('Search', { endpoint: '<<baseUrl>>/search', params: [{ key: 'q', value: '<<term>>', active: true }, { key: 'debug', value: '1', active: false }] }),
        req('Fee', { endpoint: '<<baseUrl>>/fee?category=attendee' }),
        req('Raw', { method: 'DELETE', body: { contentType: 'text/plain', body: '{ "id": "<<id>>" }' } }),
        req('Json', { method: 'PATCH', body: { contentType: 'application/json', body: '{"a":1}' } }),
        req('Digest', { auth: auth('digest') }),
        req('Draft', { requestVariables: [{ key: 'token', value: 'secret-jwt', active: true }] }),
      ],
    }),
  ],
};

const find = (items: ExportItem[] | undefined, path: string[]): ExportItem => {
  let list = items ?? [];
  let found: ExportItem | undefined;
  for (const name of path) {
    found = list.find((i) => i.name === name);
    if (!found) throw new Error(`missing ${path.join('/')}`);
    list = found.items ?? [];
  }
  return found!;
};

describe('Hoppscotch import', () => {
  const col = fromHoppscotch(sample);

  it('is detected by parseImport, also as an "export all" array', () => {
    expect(parseImport(JSON.stringify(sample)).format).toBe('hoppscotch');
    expect(isHoppscotchExport([sample, { ...sample, name: 'Other' }])).toBe(true);
    expect(isHoppscotchExport({ magidoc: '1.0', name: 'x', folders: [], requests: [] })).toBe(false);
    const both = fromHoppscotch([sample, { ...sample, name: 'Other' }]);
    expect(both.items?.map((i) => i.name)).toEqual(['CMS', 'Other']);
  });

  it('keeps the folder tree and converts <<variables>> to {{variables}}', () => {
    expect(col.name).toBe('CMS');
    expect(col.description).toBe('Docs');
    expect(col.items?.map((i) => i.name)).toEqual(['External User']);
    expect(find(col.items, ['External User']).items?.map((i) => i.name)).toEqual(['Auth', 'Search', 'Fee', 'Raw', 'Json', 'Digest', 'Draft']);
    expect(find(col.items, ['External User', 'Auth', 'Login']).url).toBe('{{baseUrl}}/x');
    expect(convertVars('<<a>>/<< b.c >>/<<not var>>')).toBe('{{a}}/{{b.c}}/<<not var>>');
  });

  it('maps collection auth and variables (current value wins, secrets stay secret)', () => {
    expect(col.auth).toEqual({ type: 'apikey', key: 'x-api-key', value: '{{apiKey}}', in: 'header' });
    const vars = col.variables as { key: string; value: string; secret?: boolean }[];
    expect(vars.find((v) => v.key === 'baseUrl')).toMatchObject({ value: 'https://api.test', secret: false });
    expect(vars.find((v) => v.key === 'apiKey')).toMatchObject({ value: 'k2', secret: true });
  });

  it('resolves "inherit" through folder auth and passes folder headers down', () => {
    const login = find(col.items, ['External User', 'Auth', 'Login']);
    expect(login.method).toBe('POST');
    expect(login.auth).toEqual({ type: 'none' }); // folder "Auth" has auth none
    expect(login.headers).toMatchObject([{ key: 'X-Client', value: 'web', enabled: true }]);
    const me = find(col.items, ['External User', 'Auth', 'Me']);
    expect(me.auth).toEqual({ type: 'bearer', token: '{{jwt}}' });
    expect(me.headers).toMatchObject([{ key: 'X-Client', value: 'mobile' }]); // own header wins
    expect(find(col.items, ['External User', 'Search']).auth).toEqual({ type: 'inherit' }); // → collection auth
  });

  it('converts every body type', () => {
    expect(find(col.items, ['External User', 'Auth', 'Login']).body).toMatchObject({
      mode: 'form-data',
      fields: [
        { key: 'username', value: 'demo', enabled: true },
        { key: 'photo', value: '', enabled: true, description: 'File field: attach the file when sending' },
      ],
    });
    expect(find(col.items, ['External User', 'Auth', 'OTP']).body).toMatchObject({
      mode: 'urlencoded',
      fields: [{ key: 'email', value: '{{email}}', enabled: true }, { key: 'debug', value: '1', enabled: false }],
    });
    expect(find(col.items, ['External User', 'Raw']).body).toEqual({ mode: 'text', raw: '{ "id": "{{id}}" }', fields: [] });
    expect(find(col.items, ['External User', 'Json']).body).toEqual({ mode: 'json', raw: '{"a":1}', fields: [] });
    expect(find(col.items, ['External User', 'Search']).body).toEqual({ mode: 'none', raw: '', fields: [] });
  });

  it('puts enabled params into the URL and keeps an existing query string', () => {
    const search = find(col.items, ['External User', 'Search']);
    expect(search.url).toBe('{{baseUrl}}/search?q={{term}}');
    expect((search.queryParams as { key: string; enabled: boolean }[]).map((p) => [p.key, p.enabled])).toEqual([['q', true], ['debug', false]]);
    const fee = find(col.items, ['External User', 'Fee']);
    expect(fee.url).toBe('{{baseUrl}}/fee?category=attendee');
    expect(fee.queryParams).toMatchObject([{ key: 'category', value: 'attendee', enabled: true }]);
  });

  it('turns responses into examples without inventing status codes', () => {
    expect(find(col.items, ['External User', 'Auth', 'Login']).examples).toMatchObject([
      { name: 'OK', status: 200, body: '{"ok":true}', contentType: 'application/json' },
      { name: 'No code', status: 0, body: '', contentType: null },
    ]);
  });

  it('handles request variables: new keys become collection variables, differing values are noted', () => {
    const vars = col.variables as { key: string; value: string; secret?: boolean }[];
    expect(vars.find((v) => v.key === 'confId')).toMatchObject({ value: 'conf-1' });
    expect(vars.find((v) => v.key === 'token')).toMatchObject({ value: 'secret-jwt', secret: true });
    expect(find(col.items, ['External User', 'Auth', 'Login']).description).toContain('`baseUrl` = `http://localhost:8081`');
    expect(find(col.items, ['External User', 'Draft']).description).toBe(''); // a secret never goes into docs
  });

  it('flags auth types MagiDoc cannot send', () => {
    const digest = find(col.items, ['External User', 'Digest']);
    expect(digest.auth).toEqual({ type: 'none' });
    expect(digest.description).toContain('auth type “digest”');
  });

  it('parses the "key: value" bulk format', () => {
    expect(keyValueLines('a: 1\n#b: two: parts\nc')).toMatchObject([
      { key: 'a', value: '1', enabled: true },
      { key: 'b', value: 'two: parts', enabled: false },
      { key: 'c', value: '', enabled: true },
    ]);
  });
});
