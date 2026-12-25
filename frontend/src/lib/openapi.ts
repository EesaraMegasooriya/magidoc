/**
 * Collection → OpenAPI 3.0 (JSON). Secrets never leave: auth becomes security schemes without credentials, and secret
 * variables are not used as server defaults.
 */
import type { AuthConfig, ExportCollection, ExportItem, KeyValue, RequestBody, ResponseExample, Variable } from '../types';

type Json = Record<string, unknown>;

export interface OpenApiResult {
  doc: Json;
  /** Requests left out because another request already uses the same method and path. */
  skipped: string[];
  operations: number;
}

const METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
const SKIP_HEADERS = new Set(['authorization', 'content-type', 'accept', 'cookie']);
const CONTENT_TYPES: Partial<Record<RequestBody['mode'], string>> = {
  json: 'application/json',
  graphql: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
  urlencoded: 'application/x-www-form-urlencoded',
  'form-data': 'multipart/form-data',
};

const rows = (v: unknown): KeyValue[] => (Array.isArray(v) ? (v as KeyValue[]).filter((r) => r && r.enabled !== false && typeof r.key === 'string' && r.key.trim()) : []);
const parseJson = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

/** "{{baseUrl}}/users/{{id}}/posts/:postId?x=1" → server "{baseUrl}", path "/users/{id}/posts/{postId}", path params. */
export function splitUrl(raw: string): { server: string | null; serverVar: string | null; path: string; pathParams: string[] } {
  let url = raw.trim().split('#')[0].split('?')[0];
  let server: string | null = null;
  let serverVar: string | null = null;
  const lead = /^\{\{\s*([\w.\-$]+)\s*\}\}/.exec(url);
  if (lead) {
    serverVar = lead[1];
    server = `{${lead[1]}}`;
    url = url.slice(lead[0].length);
  } else {
    const abs = /^(https?:\/\/[^/]+)/i.exec(url);
    if (abs) {
      server = abs[1];
      url = url.slice(abs[1].length);
    }
  }
  const pathParams: string[] = [];
  const segs = url
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      const v = /^\{\{\s*([\w.\-$]+)\s*\}\}$/.exec(seg) ?? /^:([\w\-]+)$/.exec(seg) ?? /^\{([\w\-]+)\}$/.exec(seg);
      if (v) {
        pathParams.push(v[1]);
        return `{${v[1]}}`;
      }
      return seg.replace(/\{\{\s*([\w.\-$]+)\s*\}\}/g, '{$1}');
    });
  return { server, serverVar, path: `/${segs.join('/')}`, pathParams };
}

/** A small JSON Schema for an example value. */
export function schemaOf(v: unknown): Json {
  if (v === null) return { nullable: true };
  if (Array.isArray(v)) return { type: 'array', items: v.length ? schemaOf(v[0]) : {} };
  if (typeof v === 'object') return { type: 'object', properties: Object.fromEntries(Object.entries(v as Json).map(([k, x]) => [k, schemaOf(x)])) };
  if (typeof v === 'number') return { type: Number.isInteger(v) ? 'integer' : 'number' };
  if (typeof v === 'boolean') return { type: 'boolean' };
  return { type: 'string' };
}

function securityScheme(a: AuthConfig): [string, Json] | null {
  switch (a.type) {
    case 'bearer':
      return ['bearerAuth', { type: 'http', scheme: 'bearer' }];
    case 'basic':
      return ['basicAuth', { type: 'http', scheme: 'basic' }];
    case 'apikey':
      return a.key ? [`apiKey_${a.key.replace(/[^\w]/g, '_')}`, { type: 'apiKey', in: a.in === 'query' ? 'query' : 'header', name: a.key }] : null;
    case 'oauth2': {
      const scopes = Object.fromEntries((a.scope ?? '').split(/\s+/).filter(Boolean).map((s) => [s, s]));
      const flow = { tokenUrl: a.tokenUrl || '/oauth/token', scopes };
      return ['oauth2', { type: 'oauth2', flows: a.grantType === 'password' ? { password: flow } : { clientCredentials: flow } }];
    }
    default:
      return null;
  }
}

