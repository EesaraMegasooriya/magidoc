import { describe, expect, it } from 'vitest';
import { folderKey, moveTargets, pageKey, rangeKeys, reqKey, sameNameGroups, summarize } from './selection';
import type { ApiRequest, CollectionDetail, Folder } from '../types';

const folder = (id: string, parentId: string | null = null) => ({ id, parentId, name: id, sortOrder: 0 }) as Folder;
const req = (id: string, folderId: string | null, name = id) => ({ id, folderId, name, method: 'GET', url: '' }) as ApiRequest;

const detail = {
  collection: { id: 'c', name: 'C' },
  folders: [folder('Auth'), folder('Old'), folder('Older', 'Old'), folder('Login', 'Auth')],
  requests: [
    req('a', 'Auth', 'Login'),
    req('b', 'Auth', 'login '),
    req('c', 'Auth', 'Logout'),
    req('d', 'Older', 'Deep'),
    req('e', 'Old', 'Legacy'),
    req('f', null, 'Ping'),
    req('g', 'Login', 'Login'),
    req('h', 'Login', 'Login'),
  ],
  pages: [
    { id: 'p1', folderId: 'Older', name: 'Notes' },
    { id: 'p2', folderId: null, name: 'Readme' },
  ],
} as unknown as CollectionDetail;

describe('multi-select', () => {
  it('shift-click selects the range between the anchor and the clicked item, either direction', () => {
    const order = ['f:A', 'r:1', 'r:2', 'r:3', 'f:B'];
    expect(rangeKeys(order, 'r:1', 'r:3')).toEqual(['r:1', 'r:2', 'r:3']);
    expect(rangeKeys(order, 'f:B', 'r:2')).toEqual(['r:2', 'r:3', 'f:B']);
    expect(rangeKeys(order, null, 'r:2')).toEqual(['r:2']);
    expect(rangeKeys(order, 'r:gone', 'r:2')).toEqual(['r:2']);
  });

  it('counts what a move or delete affects, including folder contents', () => {
    const s = summarize(detail, [folderKey('Old'), reqKey('d'), reqKey('f'), reqKey('zz')]);
    expect(s.folderIds).toEqual(['Old']);
    expect(s.requestIds).toEqual(['d', 'f']); // unknown ids ignored
    expect(s.topFolders).toBe(1);
    expect(s.looseRequests).toBe(1); // Deep is inside Old, so only Ping counts on its own
    expect(s.nestedRequests).toBe(2); // Deep + Legacy
    expect(s.nestedFolders).toBe(1); // Older
    expect([...s.removedRequestIds].sort()).toEqual(['d', 'e', 'f']);
    expect(s.nestedPages).toBe(1); // Notes lives in Older, inside Old
    expect([...s.removedPageIds]).toEqual(['p1']);
  });

  it('includes selected documents', () => {
    const s = summarize(detail, [pageKey('p2'), pageKey('nope')]);
    expect(s.pageIds).toEqual(['p2']);
    expect([...s.removedPageIds]).toEqual(['p2']);
  });

  it('never offers a selected folder (or anything inside it) as a move destination', () => {
    expect(moveTargets(detail, ['Old']).map((t) => t.path)).toEqual(['Auth', 'Auth / Login']);
  });
});

describe('group same-name requests', () => {
  it('finds 2+ same-name requests per folder, ignoring case and spaces, and skips ones already grouped', () => {
    expect(sameNameGroups(detail)).toEqual([{ folderId: 'Auth', name: 'Login', count: 2 }]);
  });
});
