/**
 * Collection runner: sends a collection's (or folder's) saved requests one after another, runs each request's
 * checks, and saves values from responses so later requests can use them (e.g. log in, then call with {{token}}).
 *
 * The run lives in this store, not in a component, so it keeps going while the user looks at other tabs.
 */
import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { keys, normalizeDetail } from '../../api/hooks';
import { api, errorMessage } from '../../lib/api';
import { buildRequest, effectiveAuth, toDraft } from '../../lib/request';
import { ensureToken } from '../../lib/oauth';
import { runRequest } from '../../lib/runner';
import { extractCaptures, hasTests, runAssertions, type TestRun } from '../../lib/tests';
import { buildTree, descendantFolderIds, flattenRequests, folderPath } from '../../lib/tree';
import { normalizeVars } from '../../lib/utils';
import { buildScope, type VarMap } from '../../lib/variables';
import type { ApiRequest, CollectionDetail, Environment, ExecuteResponse, HttpMethod } from '../../types';
import { applyCaptures, type CaptureContext } from './useApplyCaptures';

export type StepStatus = 'pending' | 'running' | 'passed' | 'failed' | 'error' | 'sent' | 'skipped';

export interface RunStep {
  requestId: string;
  name: string;
  method: HttpMethod;
  /** The URL as written in the request (with {{variables}}), so secrets never show up in results or reports. */
  url: string;
  folder: string;
  status: StepStatus;
  response?: Omit<ExecuteResponse, 'headers'> & { headers: ExecuteResponse['headers'] };
  tests?: TestRun;
}

export type RunStatus = 'running' | 'stopping' | 'done' | 'stopped' | 'failed';

export interface RunOptions {
  delayMs: number;
  stopOnFailure: boolean;
  /** Requests to include; others in the collection/folder are left out. */
  requestIds: string[];
}

export interface CollectionRun {
  status: RunStatus;
  collectionName: string;
  folderName: string | null;
  envName: string | null;
  options: RunOptions;
  steps: RunStep[];
  startedAt: number;
  finishedAt?: number;
  /** Set when the run couldn't start at all (e.g. the collection couldn't be loaded). */
  error?: string;
}

/** Requests of a collection (or of one folder and its sub-folders) in sidebar order. */
export function requestsInScope(detail: CollectionDetail, folderId: string | null): ApiRequest[] {
  const all = flattenRequests(buildTree(detail.folders, detail.requests));
  if (!folderId) return all;
  const inside = descendantFolderIds(detail.folders, folderId);
  return all.filter((r) => r.folderId && inside.has(r.folderId));
}

export const stepOutcome = (res: ExecuteResponse, tests: TestRun | undefined): StepStatus => {
  if (res.error) return 'error';
  if (tests?.assertions.some((a) => !a.pass)) return 'failed';
  return tests?.assertions.length ? 'passed' : 'sent';
};

export function summarize(steps: RunStep[]) {
  const count = (s: StepStatus) => steps.filter((x) => x.status === s).length;
  const checks = steps.flatMap((s) => s.tests?.assertions ?? []);
  return {
    total: steps.length,
    passed: count('passed'),
    failed: count('failed'),
    errors: count('error'),
    sent: count('sent'),
    skipped: count('skipped'),
    done: steps.filter((s) => !['pending', 'running', 'skipped'].includes(s.status)).length,
    checks: checks.length,
    checksPassed: checks.filter((a) => a.pass).length,
    timeMs: steps.reduce((t, s) => t + (s.response?.durationMs ?? 0), 0),
  };
}

/**
 * A shareable JSON report. Saved values are listed by name only (they are often tokens), and wherever one of them
 * shows up in a check's details it is masked.
 */
export function buildReport(run: CollectionRun) {
  const secrets = [...new Set(run.steps.flatMap((s) => s.tests?.captures ?? []).filter((c) => c.ok && c.value && c.value.length >= 4).map((c) => c.value!))].sort(
    (a, b) => b.length - a.length,
  );
  const mask = (text: string | null) => (text === null ? null : secrets.reduce((t, v) => t.split(v).join('••••'), text));
  return {
    magidocRun: '1.0',
    collection: run.collectionName,
    folder: run.folderName,
    environment: run.envName,
    startedAt: new Date(run.startedAt).toISOString(),
    finishedAt: run.finishedAt ? new Date(run.finishedAt).toISOString() : null,
    status: run.status,
    summary: summarize(run.steps),
    requests: run.steps.map((s) => ({
      name: s.name,
      folder: s.folder || null,
      method: s.method,
      url: s.url,
      result: s.status,
      status: s.response?.status ?? null,
      durationMs: s.response?.durationMs ?? null,
      error: mask(s.response?.error ?? null),
      checks: (s.tests?.assertions ?? []).map((a) => ({ check: mask(a.label), passed: a.pass, detail: mask(a.message) })),
      savedValues: (s.tests?.captures ?? []).map((c) => ({ variable: c.variable, saved: c.ok, detail: c.message })),
    })),
  };
}

