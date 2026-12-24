/* Multi-selection in the collections sidebar, and the "group same-name requests" preview. */
import type { CollectionDetail, Folder } from '../types';
import { folderPath } from './tree';

/** Sidebar item key: "r:<id>" for a request, "f:<id>" for a folder, "p:<id>" for a document. */
export type SelKey = `r:${string}` | `f:${string}` | `p:${string}`;
export const reqKey = (id: string): SelKey => `r:${id}`;
export const folderKey = (id: string): SelKey => `f:${id}`;
export const pageKey = (id: string): SelKey => `p:${id}`;

/**
 * Shift-click range: every key between the anchor and the clicked one, in the order shown. If the anchor isn't
 * visible any more (e.g. its folder was collapsed), the range is just the clicked item.
 */
export function rangeKeys(ordered: string[], anchor: string | null, target: string): string[] {
  const to = ordered.indexOf(target);
  if (to < 0) return [target];
  const from = anchor ? ordered.indexOf(anchor) : -1;
  if (from < 0) return [target];
  return ordered.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/** Ids of a folder and everything nested below it. */
function subtree(folders: Folder[], ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

export interface SelectionSummary {
  requestIds: string[];
  folderIds: string[];
  pageIds: string[];
  /** Selected requests that aren't inside a selected folder (those go along with the folder). */
  looseRequests: number;
  /** Selected folders that aren't inside another selected folder. */
  topFolders: number;
  /** What a delete also removes: contents of the selected folders. */
  nestedRequests: number;
  nestedFolders: number;
  nestedPages: number;
  /** Every request and document id a delete removes (for closing their tabs). */
  removedRequestIds: Set<string>;
  removedPageIds: Set<string>;
}

export function summarize(detail: CollectionDetail, keys: Iterable<string>): SelectionSummary {
  const requestIds: string[] = [];
  const folderIds: string[] = [];
  const pageIds: string[] = [];
  const pages = detail.pages ?? [];
  const known = {
    r: new Set(detail.requests.map((r) => r.id)),
    f: new Set(detail.folders.map((f) => f.id)),
    p: new Set(pages.map((p) => p.id)),
  };
  for (const k of keys) {
    const id = k.slice(2);
    if (k.startsWith('r:') && known.r.has(id)) requestIds.push(id);
    else if (k.startsWith('f:') && known.f.has(id)) folderIds.push(id);
    else if (k.startsWith('p:') && known.p.has(id)) pageIds.push(id);
  }
  const inside = subtree(detail.folders, folderIds); // selected folders + all their descendants
  const parentOf = new Map(detail.folders.map((f) => [f.id, f.parentId]));
  const topFolders = folderIds.filter((id) => !(parentOf.get(id) && inside.has(parentOf.get(id)!))).length;
  const looseRequests = requestIds.filter((id) => {
    const r = detail.requests.find((x) => x.id === id)!;
    return !(r.folderId && inside.has(r.folderId));
  }).length;
  const inFolders = detail.requests.filter((r) => r.folderId && inside.has(r.folderId));
  const pagesInFolders = pages.filter((p) => p.folderId && inside.has(p.folderId));
  return {
    requestIds,
    folderIds,
    pageIds,
    looseRequests,
    topFolders,
    nestedRequests: inFolders.length,
    nestedFolders: inside.size - topFolders,
    nestedPages: pagesInFolders.length,
    removedRequestIds: new Set([...requestIds, ...inFolders.map((r) => r.id)]),
    removedPageIds: new Set([...pageIds, ...pagesInFolders.map((p) => p.id)]),
  };
}

/** Folders the selection can move into: not a selected folder or anything inside one. Sorted by path. */
export function moveTargets(detail: CollectionDetail, selectedFolderIds: string[]): { id: string; path: string }[] {
  const blocked = subtree(detail.folders, selectedFolderIds);
  return detail.folders
    .filter((f) => !blocked.has(f.id))
    .map((f) => ({ id: f.id, path: folderPath(detail.folders, f.id) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export interface SameNameGroup {
  folderId: string | null;
  name: string;
  count: number;
}

/**
 * Requests that "Group same-name requests" would put together: 2+ requests with the same name (ignoring case and
 * surrounding spaces) in the same folder. Requests already in a folder named like them are skipped, so a second
 * run finds nothing. Mirrors CollectionBulkService.groupSameNames on the server.
 */
export function sameNameGroups(detail: CollectionDetail): SameNameGroup[] {
  const folderName = new Map(detail.folders.map((f) => [f.id, f.name.trim().toLowerCase()]));
  const groups = new Map<string, SameNameGroup>();
  for (const r of detail.requests) {
    const name = r.name.trim();
    if (!name) continue;
    if (r.folderId && folderName.get(r.folderId) === name.toLowerCase()) continue;
    const key = `${r.folderId ?? ''}\u0001${name.toLowerCase()}`;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { folderId: r.folderId, name, count: 1 });
  }
  return [...groups.values()].filter((g) => g.count > 1);
}
