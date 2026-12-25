/**
 * Response tests ("checks") and values saved from responses ("captures").
 * Pure functions only: running them never sends anything or changes variables.
 */
import type { Assertion, Capture, CaptureScope, ExecuteResponse, RequestTests, TestOp, TestSource } from '../types';
import { uid } from './utils';
import { resolve, VALID_VAR_NAME, type VarMap } from './variables';

export const EMPTY_TESTS: RequestTests = { assertions: [], captures: [] };

export const SOURCES: { value: TestSource; label: string }[] = [
  { value: 'status', label: 'Status code' },
  { value: 'body', label: 'JSON body' },
  { value: 'header', label: 'Header' },
  { value: 'time', label: 'Response time (ms)' },
  { value: 'size', label: 'Size (bytes)' },
  { value: 'text', label: 'Body text' },
];

export const CAPTURE_SOURCES: { value: Capture['source']; label: string }[] = [
  { value: 'body', label: 'JSON body' },
  { value: 'header', label: 'Header' },
  { value: 'status', label: 'Status code' },
];

export const OPS: { value: TestOp; label: string; noValue?: boolean }[] = [
  { value: 'eq', label: 'equals' },
  { value: 'neq', label: 'does not equal' },
  { value: 'gt', label: 'is greater than' },
  { value: 'gte', label: 'is at least' },
  { value: 'lt', label: 'is less than' },
  { value: 'lte', label: 'is at most' },
  { value: 'contains', label: 'contains' },
  { value: 'notContains', label: 'does not contain' },
  { value: 'exists', label: 'exists', noValue: true },
  { value: 'notExists', label: 'does not exist', noValue: true },
  { value: 'matches', label: 'matches pattern' },
  { value: 'type', label: 'is of type' },
];

export const SCOPES: { value: CaptureScope; label: string }[] = [
  { value: 'environment', label: 'Environment' },
  { value: 'collection', label: 'Collection' },
  { value: 'global', label: 'Globals' },
];

export const VALUE_TYPES = ['string', 'number', 'boolean', 'object', 'array', 'null'] as const;

/** Sources that read a path (JSON path or header name). */
export const needsPath = (s: TestSource) => s === 'body' || s === 'header';
export const opNeedsValue = (op: TestOp) => !OPS.find((o) => o.value === op)?.noValue;

export const newAssertion = (patch: Partial<Assertion> = {}): Assertion => ({
  id: uid(),
  enabled: true,
  source: 'status',
  path: '',
  op: 'eq',
  value: '200',
  ...patch,
});

export const newCapture = (patch: Partial<Capture> = {}): Capture => ({
  id: uid(),
  enabled: true,
  source: 'body',
  path: '',
  variable: '',
  scope: 'environment',
  ...patch,
});

// ---------- Cleaning data from the server / older saved drafts ----------

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const TEST_SOURCES = SOURCES.map((s) => s.value);
const CAPTURE_SOURCE_VALUES = CAPTURE_SOURCES.map((s) => s.value);
const OP_VALUES = OPS.map((o) => o.value);
const SCOPE_VALUES = SCOPES.map((s) => s.value);

export function normalizeTests(input: unknown): RequestTests {
  const t = (input && typeof input === 'object' ? input : {}) as { assertions?: unknown; captures?: unknown };
  const rows = (v: unknown) => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : []);
  return {
    assertions: rows(t.assertions).map((r) => ({
      id: str(r.id) || uid(),
      enabled: r.enabled !== false,
      source: oneOf(r.source, TEST_SOURCES, 'status'),
      path: str(r.path),
      op: oneOf(r.op, OP_VALUES, 'eq'),
      value: typeof r.value === 'number' || typeof r.value === 'boolean' ? String(r.value) : str(r.value),
    })),
    captures: rows(t.captures).map((r) => ({
      id: str(r.id) || uid(),
      enabled: r.enabled !== false,
      source: oneOf(r.source, CAPTURE_SOURCE_VALUES, 'body'),
      path: str(r.path),
      variable: str(r.variable),
      scope: oneOf(r.scope, SCOPE_VALUES, 'environment'),
    })),
  };
}

// ---------- JSON paths: data.items[0].id, $.token, items[-1], items.length, ["odd.key"] ----------

export type PathSeg = string | number;

