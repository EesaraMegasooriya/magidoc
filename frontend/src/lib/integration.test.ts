import { describe, expect, it } from 'vitest';
import { countByFolder, countStatuses, integratedPercent, matchesStatus, statusOf } from './integration';
import { buildTree } from './tree';
import type { ApiRequest, Folder } from '../types';
import type { IntegrationStatus } from '../types';

const r = (integrationStatus?: IntegrationStatus | null | string) => ({ integrationStatus: integrationStatus as IntegrationStatus | null | undefined });

describe('integration status', () => {
  it('treats missing, null and unknown values as not marked', () => {
    expect(statusOf(r())).toBeNull();
    expect(statusOf(r(null))).toBeNull();
    expect(statusOf(r('DONE'))).toBeNull();
    expect(statusOf(r('INTEGRATED'))).toBe('INTEGRATED');
  });

  it('filters by status, including "not marked"', () => {
    expect(matchesStatus(r('IN_PROGRESS'), 'ALL')).toBe(true);
    expect(matchesStatus(r('IN_PROGRESS'), 'IN_PROGRESS')).toBe(true);
    expect(matchesStatus(r('IN_PROGRESS'), 'INTEGRATED')).toBe(false);
    expect(matchesStatus(r(null), 'UNMARKED')).toBe(true);
    expect(matchesStatus(r('NOT_STARTED'), 'UNMARKED')).toBe(false);
  });

  it('counts every status and the integrated percentage', () => {
    const c = countStatuses([r('INTEGRATED'), r('INTEGRATED'), r('IN_PROGRESS'), r('NOT_STARTED'), r(null), r()]);
    expect(c).toEqual({ NOT_STARTED: 1, IN_PROGRESS: 1, INTEGRATED: 2, UNMARKED: 2, total: 6 });
    expect(integratedPercent(c)).toBe(33);
    expect(integratedPercent(countStatuses([]))).toBe(0);
  });
});

describe('countByFolder', () => {
  const folder = (id: string, parentId: string | null = null) => ({ id, parentId, name: id, sortOrder: 0 }) as Folder;
  const req = (id: string, folderId: string | null, integrationStatus: IntegrationStatus | null) =>
    ({ id, folderId, name: id, sortOrder: 0, integrationStatus }) as ApiRequest;

  it('counts each folder including its sub-folders', () => {
    const tree = buildTree(
      [folder('External'), folder('Quiz', 'External'), folder('Empty')],
      [
        req('a', 'External', 'INTEGRATED'),
        req('b', 'Quiz', 'IN_PROGRESS'),
        req('c', 'Quiz', 'INTEGRATED'),
        req('d', 'Quiz', null),
        req('root', null, 'NOT_STARTED'),
      ],
    );
    const counts = countByFolder(tree);
    expect(counts.get('Quiz')).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 1, INTEGRATED: 1, UNMARKED: 1, total: 3 });
    expect(counts.get('External')).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 1, INTEGRATED: 2, UNMARKED: 1, total: 4 });
    expect(counts.get('Empty')).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 0, INTEGRATED: 0, UNMARKED: 0, total: 0 });
  });
});
