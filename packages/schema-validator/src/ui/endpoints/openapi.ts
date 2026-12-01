/**
 * Turns an OpenAPI 3.x document (the upstream digital-planning-data-schemas
 * openapi.json) into a plain list of endpoints for the Endpoints tab.
 * Pure: no fetching, no React. Only what the page shows is extracted; whole
 * schemas are never rendered, only their names.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Json = any

export interface ParamInfo {
  name: string
  in: 'path' | 'query' | 'header' | 'cookie'
  type: string
  required: boolean
  default?: string
  /** Allowed values (enum or const) */
  values?: string[]
  description?: string
  example?: string
  /** Used in the path template but not declared in the document */
  undeclared?: boolean
}

export interface ResponseInfo {
  status: string
  description: string
  /** Schema name from the $ref (e.g. "public.applications.all.response"), or a short type if inline */
  schema?: string
}

export interface Operation {
  method: string
  path: string
  summary?: string
  description?: string
  operationId?: string
  tags: string[]
  pathParams: ParamInfo[]
  queryParams: ParamInfo[]
  headers: ParamInfo[]
  /** Schema name of the request body, if any */
  requestBody?: string
  responses: ResponseInfo[]
}

export interface Group {
  /** e.g. "Applications" */
  resource: string
  operations: Operation[]
}

export interface EndpointList {
  public: Group[]
  private: Group[]
  /** Paths outside /api/@next (implementation-specific, e.g. BOPS handlers) */
  other: Operation[]
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head', 'trace']
const NEXT = '/api/@next/'
const PUBLIC = '/api/@next/public/'

const RESOURCE_LABEL: Record<string, string> = {
  applications: 'Applications',
  documents: 'Documents',
  publicComments: 'Public comments',
  specialistComments: 'Specialist comments'
}
const RESOURCE_ORDER = Object.values(RESOURCE_LABEL)

const decode = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~')

/** Follow a local "#/..." reference; returns undefined if it can't be resolved */
export const resolvePointer = (doc: Json, ref: string): Json => {
  if (!ref.startsWith('#')) return undefined
  let node: Json = doc
  for (const seg of ref.slice(1).split('/').filter(Boolean).map(decode)) {
    if (node === null || typeof node !== 'object') return undefined
    node = node[seg]
  }
  return node
}

/** Resolve chained $refs (with a guard against cycles) */
export const deref = (doc: Json, node: Json): Json => {
  let current = node
  for (let i = 0; i < 20 && current && typeof current === 'object' && typeof current.$ref === 'string'; i++) {
    current = resolvePointer(doc, current.$ref)
  }
  return current
}

const refName = (ref: string) => decode(ref.split('/').pop() ?? ref)

const str = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v))

/** A short, human type for a schema: "string", "number", "array of string", a $ref name… */
export const typeOf = (doc: Json, schema: Json): string => {
  if (!schema || typeof schema !== 'object') return 'any'
  if (typeof schema.$ref === 'string') return refName(schema.$ref)
  if (Array.isArray(schema.type)) return schema.type.join(' | ')
  if (schema.type === 'array') return `array of ${typeOf(doc, schema.items)}`
  if (typeof schema.type === 'string') return schema.format ? `${schema.type} (${schema.format})` : schema.type
  for (const k of ['anyOf', 'oneOf']) {
    if (Array.isArray(schema[k])) return [...new Set(schema[k].map((s: Json) => typeOf(doc, s)))].join(' | ')
  }
  if (schema.const !== undefined) return typeof schema.const
  if (Array.isArray(schema.enum)) return 'enum'
  return 'any'
}

/** Allowed values from enum / const (also inside anyOf/oneOf of consts) */
const valuesOf = (doc: Json, raw: Json): string[] | undefined => {
  const schema = deref(doc, raw)
  if (!schema || typeof schema !== 'object') return undefined
  if (Array.isArray(schema.enum)) return schema.enum.map(str)
  if (schema.const !== undefined) return [str(schema.const)]
  if (schema.type === 'array') return valuesOf(doc, schema.items)
  for (const k of ['anyOf', 'oneOf']) {
    if (Array.isArray(schema[k])) {
      const all: (string[] | undefined)[] = schema[k].map((s: Json) => valuesOf(doc, s))
      if (all.length && all.every((v) => v !== undefined)) return all.flatMap((v) => v ?? [])
    }
  }
  return undefined
}

