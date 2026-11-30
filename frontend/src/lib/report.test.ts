import { describe, expect, it } from 'vitest';
import { buildReport, csvCell, filterRequests, groupByFolder, toCsv, toMarkdown } from './report';
import type { ApiRequest, CollectionDetail, Folder, IntegrationStatus } from '../types';

const folder = (id: string, parentId: string | null, sortOrder = 0) => ({ id, parentId, name: id, sortOrder, collectionId: 'c' }) as Folder;
const req = (id: string, folderId: string | null, status: IntegrationStatus | null, sortOrder = 0) =>
  ({ id, name: id, method: 'GET', url: `/${id}`, folderId, sortOrder, integrationStatus: status }) as ApiRequest;

const detail = {
  collection: { id: 'c', name: 'CMS' },
  folders: [folder('External', null, 0), folder('Quiz', 'External', 0), folder('Internal', null, 1)],
  requests: [
    req('Ping', null, null),
    req('List', 'Quiz', 'INTEGRATED'),
    req('Save', 'Quiz', 'IN_PROGRESS', 1),
    req('Login', 'External', 'NOT_STARTED'),
    req('Users', 'Internal', 'INTEGRATED'),
  ],
} as unknown as CollectionDetail;

describe('integration report', () => {
  const report = buildReport(detail);

  it('summarises the whole collection and every folder (including sub-folders)', () => {
    expect(report.counts).toEqual({ NOT_STARTED: 1, IN_PROGRESS: 1, INTEGRATED: 2, UNMARKED: 1, total: 5 });
    expect(report.folders.map((f) => [f.path, f.depth, f.counts.INTEGRATED, f.counts.total])).toEqual([
      ['External', 0, 1, 3],
      ['External / Quiz', 1, 1, 2],
      ['Internal', 0, 1, 1],
    ]);
  });

  it('lists requests in sidebar order, top-level first, grouped by folder', () => {
    expect(report.requests.map((r) => `${r.folder}:${r.name}`)).toEqual([
      ':Ping',
      'External / Quiz:List',
      'External / Quiz:Save',
      'External:Login',
      'Internal:Users',
    ]);
    expect(groupByFolder(report.requests).map((g) => [g.folder, g.rows.length])).toEqual([
      ['', 1],
      ['External / Quiz', 2],
      ['External', 1],
      ['Internal', 1],
    ]);
    expect(filterRequests(report.requests, 'INTEGRATED').map((r) => r.name)).toEqual(['List', 'Users']);
    expect(filterRequests(report.requests, 'UNMARKED').map((r) => r.name)).toEqual(['Ping']);
  });

  it('writes safe CSV', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, "b"')).toBe('"a, ""b"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`); // formula neutralised
    expect(csvCell('-1')).toBe("'-1");
    const csv = toCsv(report.requests.slice(0, 2));
    expect(csv.startsWith('﻿Folder,Request,Method,URL,Status\r\n')).toBe(true);
    expect(csv).toContain(',Ping,GET,/Ping,Not marked\r\n');
    expect(csv).toContain('External / Quiz,List,GET,/List,Integrated\r\n');
  });

  it('writes a Markdown summary with one row per top-level folder', () => {
    const md = toMarkdown(report, new Date('2026-12-01T10:00:00Z'));
    expect(md).toContain('## Integration report: CMS');
    expect(md).toContain('**2 of 5 integrated (40%)** · 1 integrating · 1 not yet · 1 not marked');
    expect(md).toContain('| External | 1/3 | 1 | 1 | 0 | 33% |');
    expect(md).toContain('| Internal | 1/1 | 0 | 0 | 0 | 100% |');
    expect(md).not.toContain('Quiz |');
  });
});
