import { describe, expect, it } from 'vitest';
import type { ApiRequest, CollectionDetail, ExecuteResponse, Folder } from '../../types';
import { buildReport, requestsInScope, stepOutcome, summarize, type CollectionRun, type RunStep } from './collectionRun';

const folder = (id: string, name: string, parentId: string | null, sortOrder = 0): Folder => ({ id, collectionId: 'c', parentId, name, description: '', sortOrder, updatedAt: '' });
const req = (id: string, folderId: string | null, sortOrder: number): ApiRequest => ({
  id, collectionId: 'c', folderId, name: id, method: 'GET', url: `/${id}`, description: '', headers: [], queryParams: [],
  body: { mode: 'none', raw: '', fields: [] }, auth: { type: 'inherit' }, examples: [], tests: { assertions: [], captures: [] }, sortOrder, updatedAt: '',
});
const detail = {
  collection: { id: 'c', name: 'API' },
  folders: [folder('auth', 'Auth', null, 0), folder('deep', 'Deep', 'auth', 0), folder('other', 'Other', null, 1)],
  requests: [req('ping', null, 0), req('login', 'auth', 0), req('logout', 'auth', 1), req('nested', 'deep', 0), req('x', 'other', 0)],
  pages: [],
} as unknown as CollectionDetail;

const res = (patch: Partial<ExecuteResponse> = {}): ExecuteResponse => ({ status: 200, statusText: 'OK', headers: [], body: '{}', bodyEncoding: 'text', contentType: null, durationMs: 10, size: 2, truncated: false, error: null, ...patch });

describe('requestsInScope', () => {
  it('lists requests in sidebar order: folders first (depth-first), then loose requests', () => {
    expect(requestsInScope(detail, null).map((r) => r.id)).toEqual(['nested', 'login', 'logout', 'x', 'ping']);
  });
  it('limits a folder run to that folder and its sub-folders', () => {
    expect(requestsInScope(detail, 'auth').map((r) => r.id)).toEqual(['nested', 'login', 'logout']);
    expect(requestsInScope(detail, 'other').map((r) => r.id)).toEqual(['x']);
  });
});

describe('stepOutcome', () => {
  const pass = { id: 'a', label: 'ok', pass: true, message: '' };
  const fail = { ...pass, pass: false };
  it('tells errors, failures, passes and plain sends apart', () => {
    expect(stepOutcome(res({ status: 0, error: 'refused' }), undefined)).toBe('error');
    expect(stepOutcome(res(), { assertions: [pass, fail], captures: [] })).toBe('failed');
    expect(stepOutcome(res(), { assertions: [pass], captures: [] })).toBe('passed');
    expect(stepOutcome(res({ status: 500 }), undefined)).toBe('sent');
    expect(stepOutcome(res(), { assertions: [], captures: [] })).toBe('sent');
  });
});

describe('summary and report', () => {
  const steps: RunStep[] = [
    { requestId: '1', name: 'Login', method: 'POST', url: '{{base}}/login', folder: 'Auth', status: 'passed', response: res({ durationMs: 30 }),
      tests: { assertions: [{ id: 'a', label: 'Status equals 200', pass: true, message: 'Got 200' }], captures: [{ id: 'c', variable: 'token', ok: true, value: 'SECRET-TOKEN', message: 'Saved to Globals' }] } },
    { requestId: '2', name: 'Me', method: 'GET', url: '/me', folder: '', status: 'failed', response: res({ durationMs: 12 }),
      tests: { assertions: [{ id: 'b', label: 'Status equals 201', pass: false, message: 'Got 200' }], captures: [] } },
    { requestId: '3', name: 'Down', method: 'GET', url: '/down', folder: '', status: 'error', response: res({ status: 0, error: 'refused', durationMs: 0 }) },
    { requestId: '4', name: 'Later', method: 'GET', url: '/later', folder: '', status: 'skipped' },
  ];
  it('counts results, checks and time', () => {
    expect(summarize(steps)).toMatchObject({ total: 4, passed: 1, failed: 1, errors: 1, skipped: 1, done: 3, checks: 2, checksPassed: 1, timeMs: 42 });
  });
  it('builds a report that never contains saved values or resolved URLs', () => {
    const run: CollectionRun = { status: 'done', collectionName: 'API', folderName: null, envName: 'Dev', options: { delayMs: 0, stopOnFailure: false, requestIds: [] }, steps, startedAt: 0, finishedAt: 1000 };
    const report = buildReport(run);
    expect(report.requests[0]).toMatchObject({ name: 'Login', url: '{{base}}/login', result: 'passed', status: 200, savedValues: [{ variable: 'token', saved: true, detail: 'Saved to Globals' }] });
    expect(report.requests[2]).toMatchObject({ result: 'error', error: 'refused' });
    expect(JSON.stringify(report)).not.toContain('SECRET-TOKEN');
  });
  it('masks saved values that show up in check details', () => {
    const leaky: RunStep[] = [steps[0], { ...steps[1], tests: { assertions: [{ id: 'x', label: 'Body auth equals Bearer SECRET-TOKEN', pass: true, message: 'Got "Bearer SECRET-TOKEN"' }], captures: [] } }];
    const run: CollectionRun = { status: 'done', collectionName: 'API', folderName: null, envName: null, options: { delayMs: 0, stopOnFailure: false, requestIds: [] }, steps: leaky, startedAt: 0 };
    const text = JSON.stringify(buildReport(run));
    expect(text).not.toContain('SECRET-TOKEN');
    expect(text).toContain('Got \\"Bearer ••••\\"');
  });
});