const MAX_BODY = 50_000;
const trimResponse = (res: ExecuteResponse): RunStep['response'] =>
  res.body.length > MAX_BODY ? { ...res, body: res.body.slice(0, MAX_BODY), truncated: true } : res;

/** Current variables: globals < collection < environment, plus values kept for this run only. Always read fresh. */
async function loadScope(wsId: string, envId: string | null, collectionId: string, overlay: VarMap) {
  const [envs, detail] = await Promise.all([api.get<Environment[]>(`/workspaces/${wsId}/environments`).then((r) => r.data), loadDetail(collectionId)]);
  const globals = envs.find((e) => e.global);
  const active = envs.find((e) => e.id === envId && !e.global);
  const scope = buildScope([
    { source: 'Globals', vars: normalizeVars(globals?.variables) },
    { source: `Collection · ${detail.collection.name}`, vars: normalizeVars(detail.collection.variables) },
    { source: active ? `Environment · ${active.name}` : 'Environment', vars: normalizeVars(active?.variables) },
  ]);
  return { scope: { ...scope, ...overlay }, envName: active?.name ?? null };
}

async function loadDetail(collectionId: string) {
  return normalizeDetail((await api.get<CollectionDetail>(`/collections/${collectionId}`)).data);
}

interface RunnerStore {
  runs: Record<string, CollectionRun>;
  start: (runId: string, ctx: CaptureContext, args: { collectionId: string; folderId: string | null; options: RunOptions }) => Promise<void>;
  stop: (runId: string) => void;
  clear: (runId: string) => void;
}

