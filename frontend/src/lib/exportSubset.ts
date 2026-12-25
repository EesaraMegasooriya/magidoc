/* Export part of a collection (a folder, a request, or a multi-selection) as a complete MagiDoc file. */
import type { ApiRequest, CollectionDetail, CollectionPage, ExportCollection, ExportItem, Folder } from '../types';
import toast from 'react-hot-toast';
import { toPostman } from './interchange';
import { toOpenApi } from './openapi';
import { buildTree, pagesInFolder, type TreeNode } from './tree';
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

/** A document: its name and full text. */
export const pageItem = (p: CollectionPage): ExportItem => ({ type: 'page', name: p.name, content: p.content });

/**
 * A MagiDoc file containing the chosen folders (with everything inside) and requests. Their parent folders are kept
 * as the path around them, so merging the file back into the collection puts everything exactly where it was.
 * The collection's docs, variables and auth come along, so requests keep working after an import.
 */
export function exportSubset(
  detail: CollectionDetail,
  pick: { folderIds?: string[]; requestIds?: string[]; pageIds?: string[] },
  name: string,
): ExportCollection {
  const folders = new Set(pick.folderIds ?? []);
  const requests = new Set(pick.requestIds ?? []);
  const chosenPages = new Set(pick.pageIds ?? []);
  const pagesIn = (folderId: string | null) => pagesInFolder(detail.pages, folderId);

  // Same order as the sidebar and the server export: folders, documents, requests.
  const keep = (nodes: TreeNode[], folderId: string | null, inChosenFolder: boolean): ExportItem[] => {
    const subFolders = nodes.flatMap((n): ExportItem[] => {
      if (n.type !== 'folder') return [];
      const whole = inChosenFolder || folders.has(n.folder.id);
      const children = keep(n.children, n.folder.id, whole);
      // A chosen folder is exported even when empty; other folders only as the path to something chosen.
      return whole || children.length ? [folderItem(n.folder, children)] : [];
    });
    const docs = pagesIn(folderId).filter((p) => inChosenFolder || chosenPages.has(p.id)).map(pageItem);
    const reqs = nodes.flatMap((n): ExportItem[] =>
      n.type === 'request' && (inChosenFolder || requests.has(n.request.id)) ? [requestItem(n.request)] : [],
    );
    return [...subFolders, ...docs, ...reqs];
  };

  const c = detail.collection;
  return {
    magidoc: '1.0',
    name,
    description: c.description ?? '',
    variables: c.variables,
    auth: c.auth,
    items: keep(buildTree(detail.folders, detail.requests), null, false),
  };
}

export function countItems(items: ExportItem[]): { folders: number; requests: number; pages: number } {
  let folders = 0;
  let requests = 0;
  let pages = 0;
  const walk = (list: ExportItem[]) => {
    for (const i of list) {
      if (i.type === 'folder') {
        folders++;
        walk(i.items ?? []);
      } else if (i.type === 'page') pages++;
      else requests++;
    }
  };
  walk(items);
  return { folders, requests, pages };
}

/** Downloads part of a collection as a complete MagiDoc (or Postman v2.1) file. */
export function downloadPart(
  detail: CollectionDetail,
  pick: { folderIds?: string[]; requestIds?: string[]; pageIds?: string[] },
  label: string,
  format: ExportFormat,
) {
  const data = exportSubset(detail, pick, `${detail.collection.name} – ${label}`);
  const base = `${slug(detail.collection.name)}-${slug(label)}`;
  downloadCollection(data, base, format);
}

export type ExportFormat = 'magidoc' | 'postman' | 'openapi';

/** Saves a collection file in the chosen format. OpenAPI can't hold two operations on one method + path: those are reported. */
export function downloadCollection(data: ExportCollection, base: string, format: ExportFormat) {
  if (format === 'postman') return downloadJson(`${base}.postman_collection.json`, toPostman(data));
  if (format === 'magidoc') return downloadJson(`${base}.magidoc.json`, data);
  const { doc, skipped, operations } = toOpenApi(data);
  if (!operations) {
    toast.error('Nothing to export: there are no requests here.');
    return;
  }
  downloadJson(`${base}.openapi.json`, doc);
  if (skipped.length) {
    const names = skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? ` and ${skipped.length - 3} more` : '');
    toast(`OpenAPI allows one request per method and path, so ${skipped.length === 1 ? 'this one was' : 'these were'} left out: ${names}`, { duration: 8000 });
  }
}
