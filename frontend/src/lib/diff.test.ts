import { describe, expect, it } from 'vitest';
import { diffLines, withContext } from './diff';

describe('diffLines', () => {
  it('marks added, removed and unchanged lines', () => {
    expect(diffLines('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'add', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
    expect(diffLines('same', 'same')).toEqual([{ kind: 'same', text: 'same' }]);
  });
  it('refuses huge changes instead of freezing', () => {
    const big = (p: string) => Array.from({ length: 4000 }, (_, i) => `${p}${i}`).join('\n');
    expect(diffLines(big('x'), big('y'))).toBeNull();
    // ...but a small change inside a huge body is fine (common start/end are skipped)
    const body = Array.from({ length: 20000 }, (_, i) => `line ${i}`);
    const changed = [...body];
    changed[10000] = 'changed';
    expect(diffLines(body.join('\n'), changed.join('\n'))!.filter((l) => l.kind !== 'same')).toEqual([{ kind: 'del', text: 'line 10000' }, { kind: 'add', text: 'changed' }]);
  });
});

describe('withContext', () => {
  it('folds long unchanged runs', () => {
    const lines = diffLines(Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n'), Array.from({ length: 20 }, (_, i) => (i === 10 ? 'X' : `l${i}`)).join('\n'))!;
    const view = withContext(lines, 2);
    expect(view[0]).toEqual({ kind: 'gap', count: 8 });
    expect(view.filter((l) => l.kind !== 'gap')).toHaveLength(6);
    expect(view[view.length - 1]).toEqual({ kind: 'gap', count: 7 });
  });
});