export const useCollectionRuns = create<RunnerStore>()((set, get) => {
  const patch = (runId: string, fn: (r: CollectionRun) => Partial<CollectionRun>) =>
    set((s) => (s.runs[runId] ? { runs: { ...s.runs, [runId]: { ...s.runs[runId], ...fn(s.runs[runId]) } } } : s));
  const patchStep = (runId: string, i: number, step: Partial<RunStep>) =>
    patch(runId, (r) => ({ steps: r.steps.map((s, j) => (j === i ? { ...s, ...step } : s)) }));
  const stopping = (runId: string) => get().runs[runId]?.status === 'stopping';
  const sleep = async (runId: string, ms: number) => {
    const until = Date.now() + ms;
    while (Date.now() < until && !stopping(runId)) await new Promise((r) => setTimeout(r, Math.min(100, until - Date.now())));
  };

  return {
    runs: {},

    start: async (runId, ctx, { collectionId, folderId, options }) => {
      const cur = get().runs[runId];
      if (cur && (cur.status === 'running' || cur.status === 'stopping')) return;
      set((s) => ({
        runs: {
          ...s.runs,
          [runId]: { status: 'running', collectionName: '', folderName: null, envName: null, options, steps: [], startedAt: Date.now() },
        },
      }));

      // Always run what is saved on the server right now.
      let detail: CollectionDetail;
      let scope: VarMap;
      const overlay: VarMap = {}; // values a viewer captured: used for this run only
      try {
        detail = await loadDetail(collectionId);
        const loaded = await loadScope(ctx.wsId, ctx.envId, collectionId, overlay);
        scope = loaded.scope;
        const wanted = new Set(options.requestIds);
        const requests = requestsInScope(detail, folderId).filter((r) => wanted.has(r.id));
        patch(runId, () => ({
          collectionName: detail.collection.name,
          folderName: folderId ? (detail.folders.find((f) => f.id === folderId)?.name ?? null) : null,
          envName: loaded.envName,
          steps: requests.map((r) => ({
            requestId: r.id,
            name: r.name,
            method: r.method,
            url: r.url,
            folder: folderPath(detail.folders, r.folderId),
            status: 'pending' as const,
          })),
        }));
      } catch (e) {
        patch(runId, () => ({ status: 'failed', error: errorMessage(e), finishedAt: Date.now() }));
        return;
      }

      const steps = get().runs[runId]?.steps ?? [];
      for (let i = 0; i < steps.length; i++) {
        if (stopping(runId)) break;
        const request = detail.requests.find((r) => r.id === steps[i].requestId)!;
        patchStep(runId, i, { status: 'running' });

        const auth = effectiveAuth(toDraft(request), detail.collection.auth);
        let oauthError: string | null = null;
        let token;
        if (auth.type === 'oauth2') {
          try {
            token = await ensureToken(ctx.wsId, auth, scope);
          } catch (e) {
            oauthError = `Couldn't get an OAuth 2.0 token: ${errorMessage(e)}`;
          }
        }
        const built = buildRequest(toDraft(request), detail.collection.auth, scope, token);
        let res: ExecuteResponse;
        if (oauthError) {
          res = { status: 0, statusText: 'Error', headers: [], body: '', bodyEncoding: 'text', contentType: null, durationMs: 0, size: 0, truncated: false, error: oauthError };
        } else if (!built.url) {
          res = { status: 0, statusText: 'Error', headers: [], body: '', bodyEncoding: 'text', contentType: null, durationMs: 0, size: 0, truncated: false, error: 'This request has no URL' };
        } else {
          try {
            res = await runRequest(ctx.wsId, { method: built.method, url: built.url, headers: built.headers, body: built.body, requestId: request.id, requestName: request.name });
          } catch (e) {
            res = { status: 0, statusText: 'Error', headers: [], body: '', bodyEncoding: 'text', contentType: null, durationMs: 0, size: 0, truncated: false, error: errorMessage(e) };
          }
        }

        let tests: TestRun | undefined;
        if (hasTests(request.tests)) {
          const extracted = extractCaptures(request.tests, res);
          tests = {
            assertions: runAssertions(request.tests, res, scope),
            captures: extracted.map((x) => ({ id: x.capture.id, variable: x.capture.variable.trim(), ok: x.ok, value: x.value, message: x.ok ? 'Saving…' : x.message, pending: x.ok })),
          };
          patchStep(runId, i, { status: stepOutcome(res, tests), response: trimResponse(res), tests });
          if (extracted.some((x) => x.ok)) {
            let captures;
            if (ctx.canEdit) {
              captures = await applyCaptures(ctx, extracted, collectionId);
            } else {
              captures = extracted.map((x) => {
                if (x.ok) overlay[x.capture.variable.trim()] = { value: x.value ?? '', source: 'This run' };
                return { id: x.capture.id, variable: x.capture.variable.trim(), ok: x.ok, value: x.value, message: x.ok ? "Used for this run only (viewers can't change variables)" : x.message };
              });
            }
            tests = { ...tests, captures };
            patchStep(runId, i, { tests });
            // Later requests see the new values.
            try {
              scope = (await loadScope(ctx.wsId, ctx.envId, collectionId, overlay)).scope;
            } catch {
              for (const c of captures) if (c.ok && c.value !== undefined) scope = { ...scope, [c.variable]: { value: c.value, source: 'This run' } };
            }
          }
        } else {
          patchStep(runId, i, { status: stepOutcome(res, tests), response: trimResponse(res) });
        }

        const outcome = stepOutcome(res, tests);
        if (options.stopOnFailure && (outcome === 'failed' || outcome === 'error')) {
          patch(runId, (r) => ({ steps: r.steps.map((s, j) => (j > i ? { ...s, status: 'skipped' as const } : s)) }));
          break;
        }
        if (options.delayMs > 0 && i < steps.length - 1) await sleep(runId, options.delayMs);
      }

      const wasStopped = stopping(runId);
      patch(runId, (r) => ({
        status: wasStopped ? 'stopped' : 'done',
        finishedAt: Date.now(),
        steps: r.steps.map((s) => (s.status === 'pending' || s.status === 'running' ? { ...s, status: 'skipped' as const } : s)),
      }));
      ctx.qc.invalidateQueries({ queryKey: keys.history(ctx.wsId) });
    },

    stop: (runId) => patch(runId, (r) => (r.status === 'running' ? { status: 'stopping' } : {})),

    clear: (runId) =>
      set((s) => {
        const runs = { ...s.runs };
        delete runs[runId];
        return { runs };
      }),
  };
});
