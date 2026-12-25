import { describe, expect, it } from 'vitest';
import type { ExportCollection } from '../types';
import { fromPostman, toPostman } from './interchange';
import { buildRequest, graphqlBody, newDraft } from './request';
import { buildScope } from './variables';

describe('GraphQL requests', () => {
  it('sends {query, variables} as JSON, filling {{variables}}', () => {
    const scope = buildScope([{ source: 'Env', vars: [{ id: '1', key: 'userId', value: '42', enabled: true }] }]);
    const draft = { ...newDraft(), method: 'POST' as const, url: 'https://api.test/graphql', body: { mode: 'graphql' as const, raw: 'query U($id: ID!) { user(id: $id) { name } }', fields: [], variables: '{"id": "{{userId}}"}' } };
    const built = buildRequest(draft, undefined, scope);
    expect(built.headers).toContainEqual({ key: 'Content-Type', value: 'application/json' });
    expect(JSON.parse(built.body.raw!)).toEqual({ query: 'query U($id: ID!) { user(id: $id) { name } }', variables: { id: '42' } });
  });
  it('leaves variables out when empty, and passes broken JSON through for the server to explain', () => {
    expect(JSON.parse(graphqlBody('{ ping }', ''))).toEqual({ query: '{ ping }' });
    expect(JSON.parse(graphqlBody('{ ping }', '{oops'))).toEqual({ query: '{ ping }', variables: '{oops' });
  });
  it('round-trips through Postman', () => {
    const col: ExportCollection = { magidoc: '1.0', name: 'G', items: [{ type: 'request', name: 'Q', method: 'POST', url: '/graphql', body: { mode: 'graphql', raw: '{ me { id } }', fields: [], variables: '{"a":1}' } }] } as unknown as ExportCollection;
    const back = fromPostman(toPostman(col));
    expect(back.items![0].body).toMatchObject({ mode: 'graphql', raw: '{ me { id } }', variables: '{"a":1}' });
  });
});