export function toOpenApi(c: ExportCollection): OpenApiResult {
  const paths: Record<string, Json> = {};
  const servers = new Map<string, Json>();
  const schemes: Record<string, Json> = {};
  const tags = new Map<string, string>();
  const usedIds = new Set<string>();
  const skipped: string[] = [];
  let operations = 0;
  const vars = (Array.isArray(c.variables) ? c.variables : []) as Variable[];
  const varValue = (name: string) => {
    const v = vars.find((x) => x.key === name && x.enabled !== false);
    return v && !v.secret && v.value && !v.value.includes('{{') ? v.value : undefined;
  };

  const schemeFor = (a: AuthConfig | undefined): Json[] | undefined => {
    if (!a || a.type === 'inherit') return undefined;
    if (a.type === 'none') return [];
    const s = securityScheme(a);
    if (!s) return undefined;
    schemes[s[0]] = s[1];
    return [{ [s[0]]: a.type === 'oauth2' ? Object.keys(((s[1].flows as Json)[a.grantType === 'password' ? 'password' : 'clientCredentials'] as Json).scopes as Json) : [] }];
  };
  const globalSecurity = schemeFor(c.auth as AuthConfig | undefined);

  const opId = (name: string) => {
    const base = name.replace(/[^\w]+(.)?/g, (_, ch: string | undefined) => (ch ? ch.toUpperCase() : '')).replace(/^./, (x) => x.toLowerCase()) || 'operation';
    let id = base;
    for (let i = 2; usedIds.has(id); i++) id = `${base}${i}`;
    usedIds.add(id);
    return id;
  };

  const walk = (items: ExportItem[], folder: string | null) => {
    for (const it of items) {
      if (it.type === 'folder') {
        const tag = folder ?? it.name;
        if (!folder && it.description) tags.set(tag, it.description);
        else if (!tags.has(tag)) tags.set(tag, '');
        walk(it.items ?? [], tag);
        continue;
      }
      if (it.type !== 'request') continue;
      const method = (it.method ?? 'GET').toLowerCase();
      if (!METHODS.has(method)) {
        skipped.push(it.name);
        continue;
      }
      const { server, serverVar, path, pathParams } = splitUrl(it.url ?? '');
      if (server && !servers.has(server)) {
        servers.set(server, serverVar ? { url: server, variables: { [serverVar]: { default: varValue(serverVar) ?? 'https://api.example.com' } } } : { url: server });
      }
      const item = (paths[path] ??= {});
      if (item[method]) {
        skipped.push(it.name);
        continue;
      }

      const parameters: Json[] = [
        ...pathParams.map((p) => ({ name: p, in: 'path', required: true, schema: { type: 'string' } })),
        ...rows(it.queryParams).map((q) => ({ name: q.key, in: 'query', schema: { type: 'string' }, ...(q.description ? { description: q.description } : {}), ...(q.value && !q.value.includes('{{') ? { example: q.value } : {}) })),
        ...rows(it.headers)
          .filter((h) => !SKIP_HEADERS.has(h.key.toLowerCase()))
          .map((h) => ({ name: h.key, in: 'header', schema: { type: 'string' }, ...(h.description ? { description: h.description } : {}), ...(h.value && !h.value.includes('{{') ? { example: h.value } : {}) })),
      ];

      const op: Json = { operationId: opId(it.name), summary: it.name };
      if (it.description) op.description = it.description;
      if (folder) op.tags = [folder];
      if (parameters.length) op.parameters = parameters;

      const body = it.body as RequestBody | undefined;
      const ct = body ? CONTENT_TYPES[body.mode] : undefined;
      if (body && ct && method !== 'get' && method !== 'head') {
        let media: Json;
        if (body.mode === 'urlencoded' || body.mode === 'form-data') {
          media = { schema: { type: 'object', properties: Object.fromEntries(rows(body.fields).map((f) => [f.key, { type: 'string', ...(f.description ? { description: f.description } : {}) }])) } };
        } else if (body.mode === 'graphql') {
          const variables = body.variables?.trim() ? parseJson(body.variables) : undefined;
          media = { schema: { type: 'object', properties: { query: { type: 'string' }, variables: { type: 'object' } } }, example: variables === undefined ? { query: body.raw } : { query: body.raw, variables } };
        } else if (body.mode === 'json') {
          const parsed = parseJson(body.raw ?? '');
          media = parsed === undefined ? { schema: { type: 'object' }, example: body.raw } : { schema: schemaOf(parsed), example: parsed };
        } else {
          media = { schema: { type: 'string' }, ...(body.raw ? { example: body.raw } : {}) };
        }
        op.requestBody = { content: { [ct]: media } };
      }

      const examples = (Array.isArray(it.examples) ? it.examples : []) as ResponseExample[];
      const responses: Json = {};
      for (const ex of examples) {
        const code = ex.status ? String(ex.status) : 'default';
        if (responses[code]) continue;
        const parsed = parseJson(ex.body ?? '');
        const exCt = ex.contentType?.split(';')[0].trim() || (parsed !== undefined ? 'application/json' : 'text/plain');
        responses[code] = { description: ex.name || 'Response', ...(ex.body ? { content: { [exCt]: parsed !== undefined ? { schema: schemaOf(parsed), example: parsed } : { example: ex.body } } } : {}) };
      }
      op.responses = Object.keys(responses).length ? responses : { '200': { description: 'Successful response' } };

      const security = schemeFor(it.auth as AuthConfig | undefined);
      if (security) op.security = security;

      item[method] = op;
      operations++;
    }
  };
  walk(c.items ?? [], null);

  const doc: Json = {
    openapi: '3.0.3',
    info: { title: c.name, version: '1.0.0', ...(c.description ? { description: c.description } : {}) },
    ...(servers.size ? { servers: [...servers.values()] } : {}),
    ...(tags.size ? { tags: [...tags].map(([name, description]) => (description ? { name, description } : { name })) } : {}),
    paths,
    ...(Object.keys(schemes).length ? { components: { securitySchemes: schemes } } : {}),
    ...(globalSecurity?.length ? { security: globalSecurity } : {}),
  };
  return { doc, skipped, operations };
}
