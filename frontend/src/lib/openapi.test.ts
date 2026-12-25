import { describe, expect, it } from 'vitest';
import type { ExportCollection } from '../types';
import { fromOpenApi } from './interchange';
import { splitUrl, toOpenApi } from './openapi';

const col = {
  magidoc: '1.0',
  name: 'Shop',
  description: 'Shop API',
  variables: [{ id: 'v', key: 'baseUrl', value: 'https://shop.test', enabled: true }, { id: 's', key: 'apiKey', value: 'SECRET', enabled: true, secret: true }],
  auth: { type: 'bearer', token: '{{token}}' },
  items: [
    {
      type: 'folder', name: 'Users', description: 'People', items: [
        { type: 'request', name: 'Get user', method: 'GET', url: '{{baseUrl}}/users/{{id}}?expand=posts', queryParams: [{ id: 'q', key: 'expand', value: 'posts', enabled: true }],
          headers: [{ id: 'h', key: 'X-Trace', value: 'abc', enabled: true }, { id: 'h2', key: 'Authorization', value: 'Bearer x', enabled: true }],
          examples: [{ id: 'e', name: 'OK', status: 200, body: '{"id":1,"name":"Ada"}', createdAt: '' }] },
        { type: 'request', name: 'Create user', method: 'POST', url: '{{baseUrl}}/users', body: { mode: 'json', raw: '{"name":"Ada","age":3}', fields: [] }, auth: { type: 'apikey', key: 'X-Key', value: '{{apiKey}}', in: 'header' } },
        { type: 'request', name: 'Get user again', method: 'GET', url: '{{baseUrl}}/users/:id' },
      ],
    },
    { type: 'request', name: 'Health', method: 'GET', url: 'https://status.test/health', auth: { type: 'none' } },
  ],
} as unknown as ExportCollection;

describe('splitUrl', () => {
  it('finds the server and turns {{vars}} and :params into path params', () => {
    expect(splitUrl('{{baseUrl}}/users/{{id}}/posts/:postId?x=1')).toEqual({ server: '{baseUrl}', serverVar: 'baseUrl', path: '/users/{id}/posts/{postId}', pathParams: ['id', 'postId'] });
    expect(splitUrl('https://api.test/v1/ping')).toMatchObject({ server: 'https://api.test', path: '/v1/ping' });
    expect(splitUrl('/relative')).toMatchObject({ server: null, path: '/relative' });
  });
});

describe('toOpenApi', () => {
  const { doc, skipped, operations } = toOpenApi(col);
  const paths = doc.paths as Record<string, Record<string, Record<string, unknown>>>;

  it('builds paths, parameters, bodies, responses and tags', () => {
    expect(operations).toBe(3);
    expect(skipped).toEqual(['Get user again']); // same GET /users/{id}
    const get = paths['/users/{id}'].get;
    expect(get).toMatchObject({ operationId: 'getUser', summary: 'Get user', tags: ['Users'] });
    expect(get.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'expand', in: 'query', schema: { type: 'string' }, example: 'posts' },
      { name: 'X-Trace', in: 'header', schema: { type: 'string' }, example: 'abc' },
    ]);
    expect(get.responses).toEqual({ '200': { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } }, example: { id: 1, name: 'Ada' } } } } });
    expect((paths['/users'].post.requestBody as { content: Record<string, { example: unknown }> }).content['application/json'].example).toEqual({ name: 'Ada', age: 3 });
    expect(doc.tags).toEqual([{ name: 'Users', description: 'People' }]);
    expect(doc.info).toEqual({ title: 'Shop', version: '1.0.0', description: 'Shop API' });
  });

  it('maps servers and auth without any secrets', () => {
    expect(doc.servers).toEqual([{ url: '{baseUrl}', variables: { baseUrl: { default: 'https://shop.test' } } }, { url: 'https://status.test' }]);
    expect(doc.security).toEqual([{ bearerAuth: [] }]);
    expect(paths['/users'].post.security).toEqual([{ apiKey_X_Key: [] }]);
    expect(paths['/health'].get.security).toEqual([]);
    expect((doc.components as { securitySchemes: unknown }).securitySchemes).toEqual({ bearerAuth: { type: 'http', scheme: 'bearer' }, apiKey_X_Key: { type: 'apiKey', in: 'header', name: 'X-Key' } });
    expect(JSON.stringify(doc)).not.toMatch(/SECRET|Bearer x/);
  });

  it('imports back with the same operations', () => {
    const back = fromOpenApi(doc);
    const names = JSON.stringify(back.items);
    expect(names).toContain('Get user');
    expect(names).toContain('Create user');
    expect(names).toContain('Health');
  });
});
