import { isPlainObject } from './pointer'
import type { JsonSchema, SchemaSet } from './schema-set'
import type { FixOption } from './types'

/**
 * Blank values that match a schema node, used to offer fixes:
 * "add this missing field", "replace this with a blank address".
 */

const MAX_DEPTH = 6
const MAX_OPTIONS = 6
/** Most "keeps your values" options offered for one value */
const MAX_KEEP = 3

const refName = (ref: unknown) =>
  typeof ref === 'string' && ref.startsWith('#/definitions/')
    ? decodeURIComponent(ref.slice('#/definitions/'.length))
    : undefined

/** Follow local `#/definitions/…` references */
export const deref = (root: JsonSchema, node: unknown): JsonSchema | undefined => {
  let cur = isPlainObject(node) ? (node as JsonSchema) : undefined
  for (let i = 0; cur && typeof cur.$ref === 'string' && i < 20; i++) {
    const name = refName(cur.$ref)
    const next: unknown = name ? root.definitions?.[name] : undefined
    cur = isPlainObject(next) ? (next as JsonSchema) : undefined
  }
  return cur
}

/** One concrete alternative of a (possibly nested) union */
export interface Branch {
  /** The resolved schema of the alternative */
  node: JsonSchema
  /** The definition it came from, if any */
  name?: string
}

const alternatives = (n: JsonSchema): unknown[] | undefined => {
  const alts: unknown = n.anyOf ?? n.oneOf
  return Array.isArray(alts) && alts.length > 0 ? alts : undefined
}

/** All alternatives of a node, looking through $ref and nested anyOf */
export const flattenBranches = (root: JsonSchema, node: unknown, depth = 0): Branch[] => {
  const n = deref(root, node)
  if (!n) return []
  const name = isPlainObject(node) ? refName(node.$ref) : undefined
  const alts = alternatives(n)
  if (alts && depth < 4) {
    return alts.flatMap((b) => flattenBranches(root, b, depth + 1))
  }
  return [{ node: n, name }]
}

const isObjectSchema = (n: JsonSchema) => n.type === 'object' || (n.type === undefined && isPlainObject(n.properties))

/** Does any alternative describe an object? */
export const describesObject = (root: JsonSchema, node: unknown) =>
  flattenBranches(root, node).some((b) => isObjectSchema(b.node))

/** How well an object alternative fits some data: matching consts and the share of keys it allows */
export const branchFit = (root: JsonSchema, branch: JsonSchema, data: unknown) => {
  let match = 0
  let mismatch = 0
  let allowed = 0
  if (!isPlainObject(data)) return { match, mismatch, fraction: 0 }
  const props: Record<string, unknown> = isPlainObject(branch.properties) ? branch.properties : {}
  for (const [k, p] of Object.entries(props)) {
    const c: unknown = deref(root, p)?.const
    if (c === undefined || !(k in data)) continue
    if (data[k] === c) match++
    else mismatch++
  }
  const keys = Object.keys(data)
  for (const k of keys) if (k in props || (branch.additionalProperties !== false && !isPlainObject(branch.properties))) allowed++
  return { match, mismatch, fraction: keys.length ? allowed / keys.length : 0 }
}

/** Higher is better */
export const fitScore = (root: JsonSchema, branch: JsonSchema, data: unknown) => {
  const f = branchFit(root, branch, data)
  return (f.match - f.mismatch) * 100 + f.fraction * 10
}

const FORMAT_PLACEHOLDER: Record<string, string> = {
  date: 'YYYY-MM-DD',
  'date-time': '2024-01-31T00:00:00Z',
  'iso-date-time': '2024-01-31T00:00:00Z',
  uri: 'https://',
  url: 'https://'
}

/** A blank value for a schema node (required properties only) */
export const blank = (root: JsonSchema, node: unknown, depth = 0, budget = { calls: 0 }): unknown => {
  if (++budget.calls > 2000) return null
  const n = deref(root, node)
  if (!n) return null
  if (n.const !== undefined) return n.const
  if (Array.isArray(n.enum) && n.enum.length > 0) return n.enum[0]
  const alts = alternatives(n)
  if (alts) return blank(root, alts[0], depth, budget)
  if (Array.isArray(n.allOf) && n.allOf.length > 0) return blank(root, n.allOf[0], depth, budget)
  const types: unknown[] = Array.isArray(n.type) ? n.type : [n.type]
  const type =
    types.find((t) => t !== 'null' && t !== undefined) ??
    (isPlainObject(n.properties) ? 'object' : n.items ? 'array' : types[0])
  switch (type) {
    case 'object': {
      const out: Record<string, unknown> = {}
      if (depth >= MAX_DEPTH) return out
      const props: Record<string, unknown> = isPlainObject(n.properties) ? n.properties : {}
      const required: unknown[] = Array.isArray(n.required) ? n.required : []
      for (const k of required) if (typeof k === 'string') out[k] = blank(root, props[k] ?? {}, depth + 1, budget)
      return out
    }
    case 'array': {
      const min = typeof n.minItems === 'number' ? n.minItems : 0
      if (min < 1 || depth >= MAX_DEPTH) return []
      const items: unknown = n.items ?? {}
      return Array.from({ length: Math.min(min, 4) }, (_, i) =>
        blank(root, Array.isArray(items) ? (items[i] ?? items[0]) : items, depth + 1, budget)
      )
    }
    case 'string':
      return FORMAT_PLACEHOLDER[String(n.format)] ?? ''
    case 'number':
    case 'integer':
      return typeof n.minimum === 'number' && n.minimum > 0 ? n.minimum : 0
    case 'boolean':
      return false
    default:
      return null
  }
}