export function parsePath(input: string): PathSeg[] | null {
  let p = input.trim();
  if (p.startsWith('$')) p = p.slice(1);
  const segs: PathSeg[] = [];
  let i = 0;
  while (i < p.length) {
    const c = p[i];
    if (c === '.') {
      i++;
      if (i >= p.length || p[i] === '.' || p[i] === '[') return null; // "a." / "a..b" / "a.[0]"
      continue;
    }
    if (c === '[') {
      const end = p.indexOf(']', i);
      if (end === -1) return null;
      const inner = p.slice(i + 1, end).trim();
      if (/^-?\d+$/.test(inner)) segs.push(Number(inner));
      else if (/^(["']).*\1$/.test(inner) && inner.length >= 2) segs.push(inner.slice(1, -1));
      else return null;
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < p.length && p[j] !== '.' && p[j] !== '[') j++;
    const key = p.slice(i, j);
    segs.push(/^\d+$/.test(key) ? Number(key) : key);
    i = j;
  }
  return segs;
}

type Found = { found: true; value: unknown } | { found: false; reason: string };

export function getAt(root: unknown, segs: PathSeg[]): Found {
  let cur: unknown = root;
  for (const seg of segs) {
    if (Array.isArray(cur)) {
      if (seg === 'length') {
        cur = cur.length;
        continue;
      }
      const n = typeof seg === 'number' ? seg : Number.NaN;
      const idx = n < 0 ? cur.length + n : n;
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return { found: false, reason: `no item [${seg}]` };
      cur = cur[idx];
    } else if (cur && typeof cur === 'object') {
      const key = String(seg);
      if (!Object.prototype.hasOwnProperty.call(cur, key)) return { found: false, reason: `no "${key}"` };
      cur = (cur as Record<string, unknown>)[key];
    } else if (typeof cur === 'string' && seg === 'length') {
      cur = cur.length;
    } else {
      return { found: false, reason: `no "${seg}"` };
    }
  }
  return { found: true, value: cur };
}

// ---------- Reading from a response ----------

/** Parses the JSON body once per response. */
const jsonCache = new WeakMap<ExecuteResponse, { ok: true; value: unknown } | { ok: false }>();

function jsonBody(res: ExecuteResponse) {
  let hit = jsonCache.get(res);
  if (!hit) {
    try {
      hit = res.bodyEncoding === 'text' && res.body.trim() ? { ok: true, value: JSON.parse(res.body) } : { ok: false };
    } catch {
      hit = { ok: false };
    }
    jsonCache.set(res, hit);
  }
  return hit;
}

export function readSource(res: ExecuteResponse, source: TestSource, path: string): Found {
  switch (source) {
    case 'status':
      return { found: true, value: res.status };
    case 'time':
      return { found: true, value: res.durationMs };
    case 'size':
      return { found: true, value: res.size };
    case 'text':
      return res.bodyEncoding === 'text' ? { found: true, value: res.body } : { found: false, reason: 'the body is binary' };
    case 'header': {
      const name = path.trim().toLowerCase();
      if (!name) return { found: false, reason: 'no header name' };
      const h = res.headers.find((x) => x.key.toLowerCase() === name);
      return h ? { found: true, value: h.value } : { found: false, reason: `no "${path.trim()}" header` };
    }
    case 'body': {
      const body = jsonBody(res);
      if (!body.ok) return { found: false, reason: 'the body is not JSON' };
      const segs = parsePath(path);
      if (!segs) return { found: false, reason: `"${path}" is not a valid path` };
      return getAt(body.value, segs);
    }
  }
}

// ---------- Comparing ----------

const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Stable JSON (sorted keys) so {"a":1,"b":2} equals {"b":2,"a":1}. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}

export function display(v: unknown, max = 120): string {
  const s = typeof v === 'string' ? JSON.stringify(v) : v === undefined ? 'nothing' : canonical(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function parseJson(s: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

/** Compares a response value with what the user typed (always a string). */
export function looseEquals(actual: unknown, expected: string): boolean {
  const e = expected.trim();
  switch (typeOf(actual)) {
    case 'number':
      return e !== '' && Number(e) === actual;
    case 'boolean':
      return e.toLowerCase() === String(actual);
    case 'null':
      return e === 'null';
    case 'string': {
      if (actual === expected) return true;
      // "abc" typed with quotes
      if (/^".*"$/s.test(e)) {
        const p = parseJson(e);
        return p.ok && p.value === actual;
      }
      return false;
    }
    default: {
      const p = parseJson(e);
      return p.ok && canonical(p.value) === canonical(actual);
    }
  }
}

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return Number.NaN;
}

function toRegex(pattern: string): RegExp | null {
  try {
    const m = /^\/(.*)\/([dgimsuvy]*)$/s.exec(pattern.trim());
    return m ? new RegExp(m[1], m[2].replace('g', '')) : new RegExp(pattern);
  } catch {
    return null;
  }
}

function contains(actual: unknown, expected: string): boolean {
  if (typeof actual === 'string') return actual.includes(expected);
  if (Array.isArray(actual)) return actual.some((el) => looseEquals(el, expected));
  if (actual && typeof actual === 'object') return Object.prototype.hasOwnProperty.call(actual, expected.trim());
  if (typeof actual === 'number' || typeof actual === 'boolean') return String(actual).includes(expected.trim());
  return false;
}

// ---------- Running ----------

export interface AssertionResult {
  id: string;
  label: string;
  pass: boolean;
  /** What was found, or why it failed. */
  message: string;
}

const SOURCE_NAMES: Record<TestSource, string> = { status: 'Status', time: 'Time', size: 'Size', header: 'Header', body: 'Body', text: 'Body text' };

export function describeAssertion(a: Assertion): string {
  const subject = a.source === 'body' ? `Body ${a.path.trim() || '(whole)'}` : a.source === 'header' ? `Header ${a.path.trim()}` : SOURCE_NAMES[a.source];
  const op = OPS.find((o) => o.value === a.op)?.label ?? a.op;
  return opNeedsValue(a.op) ? `${subject} ${op} ${a.value}` : `${subject} ${op}`;
}

export function evaluateAssertion(a: Assertion, res: ExecuteResponse, scope: VarMap = {}): AssertionResult {
  const label = describeAssertion(a);
  const result = (pass: boolean, message: string): AssertionResult => ({ id: a.id, label, pass, message });
  if (res.error) return result(false, 'The request failed, so nothing to check');

  const got = readSource(res, a.source, a.path);
  if (a.op === 'exists') return got.found ? result(true, `Found ${display(got.value)}`) : result(false, `Not found: ${got.reason}`);
  if (a.op === 'notExists') return got.found ? result(false, `Found ${display(got.value)}`) : result(true, 'Not present');
  if (!got.found) return result(false, `Not found: ${got.reason}`);

  const actual = got.value;
  const expected = resolve(a.value, scope);
  const shown = `Got ${display(actual)}`;
  switch (a.op) {
    case 'eq':
      return result(looseEquals(actual, expected), shown);
    case 'neq':
      return result(!looseEquals(actual, expected), shown);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const x = toNumber(actual);
      const y = toNumber(expected);
      if (Number.isNaN(x)) return result(false, `${shown}, which is not a number`);
      if (Number.isNaN(y)) return result(false, `"${expected}" is not a number`);
      const pass = a.op === 'gt' ? x > y : a.op === 'gte' ? x >= y : a.op === 'lt' ? x < y : x <= y;
      return result(pass, shown);
    }
    case 'contains':
      return result(contains(actual, expected), shown);
    case 'notContains':
      return result(!contains(actual, expected), shown);
    case 'matches': {
      const re = toRegex(expected);
      if (!re) return result(false, `"${expected}" is not a valid pattern`);
      const text = typeof actual === 'string' ? actual : canonical(actual);
      return result(re.test(text), shown);
    }
    case 'type':
      return result(typeOf(actual) === expected.trim().toLowerCase(), `Got ${typeOf(actual)}`);
    default:
      return result(false, 'Unknown check');
  }
}

export interface ExtractedValue {
  capture: Capture;
  ok: boolean;
  value?: string;
  message: string;
}

/** Turns a found value into a variable value: strings as-is, everything else as JSON. */
export function asVariableValue(v: unknown): string {
  return typeof v === 'string' ? v : canonical(v);
}

export function extractCapture(c: Capture, res: ExecuteResponse): ExtractedValue {
  const variable = c.variable.trim();
  if (!variable) return { capture: c, ok: false, message: 'No variable name' };
  if (!VALID_VAR_NAME.test(variable)) return { capture: c, ok: false, message: `"${variable}" can't be used as a variable name` };
  if (res.error) return { capture: c, ok: false, message: 'The request failed, so nothing was saved' };
  const got = readSource(res, c.source, c.path);
  if (!got.found) return { capture: c, ok: false, message: `Not saved: ${got.reason}` };
  if (got.value === null || got.value === undefined) return { capture: c, ok: false, message: 'Not saved: the value is null' };
  return { capture: c, ok: true, value: asVariableValue(got.value), message: '' };
}

export interface TestRun {
  assertions: AssertionResult[];
  captures: CaptureResult[];
}

export interface CaptureResult {
  id: string;
  variable: string;
  ok: boolean;
  /** The value saved (or found). */
  value?: string;
  /** Where it went, or why not. */
  message: string;
  pending?: boolean;
}

export const hasTests = (t: RequestTests | undefined) => !!t && (t.assertions.some((a) => a.enabled) || t.captures.some((c) => c.enabled));

export function runAssertions(tests: RequestTests, res: ExecuteResponse, scope: VarMap = {}): AssertionResult[] {
  return tests.assertions.filter((a) => a.enabled).map((a) => evaluateAssertion(a, res, scope));
}

export function extractCaptures(tests: RequestTests, res: ExecuteResponse): ExtractedValue[] {
  return tests.captures.filter((c) => c.enabled).map((c) => extractCapture(c, res));
}

/** Sets key=value in a variable list: updates the first row with that key (and enables it) or appends one. */
export function upsertVariable<T extends { id: string; key: string; value: string; enabled: boolean }>(
  rows: T[],
  key: string,
  value: string,
  make: () => T,
): { rows: T[]; changed: boolean } {
  const i = rows.findIndex((r) => r.key === key);
  if (i === -1) return { rows: [...rows, { ...make(), key, value, enabled: true }], changed: true };
  if (rows[i].value === value && rows[i].enabled) return { rows, changed: false };
  const next = rows.slice();
  next[i] = { ...rows[i], value, enabled: true };
  return { rows: next, changed: true };
}