const paramInfo = (doc: Json, raw: Json): ParamInfo | undefined => {
  const p = deref(doc, raw)
  if (!p || typeof p !== 'object' || typeof p.name !== 'string') return undefined
  const schema = deref(doc, p.schema) ?? {}
  const example = p.example ?? (Array.isArray(schema.examples) ? schema.examples[0] : schema.example)
  const info: ParamInfo = {
    name: p.name,
    in: p.in,
    type: typeOf(doc, p.schema),
    required: Boolean(p.required) || p.in === 'path'
  }
  if (schema.default !== undefined) info.default = str(schema.default)
  const values = valuesOf(doc, p.schema)
  if (values) info.values = values
  const description = p.description ?? schema.description
  if (typeof description === 'string' && description) info.description = description
  if (example !== undefined) info.example = str(example)
  return info
}

/** Schema name for a content map ({ "application/json": { schema } }); prefers JSON */
const contentSchema = (doc: Json, content: Json): string | undefined => {
  if (!content || typeof content !== 'object') return undefined
  const media = content['application/json'] ?? Object.values(content)[0]
  const schema = media?.schema
  if (!schema) return undefined
  if (typeof schema.$ref === 'string') return refName(schema.$ref)
  if (typeof schema.title === 'string') return schema.title
  return typeOf(doc, schema)
}

const toOperation = (doc: Json, path: string, method: string, op: Json, shared: Json[]): Operation => {
  // Path-level parameters apply unless the operation redefines them (same name + location)
  const params = new Map<string, ParamInfo>()
  for (const raw of [...shared, ...(Array.isArray(op.parameters) ? op.parameters : [])]) {
    const p = paramInfo(doc, raw)
    if (p) params.set(`${p.in}:${p.name}`, p)
  }
  const all = [...params.values()]
  const pathParams = all.filter((p) => p.in === 'path')
  for (const m of path.matchAll(/\{([^}]+)\}/g)) {
    const name = m[1] ?? ''
    if (!pathParams.some((p) => p.name === name)) pathParams.push({ name, in: 'path', type: 'string', required: true, undeclared: true })
  }
  const body = deref(doc, op.requestBody)
  const responses = Object.entries(op.responses ?? {}).map(([status, raw]): ResponseInfo => {
    const r = deref(doc, raw) ?? {}
    const schema = contentSchema(doc, r.content)
    return { status, description: typeof r.description === 'string' ? r.description : '', ...(schema ? { schema } : {}) }
  })
  const result: Operation = {
    method: method.toUpperCase(),
    path,
    tags: Array.isArray(op.tags) ? op.tags : [],
    pathParams,
    queryParams: all.filter((p) => p.in === 'query'),
    headers: all.filter((p) => p.in === 'header'),
    responses
  }
  if (typeof op.summary === 'string') result.summary = op.summary
  if (typeof op.description === 'string') result.description = op.description
  if (typeof op.operationId === 'string') result.operationId = op.operationId
  const requestBody = body ? contentSchema(doc, body.content) : undefined
  if (requestBody) result.requestBody = requestBody
  return result
}

/** Every operation in the document, in file order */
export const listOperations = (doc: Json): Operation[] =>
  Object.entries(doc?.paths ?? {}).flatMap(([path, rawItem]) => {
    const item = deref(doc, rawItem) ?? {}
    const shared = Array.isArray(item.parameters) ? item.parameters : []
    return METHODS.filter((m) => item[m]).map((m) => toOperation(doc, path, m, item[m], shared))
  })

