import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENDPOINTS, fullPath } from '../../../core/endpoints/manifest'
import { listEndpoints, listOperations, resourceOf, slimOpenApi, type Json, type Operation } from '../openapi'

const vendor = join(import.meta.dir, '../../../../vendor')
// Only the slim copy is committed: the upstream file is ~24 MB (schemas inline whole applications)
const slim: Json = JSON.parse(readFileSync(join(vendor, 'openapi.slim.json'), 'utf8'))
const list = listEndpoints(slim)
const flat = (groups: { operations: Operation[] }[]) => groups.flatMap((g) => g.operations)
const find = (ops: Operation[], method: string, path: string) => {
  const op = ops.find((o) => o.method === method && o.path === path)
  if (!op) throw new Error(`${method} ${path} not found`)
  return op
}

describe('listEndpoints (vendored openapi.json)', () => {
  it('splits public, private and other routes', () => {
    const pub = flat(list.public)
    const priv = flat(list.private)
    expect(pub).toHaveLength(8)
    expect(pub.every((o) => o.method === 'GET' && o.path.startsWith('/api/@next/public/'))).toBe(true)
    expect(priv.filter((o) => o.method === 'GET')).toHaveLength(8)
    expect(priv).toHaveLength(9)
    expect(priv.filter((o) => o.method !== 'GET').map((o) => `${o.method} ${o.path}`)).toEqual(['POST /api/@next/applications/{applicationId}/publicComments'])
    expect(priv.some((o) => o.path.startsWith('/api/@next/public/'))).toBe(false)
    expect(list.other.length).toBeGreaterThan(0)
    expect(list.other.every((o) => o.path.startsWith('/api/handlers/bops/'))).toBe(true)
    expect(pub.length + priv.length + list.other.length).toBe(listOperations(slim).length)
  })

  it('groups by resource in a fixed order', () => {
    const order = ['Applications', 'Documents', 'Public comments', 'Specialist comments']
    expect(list.public.map((g) => g.resource)).toEqual(order)
    expect(list.private.map((g) => g.resource)).toEqual(order)
    expect(resourceOf('/api/@next/public/applications/{applicationId}')).toBe('Applications')
    expect(resourceOf('/api/@next/applications/{applicationId}/documents/{documentId}')).toBe('Documents')
  })

  it('lists the filters of public applications', () => {
    const op = find(flat(list.public), 'GET', '/api/@next/public/applications')
    expect(op.queryParams.map((p) => p.name)).toEqual(['page', 'resultsPerPage', 'query', 'sortBy', 'orderBy', 'reference'])
    const page = op.queryParams.find((p) => p.name === 'page')
    expect(page?.default).toBe('1')
    expect(page?.type).toBe('number')
    expect(op.queryParams.find((p) => p.name === 'orderBy')?.values).toEqual(['asc', 'desc'])
    expect(op.headers.map((h) => h.name)).toEqual(['x-client', 'x-service'])
    expect(op.headers.every((h) => h.required)).toBe(true)
    expect(op.responses.map((r) => r.status)).toEqual(['200', '400', '404', '422', '500'])
    expect(op.responses[0]?.schema).toBe('public.applications.all.response')
  })

  it('reads enums, consts, path parameters and request bodies', () => {
    const comments = find(flat(list.public), 'GET', '/api/@next/public/applications/{applicationId}/publicComments')
    expect(comments.queryParams.find((p) => p.name === 'sentiment')?.values).toEqual(['objection', 'neutral', 'supportive'])
    expect(comments.queryParams.find((p) => p.name === 'sortBy')?.values).toEqual(['publishedAt'])
    expect(comments.pathParams.map((p) => p.name)).toEqual(['applicationId'])
    const post = find(flat(list.private), 'POST', '/api/@next/applications/{applicationId}/publicComments')
    expect(post.requestBody).toBe('publicComments.submit.body')
    // Upstream forgets to declare publicCommentId here; the path template still shows it
    const one = find(flat(list.private), 'GET', '/api/@next/applications/{applicationId}/publicComments/{publicCommentId}')
    expect(one.pathParams.find((p) => p.name === 'publicCommentId')?.undeclared).toBe(true)
  })

  it('resolves $ref parameters and path-level parameters', () => {
    const tiny: Json = {
      paths: {
        '/api/@next/public/applications/{applicationId}/documents': {
          parameters: [{ $ref: '#/components/parameters/id' }],
          get: { parameters: [{ $ref: '#/components/parameters/kind' }], responses: { '200': { $ref: '#/components/responses/ok' } } }
        }
      },
      components: {
        parameters: {
          id: { name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } },
          kind: { name: 'type', in: 'query', schema: { $ref: '#/components/schemas/Kind' } }
        },
        responses: { ok: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Docs' } } } } },
        schemas: { Kind: { type: 'string', enum: ['a', 'b'] }, Docs: { type: 'object' } }
      }
    }
    const [op] = flat(listEndpoints(tiny).public)
    expect(op?.pathParams[0]?.name).toBe('applicationId')
    expect(op?.queryParams[0]).toMatchObject({ name: 'type', type: 'Kind', values: ['a', 'b'], required: false })
    expect(op?.responses[0]).toEqual({ status: '200', description: 'OK', schema: 'Docs' })
  })
})

describe('openapi.slim.json', () => {
  it('is already slim (slimming it again changes nothing)', () => {
    expect(slimOpenApi(slim)).toEqual(slim)
  })
})

describe('endpoint checker manifest vs openapi.json', () => {
  // Bridge until the manifest is generated from openapi.json: fail when they drift apart
  it('has the same /api/@next GET paths', () => {
    const fromDoc = [...flat(list.public), ...flat(list.private)].filter((o) => o.method === 'GET').map((o) => o.path)
    const fromManifest = ENDPOINTS.flatMap((e) => [fullPath(e, 'public'), fullPath(e, 'private')])
    expect([...fromManifest].sort()).toEqual([...fromDoc].sort())
  })
})
