import { describe, expect, it } from 'vitest';
import { completeVariable, type VarMap } from './variables';

const scope: VarMap = {
  accessToken: { value: 't', source: 'environment' },
  accountId: { value: '1', source: 'collection' },
  baseUrl: { value: 'https://x', source: 'collection' },
  'api.key': { value: 'k', source: 'global' },
};

describe('Tab completion for {{variables}}', () => {
  it('fills an empty field with its {{placeholder}}', () => {
    expect(completeVariable('', 0, scope, '{{accessToken}}')).toEqual({ text: '{{accessToken}}', caret: 15, ghost: '', name: 'accessToken' });
    expect(completeVariable('', 0, undefined, ' {{apiKey}} ')).toMatchObject({ text: '{{apiKey}}' }); // works even before variables load
    expect(completeVariable('', 0, scope, 'https://api.example.com  —  use {{variables}}')).toBeNull(); // not a single variable
    expect(completeVariable('x', 1, scope, '{{accessToken}}')).toBeNull();
  });

  it('completes a half-typed name at the caret and closes the braces', () => {
    const c = completeVariable('Bearer {{acce', 13, scope);
    expect(c).toEqual({ text: 'Bearer {{accessToken}}', caret: 22, ghost: 'ssToken}}', name: 'accessToken' });
    expect(completeVariable('{{acc', 5, scope)?.name).toBe('accountId'); // several match: the shorter name wins
    expect(completeVariable('{{accou', 7, scope)?.name).toBe('accountId');
    expect(completeVariable('{{BASE', 6, scope)).toMatchObject({ text: '{{baseUrl}}', ghost: '' }); // case-insensitive, no misleading ghost
    expect(completeVariable('{{api.k', 7, scope)?.text).toBe('{{api.key}}');
  });

  it('keeps text after the caret and doesn’t double existing closing braces', () => {
    expect(completeVariable('{{ba/users', 4, scope)).toMatchObject({ text: '{{baseUrl}}/users', caret: 11 });
    expect(completeVariable('{{ba}}/users', 4, scope)).toMatchObject({ text: '{{baseUrl}}/users', caret: 11, ghost: 'seUrl' });
  });

  it('offers nothing when there is nothing to complete (Tab then moves focus normally)', () => {
    expect(completeVariable('plain text', 10, scope)).toBeNull();
    expect(completeVariable('{{zzz', 5, scope)).toBeNull();
    expect(completeVariable('{{baseUrl}}', 11, scope)).toBeNull(); // already complete
    expect(completeVariable('{{acc', 5, undefined)).toBeNull();
  });

  it('suggests a variable right after "{{"', () => {
    expect(completeVariable('{{', 2, scope)).toMatchObject({ name: 'api.key' }); // shortest first, then A→Z
  });
});
