import { describe, expect, it } from 'vitest';
import { shouldShowV2Intro, V2_RELEASED_AT } from './release';

describe('v2 upgrade intro', () => {
  const before = new Date(Date.parse(V2_RELEASED_AT) - 86_400_000).toISOString();
  const after = new Date(Date.parse(V2_RELEASED_AT) + 86_400_000).toISOString();

  it('plays once for accounts that existed in v1', () => {
    expect(shouldShowV2Intro(before, false)).toBe(true);
    expect(shouldShowV2Intro(before, true)).toBe(false); // already watched in this browser
  });

  it('skips accounts created after the release (they never saw v1)', () => {
    expect(shouldShowV2Intro(after, false)).toBe(false);
  });

  it('waits when the account age is unknown', () => {
    expect(shouldShowV2Intro(null, false)).toBe(false);
    expect(shouldShowV2Intro(undefined, false)).toBe(false);
    expect(shouldShowV2Intro('not a date', false)).toBe(false);
  });
});
