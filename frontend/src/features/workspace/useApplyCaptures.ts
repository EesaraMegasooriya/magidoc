import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { keys } from '../../api/hooks';
import { api, errorMessage } from '../../lib/api';
import type { CaptureResult, ExtractedValue } from '../../lib/tests';
import { upsertVariable } from '../../lib/tests';
import { normalizeVars, uid } from '../../lib/utils';
import { useWsState } from '../../store/workspace';
import type { CollectionDetail, Environment, Variable } from '../../types';
import { useWs } from './context';

type Target = { kind: 'env'; id: string; label: string; note?: string } | { kind: 'collection'; id: string; label: string };

/**
 * Writes values taken from a response into variables (environment, collection or globals).
 * Always reads the latest variables from the server first, so it never overwrites a teammate's edits
 * with stale data, and only writes when a value really changed.
 */
export function useApplyCaptures() {
  const { wsId, canEdit } = useWs();
  const envId = useWsState(wsId).envId;
  const qc = useQueryClient();
  return useCallback(
    (extracted: ExtractedValue[], collectionId: string | undefined) => applyCaptures({ wsId, canEdit, envId, qc }, extracted, collectionId),
    [canEdit, envId, qc, wsId],
  );
}

export interface CaptureContext {
  wsId: string;
  canEdit: boolean;
  envId: string | null;
  qc: QueryClient;
}

export async function applyCaptures({ wsId, canEdit, envId, qc }: CaptureContext, extracted: ExtractedValue[], collectionId: string | undefined): Promise<CaptureResult[]> {
  const results: CaptureResult[] = extracted.map((x) => ({
    id: x.capture.id,
    variable: x.capture.variable.trim(),
    ok: x.ok,
    value: x.value,
    message: x.message,
  }));
  const todo = extracted.map((x, i) => ({ x, i })).filter(({ x }) => x.ok);
  if (!todo.length) return results;
  if (!canEdit) {
    for (const { i } of todo) Object.assign(results[i], { ok: false, message: "Found, but viewers can't change variables" });
    return results;
  }

  let envs: Environment[] = [];
  let collection: CollectionDetail['collection'] | null = null;
  try {
    envs = (await api.get<Environment[]>(`/workspaces/${wsId}/environments`)).data;
    if (collectionId && todo.some(({ x }) => x.capture.scope === 'collection')) {
      collection = (await api.get<CollectionDetail>(`/collections/${collectionId}`)).data.collection;
    }
  } catch (e) {
    for (const { i } of todo) Object.assign(results[i], { ok: false, message: `Not saved: ${errorMessage(e)}` });
    return results;
  }

  const globals = envs.find((e) => e.global);
  const active = envs.find((e) => e.id === envId && !e.global);
  const envTarget = (note?: string): Target | null =>
    active ? { kind: 'env', id: active.id, label: `Environment · ${active.name}` } : globals ? { kind: 'env', id: globals.id, label: 'Globals', note } : null;
  const targetFor = (scope: string): Target | null => {
    if (scope === 'collection') {
      if (collection) return { kind: 'collection', id: collection.id, label: `Collection · ${collection.name}` };
      return envTarget('this request is not in a collection');
    }
    if (scope === 'global') return globals ? { kind: 'env', id: globals.id, label: 'Globals' } : null;
    return envTarget('no environment selected');
  };

  // Group by destination so each one is written once, in order (a later rule for the same name wins).
  const groups = new Map<string, { target: Target; items: typeof todo }>();
  for (const item of todo) {
    const target = targetFor(item.x.capture.scope);
    if (!target) {
      Object.assign(results[item.i], { ok: false, message: 'Not saved: nowhere to save it' });
      continue;
    }
    const k = `${target.kind}:${target.id}`;
    if (!groups.has(k)) groups.set(k, { target, items: [] });
    groups.get(k)!.items.push(item);
  }

  for (const { target, items } of groups.values()) {
    let rows: Variable[] = normalizeVars(
      target.kind === 'collection' ? collection?.variables : envs.find((e) => e.id === target.id)?.variables,
    );
    let changed = false;
    for (const { x } of items) {
      const up = upsertVariable(rows, x.capture.variable.trim(), x.value ?? '', () => ({ id: uid(), key: '', value: '', enabled: true }));
      rows = up.rows;
      changed ||= up.changed;
    }
    const where = 'note' in target && target.note ? `${target.label} (${target.note})` : target.label;
    try {
      if (changed) {
        if (target.kind === 'collection') await api.put(`/collections/${target.id}`, { variables: rows });
        else await api.put(`/environments/${target.id}`, { variables: rows });
      }
      for (const { i } of items) results[i].message = `Saved to ${where}`;
    } catch (e) {
      for (const { i } of items) Object.assign(results[i], { ok: false, message: `Not saved to ${where}: ${errorMessage(e)}` });
    }
  }

  const wroteCollection = [...groups.values()].some((g) => g.target.kind === 'collection');
  await Promise.all([
    qc.invalidateQueries({ queryKey: keys.environments(wsId) }),
    wroteCollection && collectionId ? qc.invalidateQueries({ queryKey: keys.collection(collectionId) }) : Promise.resolve(),
  ]);
  return results;
}
