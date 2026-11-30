/* Export part of a collection (a folder, a request, or a multi-selection) as a complete MagiDoc file. */
import type { ApiRequest, CollectionDetail, ExportCollection, ExportItem, Folder } from '../types';
import { toPostman } from './interchange';
import { buildTree, type TreeNode } from './tree';
import { downloadJson, slug } from './utils';

/**
 * Everything a request has: method, URL, params, headers, body, auth, docs (description), saved examples and
 * integration status. Same fields as the server's collection export, so the file imports or merges back losslessly.
 */
export function requestItem(r: ApiRequest): ExportItem {
  return {
    type: 'request',
    name: r.name,
    description: r.description ?? '',
    method: r.method,
    url: r.url,
    headers: r.headers,
    queryParams: r.queryParams,
    body: r.body,
    auth: r.auth,
    examples: r.examples,
    ...(r.integrationStatus ? { integrationStatus: r.integrationStatus } : {}),
  };
}

const folderItem = (f: Folder, items: ExportItem[]): ExportItem => ({ type: 'folder', name: f.name, description: f.description ?? '', items });

/**
 * A MagiDoc file containing the chosen folders (with everything inside) and requests. Their parent folders are kept
 * as the path around them, so merging the file back into the collection puts everything exactly where it was.
 * The collection's docs, variables and auth come along, so requests keep working after an import.
 */
export function exportSubset(
  detail: CollectionDetail,
  pick: { folderIds?: string[]; requestIds?: string[] },
  name: string,
): ExportCollection {
  const folders = new Set(pick.folderIds ?? []);
  const requests = new Set(pick.requestIds ?? []);

  const keep = (nodes: TreeNode[], inChosenFolder: boolean): ExportItem[] =>
    nodes.flatMap((n): ExportItem[] => {
      if (n.type === 'request') return inChosenFolder || requests.has(n.request.id) ? [requestItem(n.request)] : [];
      const whole = inChosenFolder || folders.has(n.folder.id);
      const children = keep(n.children, whole);
      // A chosen folder is exported even when empty; other folders only as the path to something chosen.
      return whole || children.length ? [folderItem(n.folder, children)] : [];
    });

  const c = detail.collection;
  return {
    magidoc: '1.0',
    name,
    description: c.description ?? '',
    variables: c.variables,
    auth: c.auth,
    items: keep(buildTree(detail.folders, detail.requests), false),
  };
}

export function countItems(items: ExportItem[]): { folders: number; requests: number } {
  let folders = 0;
  let requests = 0;
  const walk = (list: ExportItem[]) => {
    for (const i of list) {
      if (i.type === 'folder') {
        folders++;
        walk(i.items ?? []);
      } else requests++;
    }
  };
  walk(items);
  return { folders, requests };
}

/** Downloads part of a collection as a complete MagiDoc (or Postman v2.1) file. */
export function downloadPart(
  detail: CollectionDetail,
  pick: { folderIds?: string[]; requestIds?: string[] },
  label: string,
  format: 'magidoc' | 'postman',
) {
  const data = exportSubset(detail, pick, `${detail.collection.name} – ${label}`);
  const base = `${slug(detail.collection.name)}-${slug(label)}`;
  if (format === 'postman') downloadJson(`${base}.postman_collection.json`, toPostman(data));
  else downloadJson(`${base}.magidoc.json`, data);
}
