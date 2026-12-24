import { describe, expect, it } from 'vitest';
import { countItems, exportSubset, requestItem } from './exportSubset';
import type { ApiRequest, CollectionDetail, Folder } from '../types';

const folder = (id: string, parentId: string | null = null, sortOrder = 0) =>
  ({ id, parentId, name: id, description: `${id} docs`, sortOrder, collectionId: 'c' }) as Folder;
const req = (id: string, folderId: string | null, extra: Partial<ApiRequest> = {}) =>
  ({
    id,
    folderId,
    collectionId: 'c',
    name: id,
    method: 'POST',
    url: `{{baseUrl}}/${id}`,
    description: `## ${id}`,
    headers: [{ id: 'h', key: 'X-Client', value: 'web', enabled: true }],
    queryParams: [],
    body: { mode: 'json', raw: '{"a":1}', fields: [] },
    auth: { type: 'bearer', token: '{{token}}' },
    examples: [{ id: 'e', name: 'OK', status: 200, body: '{}', contentType: 'application/json', createdAt: '2026-01-01' }],
    sortOrder: 0,
    updatedAt: '',
    ...extra,
  }) as ApiRequest;

const detail = {
  collection: { id: 'c', name: 'CMS', description: 'Collection docs', variables: [{ id: 'v', key: 'baseUrl', value: 'https://x', enabled: true }], auth: { type: 'apikey', key: 'k', value: 'v', in: 'header' } },
  folders: [folder('Internal'), folder('Participant', 'Internal'), folder('Empty', 'Internal', 1), folder('External')],
  requests: [
    req('Send OTP', 'Participant', { integrationStatus: 'INTEGRATED' }),
    req('Verify OTP', 'Participant'),
    req('Login', 'External'),
    req('Ping', null),
  ],
  pages: [
    { id: 'pg1', collectionId: 'c', folderId: 'Participant', name: 'Registration flow', content: '# Steps', sortOrder: 0, version: 3, updatedAt: '', updatedByName: null },
    { id: 'pg2', collectionId: 'c', folderId: null, name: 'Changelog', content: '- v1', sortOrder: 0, version: 0, updatedAt: '', updatedByName: null },
  ],
} as unknown as CollectionDetail;

describe('exporting part of a collection', () => {
  it('keeps every request detail: body, docs, headers, auth, examples and status', () => {
    const item = requestItem(detail.requests[0]);
    expect(item).toEqual({
      type: 'request',
      name: 'Send OTP',
      description: '## Send OTP',
      method: 'POST',
      url: '{{baseUrl}}/Send OTP',
      headers: [{ id: 'h', key: 'X-Client', value: 'web', enabled: true }],
      queryParams: [],
      body: { mode: 'json', raw: '{"a":1}', fields: [] },
      auth: { type: 'bearer', token: '{{token}}' },
      examples: [{ id: 'e', name: 'OK', status: 200, body: '{}', contentType: 'application/json', createdAt: '2026-01-01' }],
      integrationStatus: 'INTEGRATED',
    });
    expect('integrationStatus' in requestItem(detail.requests[1])).toBe(false);
  });

  it('exports a folder with everything inside, wrapped in its parent path, plus collection settings', () => {
    const out = exportSubset(detail, { folderIds: ['Participant'] }, 'CMS – Participant');
    expect(out.magidoc).toBe('1.0');
    expect(out.name).toBe('CMS – Participant');
    expect(out.description).toBe('Collection docs');
    expect(out.variables).toEqual(detail.collection.variables);
    expect(out.auth).toEqual(detail.collection.auth);
    expect(out.items).toHaveLength(1);
    const internal = out.items[0];
    expect(internal).toMatchObject({ type: 'folder', name: 'Internal', description: 'Internal docs' });
    expect(internal.items?.map((i) => i.name)).toEqual(['Participant']); // Empty sibling isn't included
    // Documents come with their folder (before its requests, like the sidebar), with their full text
    expect(internal.items?.[0].items?.map((i) => i.name)).toEqual(['Registration flow', 'Send OTP', 'Verify OTP']);
    expect(internal.items?.[0].items?.[0]).toEqual({ type: 'page', name: 'Registration flow', content: '# Steps' });
    expect(countItems(out.items)).toEqual({ folders: 2, requests: 2, pages: 1 });
  });

  it('exports single requests and mixed selections; empty chosen folders are kept', () => {
    const one = exportSubset(detail, { requestIds: ['Login'] }, 'Login');
    expect(JSON.stringify(one.items.map((i) => [i.name, i.items?.map((x) => x.name)]))).toBe('[["External",["Login"]]]');
    const mixed = exportSubset(detail, { folderIds: ['Empty'], requestIds: ['Ping', 'Verify OTP'] }, 'Mixed');
    expect(countItems(mixed.items)).toEqual({ folders: 3, requests: 2, pages: 0 }); // Internal, Participant, Empty + Verify OTP, Ping
    expect(mixed.items.map((i) => i.name)).toEqual(['Internal', 'Ping']);
    const docs = exportSubset(detail, { pageIds: ['pg2'] }, 'Docs');
    expect(docs.items).toEqual([{ type: 'page', name: 'Changelog', content: '- v1' }]);
  });
});
