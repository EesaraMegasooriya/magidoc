/* Hoppscotch collection export → MagiDoc collection. */
import type { AuthConfig, BodyMode, ExportCollection, ExportItem, HttpMethod, KeyValue, ResponseExample, Variable } from '../types';
import { HTTP_METHODS } from '../types';
import { paramsFromUrl, urlFromParams } from './request';
import { uid } from './utils';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A single Hoppscotch collection: `{ v, name, folders: [], requests: [] }`. */
export function isHoppscotchCollection(doc: unknown): doc is Json {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;
  const d = doc as Json;
  return typeof d.name === 'string' && Array.isArray(d.folders) && Array.isArray(d.requests) && !('magidoc' in d);
}

/** "Export all" gives an array of collections. */
export function isHoppscotchExport(doc: unknown): boolean {
  return isHoppscotchCollection(doc) || (Array.isArray(doc) && doc.length > 0 && doc.every(isHoppscotchCollection));
}

/** Hoppscotch writes variables as <<name>>; MagiDoc uses {{name}}. */
export const convertVars = (s: string): string => s.replace(/<<\s*([A-Za-z0-9_.-]+)\s*>>/g, '{{$1}}');
const str = (v: unknown): string => (v === null || v === undefined ? '' : convertVars(String(v)));

const SECRET_KEY = /token|secret|password|passwd|api[-_]?key|jwt|bearer/i;

interface Ctx {
  /** Collection-level variables collected so far (first value wins). */
  vars: Map<string, Variable>;
}

export function fromHoppscotch(doc: unknown): ExportCollection {
  const collections: Json[] = Array.isArray(doc) ? doc : [doc as Json];
  const ctx: Ctx = { vars: new Map() };
  const root = collections[0];

  for (const c of collections) {
    for (const v of Array.isArray(c.variables) ? c.variables : []) addVar(ctx, v?.key, v?.currentValue || v?.initialValue || v?.value, !!v?.secret);
  }

  // Several collections in one export → one MagiDoc collection with a folder per Hoppscotch collection.
  const items: ExportItem[] =
    collections.length === 1
      ? children(root, ctx, undefined, [])
      : collections.map((c) => folder(c, ctx, undefined, []));

  const auth = mapAuth(root.auth);
  return {
    magidoc: '1.0',
    name: collections.length === 1 ? String(root.name || 'Hoppscotch collection') : 'Hoppscotch collections',
    description: collections.length === 1 ? str(root.description) : '',
    variables: [...ctx.vars.values()],
    auth: auth.type === 'inherit' ? { type: 'none' } : auth,
    items,
  };
}

function addVar(ctx: Ctx, key: unknown, value: unknown, secret: boolean): 'added' | 'same' | 'conflict' {
  const k = typeof key === 'string' ? key.trim() : '';
  if (!k) return 'same';
  const v = str(value);
  const existing = ctx.vars.get(k);
  if (!existing) {
    ctx.vars.set(k, { id: uid(), key: k, value: v, enabled: true, secret: secret || SECRET_KEY.test(k) });
    return 'added';
  }
  return existing.value === v ? 'same' : 'conflict';
}

/** Folders first, then requests, like Hoppscotch shows them. Auth and headers set on folders flow down. */
function children(node: Json, ctx: Ctx, inheritedAuth: AuthConfig | undefined, inheritedHeaders: KeyValue[]): ExportItem[] {
  return [
    ...(Array.isArray(node.folders) ? node.folders : []).map((f: Json) => folder(f, ctx, inheritedAuth, inheritedHeaders)),
    ...(Array.isArray(node.requests) ? node.requests : []).map((r: Json) => request(r, ctx, inheritedAuth, inheritedHeaders)),
  ];
}

function folder(f: Json, ctx: Ctx, inheritedAuth: AuthConfig | undefined, inheritedHeaders: KeyValue[]): ExportItem {
  const own = mapAuth(f.auth);
  const auth = own.type === 'inherit' ? inheritedAuth : own;
  const headers = mergeHeaders(inheritedHeaders, kv(f.headers));
  return {
    type: 'folder',
    name: String(f.name || 'Folder'),
    description: str(f.description),
    items: children(f, ctx, auth, headers),
  };
}

function request(r: Json, ctx: Ctx, inheritedAuth: AuthConfig | undefined, inheritedHeaders: KeyValue[]): ExportItem {
  const notes: string[] = [];
  let auth = mapAuth(r.auth, notes);
  if (auth.type === 'inherit' && inheritedAuth) auth = { ...inheritedAuth };

  const endpoint = str(r.endpoint ?? `${r.url ?? ''}${r.path ?? ''}`).trim();
  const params = kv(r.params);
  let url = endpoint;
  let queryParams: KeyValue[];
  if (params.some((p) => p.enabled) && !endpoint.includes('?')) {
    url = urlFromParams(endpoint, params);
    queryParams = params;
  } else {
    queryParams = paramsFromUrl(endpoint, params.filter((p) => !p.enabled));
  }

  // Request variables override collection ones in Hoppscotch. MagiDoc has no per-request variables, so new keys
  // become collection variables; a different value for an existing key is noted on the request instead.
  const differing: string[] = [];
  for (const v of Array.isArray(r.requestVariables) ? r.requestVariables : []) {
    if (v?.active === false) continue;
    if (addVar(ctx, v?.key, v?.value, false) === 'conflict' && !SECRET_KEY.test(String(v.key))) {
      differing.push(`- \`${String(v.key)}\` = \`${str(v.value)}\``);
    }
  }
  if (differing.length) {
    notes.push(`Hoppscotch request variables (set them in an environment to use these values):\n${differing.join('\n')}`);
  }

  const description = [str(r.description), ...notes.map((n) => `> ${n.replace(/\n/g, '\n> ')}`)].filter(Boolean).join('\n\n');
  return {
    type: 'request',
    name: String(r.name || endpoint || 'Request'),
    description,
    method: method(r.method),
    url,
    headers: mergeHeaders(inheritedHeaders, kv(r.headers)),
    queryParams,
    body: body(r.body),
    auth,
    examples: examples(r.responses),
  };
}