/** "Applications", "Documents"… from the path (the segment after /applications/{id}/) */
export const resourceOf = (path: string): string => {
  const segs = path.split('/').filter(Boolean)
  const i = segs.indexOf('applications')
  const key = i >= 0 && segs[i + 2] ? (segs[i + 2] ?? '') : i >= 0 ? 'applications' : (segs[segs.length - 1] ?? path)
  return RESOURCE_LABEL[key] ?? key
}

const group = (ops: Operation[]): Group[] => {
  const groups = new Map<string, Operation[]>()
  for (const op of ops) {
    const r = resourceOf(op.path)
    groups.set(r, [...(groups.get(r) ?? []), op])
  }
  const rank = (r: string) => (RESOURCE_ORDER.includes(r) ? RESOURCE_ORDER.indexOf(r) : RESOURCE_ORDER.length)
  return [...groups.entries()]
    .map(([resource, operations]) => ({ resource, operations }))
    .sort((a, b) => rank(a.resource) - rank(b.resource) || a.resource.localeCompare(b.resource))
}

/**
 * Split the document's operations: /api/@next/public/… is public, the rest of
 * /api/@next/… is private (internal), anything else is implementation-specific.
 */
export const listEndpoints = (doc: Json): EndpointList => {
  const ops = listOperations(doc)
  return {
    public: group(ops.filter((o) => o.path.startsWith(PUBLIC))),
    private: group(ops.filter((o) => o.path.startsWith(NEXT) && !o.path.startsWith(PUBLIC))),
    other: ops.filter((o) => !o.path.startsWith(NEXT))
  }
}

/** Title and version from info */
export const docInfo = (doc: Json): { title: string; version: string } => ({
  title: typeof doc?.info?.title === 'string' ? doc.info.title : 'OpenAPI',
  version: typeof doc?.info?.version === 'string' ? doc.info.version : 'unknown'
})

/** All "$ref" strings under a node */
const refsIn = (node: Json, out: Set<string> = new Set()): Set<string> => {
  if (Array.isArray(node)) node.forEach((n) => refsIn(n, out))
  else if (node && typeof node === 'object') {
    if (typeof node.$ref === 'string') out.add(node.$ref)
    Object.values(node).forEach((n) => refsIn(n, out))
  }
  return out
}

/**
 * A small copy of the document for the browser. The upstream file is ~24 MB because
 * every response schema inlines whole applications; the page only shows schema
 * NAMES. So paths and non-schema components are kept as they are, schemas that
 * parameters use are kept (with whatever they reference), and every other schema
 * becomes a stub. listEndpoints gives the same result for both (tested).
 */
export const slimOpenApi = (doc: Json): Json => {
  const schemas: Record<string, Json> = doc?.components?.schemas ?? {}
  const keep = new Set<string>()
  // Seeds: refs inside parameter definitions (inline or under components.parameters)
  const paramNodes: Json[] = [doc?.components?.parameters ?? {}]
  for (const item of Object.values(doc?.paths ?? {}) as Json[]) {
    paramNodes.push(item?.parameters ?? [])
    for (const m of METHODS) if (item?.[m]) paramNodes.push(item[m].parameters ?? [])
  }
  const queue = [...refsIn(paramNodes)]
  while (queue.length) {
    const ref = queue.pop() ?? ''
    const m = /^#\/components\/schemas\/(.+)$/.exec(ref)
    const name = m?.[1] ? decode(m[1]) : undefined
    if (name === undefined || keep.has(name) || !(name in schemas)) continue
    keep.add(name)
    queue.push(...refsIn(schemas[name]))
  }
  const slimSchemas = Object.fromEntries(
    Object.entries(schemas).map(([name, s]) => {
      if (keep.has(name)) return [name, s]
      const stub: Json = { 'x-omitted': 'Schema body omitted from this copy; see the upstream openapi.json' }
      if (s && typeof s === 'object' && typeof s.type === 'string') stub.type = s.type
      if (s && typeof s === 'object' && typeof s.title === 'string') stub.title = s.title
      return [name, stub]
    })
  )
  return { ...doc, components: { ...(doc?.components ?? {}), schemas: slimSchemas } }
}