/**
 * The user's value reshaped to fit a schema node: keys the schema allows are kept
 * (recursively), keys it doesn't are dropped, missing required keys are added blank.
 */
export const keepValues = (root: JsonSchema, node: unknown, data: unknown, depth = 0): unknown => {
  const n = deref(root, node)
  if (!n || depth > MAX_DEPTH) return data
  if (alternatives(n)) {
    const best = bestBranch(root, flattenBranches(root, n), data)
    return best ? keepValues(root, best.node, data, depth + 1) : data
  }
  if (isPlainObject(data) && isObjectSchema(n)) {
    const props: Record<string, unknown> = isPlainObject(n.properties) ? n.properties : {}
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(data)) {
      const c: unknown = k in props ? deref(root, props[k])?.const : undefined
      if (c !== undefined) out[k] = c
      else if (k in props) out[k] = keepValues(root, props[k], v, depth + 1)
      else if (n.additionalProperties !== false && !isPlainObject(n.properties)) out[k] = v
    }
    const required: unknown[] = Array.isArray(n.required) ? n.required : []
    for (const k of required) {
      if (typeof k === 'string' && !(k in out)) out[k] = blank(root, props[k] ?? {}, depth + 1)
    }
    return out
  }
  if (Array.isArray(data) && isPlainObject(n.items)) return data.map((v) => keepValues(root, n.items, v, depth + 1))
  return data
}

const bestBranch = (root: JsonSchema, branches: Branch[], data: unknown) =>
  [...branches].sort((a, b) => fitScore(root, b.node, data) - fitScore(root, a.node, data))[0]

const discriminatingConst = (root: JsonSchema, n: JsonSchema) => {
  for (const p of Object.values(isPlainObject(n.properties) ? n.properties : {})) {
    const c: unknown = deref(root, p)?.const
    if (typeof c === 'string') return c
  }
  return undefined
}

/** Definition name, else discriminating const, else (in a union) title, else the field name */
const branchLabel = (root: JsonSchema, b: Branch, fallback: string | undefined, inUnion: boolean) => {
  if (b.node.type === 'null') return 'null'
  const name = b.name?.replace(/<.*>$/, '')
  const title = typeof b.node.title === 'string' ? (b.node.title as string) : undefined
  return name ?? discriminatingConst(root, b.node) ?? (inUnion ? title : undefined) ?? fallback ?? title ?? 'value'
}

const uniqueLabels = (options: FixOption[]) => {
  const seen = new Map<string, number>()
  return options.map((o) => {
    const n = (seen.get(o.label) ?? 0) + 1
    seen.set(o.label, n)
    return n > 1 ? { ...o, label: `${o.label} (${n})` } : o
  })
}

/** Alternatives to offer: all leaves if few, otherwise the top-level ones */
const offered = (root: JsonSchema, node: unknown): Branch[] => {
  const leaves = flattenBranches(root, node)
  if (leaves.length <= MAX_OPTIONS) return leaves
  const n = deref(root, node)
  const top = n ? alternatives(n) : undefined
  if (!top) return leaves.slice(0, MAX_OPTIONS)
  return top.slice(0, MAX_OPTIONS).flatMap((b) => {
    const r = deref(root, b)
    return r ? [{ node: r, name: isPlainObject(b) ? refName(b.$ref) : undefined }] : []
  })
}

/** One blank option per alternative of a node */
export const optionsFor = (root: JsonSchema, node: unknown, fallback?: string): FixOption[] => {
  const branches = offered(root, node)
  return uniqueLabels(
    branches.map((b) => ({ label: `Blank ${branchLabel(root, b, fallback, branches.length > 1)}`, value: blank(root, b.node) }))
  )
}

/**
 * Options to replace an existing value: first, per likely alternative, the value
 * reshaped to fit while keeping what it can; then blank alternatives, best fit first.
 */
export const replaceOptions = (root: JsonSchema, node: unknown, data: unknown, fallback?: string): FixOption[] => {
  const leaves = flattenBranches(root, node)
  const ranked = [...leaves].sort((a, b) => fitScore(root, b.node, data) - fitScore(root, a.node, data))
  const label = (b: Branch) => branchLabel(root, b, fallback, leaves.length > 1)
  const consts = (b: Branch) => {
    const f = branchFit(root, b.node, data)
    return f.match - f.mismatch
  }
  const topConsts = ranked[0] ? consts(ranked[0]) : 0
  const keep: FixOption[] = isPlainObject(data)
    ? ranked
        .filter((b) => isObjectSchema(b.node) && consts(b) === topConsts && branchFit(root, b.node, data).fraction > 0)
        .slice(0, MAX_KEEP)
        .map((b) => ({ label: `Blank ${label(b)} (keeps your values)`, value: keepValues(root, b.node, data) }))
    : []
  const blanks = ranked.slice(0, MAX_OPTIONS).map((b) => ({ label: `Blank ${label(b)}`, value: blank(root, b.node) }))
  return uniqueLabels([...keep, ...blanks])
}

/** A blank JSON value matching the schema node at `pointer` in `root` */
export const skeleton = (set: SchemaSet, root: string, pointer: string): unknown => {
  const r = set.rootSchema(root)
  return r ? blank(r, set.nodeAt(root, pointer)) : null
}

/** One option per anyOf alternative of the schema node at `pointer` in `root` */
export const skeletonOptions = (set: SchemaSet, root: string, pointer: string): FixOption[] => {
  const r = set.rootSchema(root)
  return r ? optionsFor(r, set.nodeAt(root, pointer)) : []
}