function method(m: unknown): HttpMethod {
  const up = String(m ?? 'GET').trim().toUpperCase();
  return (HTTP_METHODS as readonly string[]).includes(up) ? (up as HttpMethod) : 'GET';
}

function kv(rows: unknown): KeyValue[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && typeof r === 'object' && typeof r.key === 'string')
    .map((r) => ({
      id: uid(),
      key: str(r.key),
      value: typeof r.value === 'string' || typeof r.value === 'number' || typeof r.value === 'boolean' ? str(r.value) : '',
      enabled: r.active !== false,
      description: r.description ? String(r.description) : undefined,
    }));
}

/** Folder headers apply to every request inside; a request's own header with the same name wins. */
function mergeHeaders(inherited: KeyValue[], own: KeyValue[]): KeyValue[] {
  const ownKeys = new Set(own.map((h) => h.key.toLowerCase()));
  return [...inherited.filter((h) => !ownKeys.has(h.key.toLowerCase())).map((h) => ({ ...h, id: uid() })), ...own];
}

function mapAuth(a: unknown, notes?: string[]): AuthConfig {
  if (!a || typeof a !== 'object') return { type: 'inherit' };
  const auth = a as Json;
  if (auth.authActive === false) return { type: 'none' };
  switch (auth.authType) {
    case 'inherit':
      return { type: 'inherit' };
    case 'none':
      return { type: 'none' };
    case 'bearer':
      return { type: 'bearer', token: str(auth.token) };
    case 'basic':
      return { type: 'basic', username: str(auth.username), password: str(auth.password) };
    case 'api-key':
      return { type: 'apikey', key: str(auth.key), value: str(auth.value), in: auth.addTo === 'QUERY_PARAMS' ? 'query' : 'header' };
    default:
      notes?.push(`Hoppscotch auth type “${String(auth.authType)}” isn't supported by MagiDoc; set up the authorization manually.`);
      return { type: 'none' };
  }
}

const JSON_TYPES = /^application\/([\w.+-]+\+)?json$/i;

function body(b: unknown): { mode: BodyMode; raw: string; fields: KeyValue[] } {
  const none = { mode: 'none' as BodyMode, raw: '', fields: [] };
  if (!b || typeof b !== 'object') return none;
  const { contentType, body: content } = b as Json;
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (!type || content === null || content === undefined) return none;

  if (type === 'multipart/form-data' || type === 'application/x-www-form-urlencoded') {
    const fields = Array.isArray(content) ? formFields(content) : keyValueLines(String(content));
    return { mode: type === 'multipart/form-data' ? 'form-data' : 'urlencoded', raw: '', fields };
  }
  const raw = typeof content === 'string' ? convertVars(content) : JSON.stringify(content, null, 2);
  if (JSON_TYPES.test(type)) return { mode: 'json', raw, fields: [] };
  if (type === 'application/xml' || type === 'text/xml') return { mode: 'xml', raw, fields: [] };
  if (type === 'text/html') return { mode: 'html', raw, fields: [] };
  return { mode: 'text', raw, fields: [] };
}

function formFields(rows: Json[]): KeyValue[] {
  return rows
    .filter((r) => r && typeof r.key === 'string')
    .map((r) => ({
      id: uid(),
      key: str(r.key),
      value: r.isFile || typeof r.value !== 'string' ? '' : str(r.value),
      enabled: r.active !== false,
      description: r.isFile ? 'File field: attach the file when sending' : undefined,
    }));
}

/** Hoppscotch's bulk format: one "key: value" per line, "#" at the start disables the line. */
export function keyValueLines(text: string): KeyValue[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== '#')
    .map((line) => {
      const disabled = line.startsWith('#');
      const l = disabled ? line.slice(1).trim() : line;
      const i = l.indexOf(':');
      const key = (i >= 0 ? l.slice(0, i) : l).trim();
      const value = i >= 0 ? l.slice(i + 1).trim() : '';
      return { id: uid(), key: convertVars(key), value: convertVars(value), enabled: !disabled };
    })
    .filter((f) => f.key);
}

function examples(responses: unknown): ResponseExample[] {
  const list: [string, Json][] = Array.isArray(responses)
    ? responses.map((r: Json, i) => [String(r?.name ?? `Example ${i + 1}`), r])
    : responses && typeof responses === 'object'
      ? Object.entries(responses as Json)
      : [];
  return list
    .filter(([, r]) => r && typeof r === 'object')
    .map(([key, r]) => ({
      id: uid(),
      name: String(r.name || key),
      status: Number.isInteger(Number(r.code)) ? Number(r.code) : 0, // 0 = not recorded in the export
      body: typeof r.body === 'string' ? r.body : r.body === undefined || r.body === null ? '' : JSON.stringify(r.body, null, 2),
      contentType:
        kv(r.headers).find((h) => h.key.toLowerCase() === 'content-type')?.value ?? null,
      createdAt: new Date().toISOString(),
    }));
}
