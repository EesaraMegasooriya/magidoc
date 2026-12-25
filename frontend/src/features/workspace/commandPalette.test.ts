import { describe, expect, it } from 'vitest';
import { excerpt } from './CommandPalette';

describe('excerpt', () => {
  it('shows a one-line piece of text around the match, keeping its case', () => {
    const text = '# Registration\n\nUsers must confirm their Email Address before they can sign in to the dashboard and use every feature it offers.';
    expect(excerpt(text, 'email address')).toBe('…Users must confirm their Email Address before they can sign in to the dashboard and use every…');
    expect(excerpt('Short Text', 'short')).toBe('Short Text');
    expect(excerpt(text, 'missing')).toBeUndefined();
  });
});
