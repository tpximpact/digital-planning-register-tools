import type { BlockId } from '../types'

/**
 * A1 · Endpoints. The endpoint contract as plain data.
 *
 * STOPGAP: this is transcribed from
 * packages/odp-schemas/src/types/schemas/postSubmissionApplication/implementation/Endpoints.ts
 * because the endpoint contract does not exist upstream yet (schema-plan.md §1.4).
 * When it moves to the ODP repo, this file should be generated from there.
 *
 * Only GET endpoints are listed: the checker never writes to an LPA's API.
 */

export type Audience = 'public' | 'private'

export interface QueryParamSpec {
  name: string
  kind: 'page' | 'resultsPerPage' | 'sortBy' | 'orderBy' | 'search' | 'filter' | 'dateFrom' | 'dateTo'
  /** Allowed values, if fixed */
  values?: string[]
  /** Allowed values come from this upstream definition (e.g. PublicCommentSentiment) */
  valuesFrom?: string
}

export interface EndpointSpec {
  id: string
  label: string
  block: BlockId
  kind: 'list' | 'item'
  /** Path under the prefix (default /api/@next), with {placeholders}. The public variant adds /public. */
  path: string
  query: QueryParamSpec[]
}

const paging: QueryParamSpec[] = [
  { name: 'page', kind: 'page' },
  { name: 'resultsPerPage', kind: 'resultsPerPage' }
]
const order: QueryParamSpec = { name: 'orderBy', kind: 'orderBy', values: ['asc', 'desc'] }

export const ENDPOINTS: EndpointSpec[] = [
  {
    id: 'applications',
    label: 'Applications',
    block: 'application',
    kind: 'list',
    path: '/applications',
    query: [
      ...paging,
      { name: 'query', kind: 'search' },
      { name: 'sortBy', kind: 'sortBy', values: ['publishedAt', 'receivedAt'] },
      order,
      { name: 'reference', kind: 'filter' }
    ]
  },
  { id: 'application', label: 'Application', block: 'application', kind: 'item', path: '/applications/{applicationId}', query: [] },
  {
    id: 'documents',
    label: 'Documents',
    block: 'documents',
    kind: 'list',
    path: '/applications/{applicationId}/documents',
    query: [
      ...paging,
      { name: 'sortBy', kind: 'sortBy', values: ['publishedAt', 'name'] },
      order,
      { name: 'name', kind: 'search' },
      { name: 'type', kind: 'filter' },
      { name: 'publishedAtFrom', kind: 'dateFrom' },
      { name: 'publishedAtTo', kind: 'dateTo' }
    ]
  },
  { id: 'document', label: 'Document', block: 'documents', kind: 'item', path: '/applications/{applicationId}/documents/{documentId}', query: [] },
  {
    id: 'publicComments',
    label: 'Public comments',
    block: 'publicComments',
    kind: 'list',
    path: '/applications/{applicationId}/publicComments',
    query: [
      ...paging,
      { name: 'query', kind: 'search' },
      { name: 'sentiment', kind: 'filter', valuesFrom: 'PublicCommentSentiment' },
      { name: 'topic', kind: 'filter', valuesFrom: 'PublicCommentTopic' },
      { name: 'publishedAtFrom', kind: 'dateFrom' },
      { name: 'publishedAtTo', kind: 'dateTo' },
      { name: 'sortBy', kind: 'sortBy', values: ['publishedAt'] },
      order
    ]
  },
  { id: 'publicComment', label: 'Public comment', block: 'publicComments', kind: 'item', path: '/applications/{applicationId}/publicComments/{publicCommentId}', query: [] },
  {
    id: 'specialistComments',
    label: 'Specialist comments',
    block: 'specialistComments',
    kind: 'list',
    path: '/applications/{applicationId}/specialistComments',
    query: [
      ...paging,
      { name: 'query', kind: 'search' },
      { name: 'sentiment', kind: 'filter', valuesFrom: 'SpecialistCommentSentiment' },
      { name: 'publishedAtFrom', kind: 'dateFrom' },
      { name: 'publishedAtTo', kind: 'dateTo' },
      { name: 'sortBy', kind: 'sortBy', values: ['publishedAt'] },
      order
    ]
  },
  { id: 'specialist', label: 'Specialist', block: 'specialistComments', kind: 'item', path: '/applications/{applicationId}/specialistComments/{specialistId}', query: [] }
]

/**
 * Where the endpoints live. The standard paths (/api/@next and /api/@next/public) are highly
 * recommended, since tools such as the DPR expect them, but an API may use others.
 */
export interface PathOptions {
  /** Before every endpoint path. Default /api/@next */
  prefix?: string
  /** Added after the prefix for the public API. Default /public (may be empty) */
  publicSegment?: string
}

export const DEFAULT_PATHS: Required<PathOptions> = { prefix: '/api/@next', publicSegment: '/public' }

/** "api/v1/" → "/api/v1"; "" and "/" → "" */
const segment = (s: string) => {
  const t = s.trim().replace(/\/+$/, '')
  return t === '' ? '' : t.startsWith('/') ? t : `/${t}`
}

export const fullPath = (spec: EndpointSpec, audience: Audience, paths: PathOptions = {}) => {
  const prefix = segment(paths.prefix ?? DEFAULT_PATHS.prefix)
  const pub = segment(paths.publicSegment ?? DEFAULT_PATHS.publicSegment)
  return `${prefix}${audience === 'public' ? pub : ''}${spec.path}`
}

/** Are these the standard ODP paths? */
export const isStandardPaths = (paths: PathOptions = {}) =>
  segment(paths.prefix ?? DEFAULT_PATHS.prefix) === DEFAULT_PATHS.prefix && segment(paths.publicSegment ?? DEFAULT_PATHS.publicSegment) === DEFAULT_PATHS.publicSegment

export type EndpointId =
  | 'applications'
  | 'application'
  | 'documents'
  | 'document'
  | 'publicComments'
  | 'publicComment'
  | 'specialistComments'
  | 'specialist'

export const ENDPOINT = Object.fromEntries(ENDPOINTS.map((e) => [e.id, e])) as Record<EndpointId, EndpointSpec>
