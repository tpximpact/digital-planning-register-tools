import type { ErrorObject } from 'ajv'
import { getAt, isPlainObject, pointerSegments, taskOf } from './pointer'
import { escapePointer, type JsonSchema, type SchemaSet } from './schema-set'
import { branchFit, describesObject, flattenBranches, optionsFor, replaceOptions } from './skeleton'
import type { Fix } from './types'

/**
 * A schema error reduced to what a person needs: where, what, why.
 * Pointers are relative to whatever value was validated.
 */
export interface RawIssue {
  /** Where the problem is (for missing/extra keys: the key's own pointer) */
  pointer: string
  /** Closest existing node, for placing a marker */
  anchor: string
  key?: string
  keyword: string
  message: string
  /** Schema location, for the "why" */
  schemaPointer?: string
  /** The object this issue belongs to (see taskOf) */
  task: string
  fix?: Fix
}

/** Run `make`, but never let a failure to build a fix break validation */
const safe = <T>(make: () => T): T | undefined => {
  try {
    return make()
  } catch {
    return undefined
  }
}

const rootOf = (set: SchemaSet, node: unknown) => {
  const where = set.locate(node)
  return where ? set.rootSchema(where.root) : undefined
}

/** Fixes that replace a whole value, by instance path */
type ShapeFixes = Map<string, Fix>

/** Values too big to offer as a replacement (the whole application, say) */
const replaceable = (path: string, data: unknown) =>
  path !== '' && (safe(() => JSON.stringify(data).length) ?? Infinity) < 20000

const shapeFix = (set: SchemaSet, node: unknown, path: string, data: unknown): Fix | undefined =>
  safe(() => {
    const root = rootOf(set, node)
    if (!root || !replaceable(path, data) || !describesObject(root, node)) return undefined
    const options = replaceOptions(root, node, data, pointerSegments(path).pop())
    return options.length ? { kind: 'replaceValue', at: path, options } : undefined
  })

const prefixed = (prefix: string, e: ErrorObject): ErrorObject => ({
  ...e,
  instancePath: prefix + e.instancePath
})

const isUnder = (path: string, base: string) =>
  path === base || path.startsWith(base + '/')

/**
 * Validate `value` with `fn`, then make the errors readable:
 *  - for every failed `anyOf`, keep only the branch the data was most likely aiming at
 *    (by discriminator such as applicationType, otherwise fewest errors)
 *  - unions of simple values (enums, `string | null`) collapse into one message
 */
export const validateAndRefine = (
  set: SchemaSet,
  fn: (v: unknown) => boolean,
  value: unknown,
  errorsOf: () => ErrorObject[] | null | undefined
): RawIssue[] => {
  if (fn(value)) return []
  const errors = [...(errorsOf() ?? [])]
  const shapes: ShapeFixes = new Map()
  const refined = refine(set, errors, shapes)
  const issues = refined.map((e) => {
    const raw = toIssue(set, e)
    return { ...raw, task: taskOf(value, raw) }
  })
  // A plain object with keys that don't belong, or something that should be an object
  for (const e of refined) {
    if (shapes.has(e.instancePath)) continue
    const isObjectType = e.keyword === 'type' && (e.parentSchema as JsonSchema | undefined)?.type === 'object'
    if (e.keyword !== 'additionalProperties' && !isObjectType) continue
    const data = isObjectType ? e.data : getAt(value, e.instancePath).value
    const fix = shapeFix(set, e.parentSchema, e.instancePath, data)
    if (fix) shapes.set(e.instancePath, fix)
  }
  attachShapeFixes(issues, shapes)
  return issues
}

/**
 * Each replace-the-value fix goes on one issue of its object: preferably one that
 * belongs to that object and has no fix of its own. Inner objects choose first.
 */
const attachShapeFixes = (issues: RawIssue[], shapes: ShapeFixes) => {
  const byDepth = [...shapes.values()].sort((a, b) => b.at.split('/').length - a.at.split('/').length)
  for (const fix of byDepth) {
    // Only when the object itself has a problem without a fix of its own (not just missing keys)
    const target = issues.find((i) => i.task === fix.at && !i.fix)
    if (target) target.fix = fix
  }
}

const refine = (set: SchemaSet, errors: ErrorObject[], shapes: ShapeFixes, depth = 0): ErrorObject[] => {
  if (depth > 12) return errors
  // Outermost anyOf first: it owns everything beneath its instance path
  // (At the same path, Ajv reports a nested anyOf before the one around it: take the later first)
  const anyOfs = errors
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.keyword === 'anyOf')
    .sort((a, b) => a.e.instancePath.length - b.e.instancePath.length || b.i - a.i)
    .map(({ e }) => e)

  let result = errors
  for (const a of anyOfs) {
    if (!result.includes(a)) continue
    const base = a.instancePath
    const replacement = resolveAnyOf(set, a, shapes, depth)
    result = [
      ...result.filter((e) => !isUnder(e.instancePath, base) || e === a),
    ].flatMap((e) => (e === a ? replacement : [e]))
  }
  return dedupe(result)
}

const resolveAnyOf = (set: SchemaSet, a: ErrorObject, shapes: ShapeFixes, depth: number): ErrorObject[] => {
  const where = set.locate(a.parentSchema)
  const branches: JsonSchema[] = (a.parentSchema as JsonSchema | undefined)?.anyOf ?? []
  const rootSchema = where ? set.rootSchema(where.root) : undefined
  if (!where || !rootSchema || branches.length === 0) return [a]
  const resolve = (b: JsonSchema): JsonSchema => {
    if (typeof b.$ref === 'string' && b.$ref.startsWith('#/definitions/')) {
      return rootSchema.definitions?.[decodeURIComponent(b.$ref.slice(14))] ?? b
    }
    return b
  }
  const resolved = branches.map(resolve)
  const data = a.data

  // 1. Simple-value unions: one clear message
  const scalar = resolved.every(
    (b) => b.const !== undefined || b.enum || (b.type && b.type !== 'object' && b.type !== 'array' && !b.properties)
  )
  if (scalar) {
    const consts = resolved.flatMap((b) => (b.const !== undefined ? [b.const] : b.enum ?? []))
    const types = resolved.filter((b) => b.const === undefined && !b.enum).map((b) => b.type)
    // If a branch accepts the type but fails on e.g. format, show that branch's error
    if (consts.length === 0) {
      const sameType = resolved.findIndex((b) => b.type === jsonType(data))
      if (sameType >= 0) {
        const fn = set.validator(where.root, `${where.pointer}/anyOf/${sameType}`)
        fn(data)
        if (fn.errors?.length) return refine(set, fn.errors.map((e) => prefixed(a.instancePath, e)), shapes, depth + 1)
      }
    }
    return [
      {
        ...a,
        keyword: 'oneOfValues',
        params: { allowed: consts, types }
      }
    ]
  }

  // An object (or something that should be one) of the wrong shape: offer replacements
  if (!shapes.has(a.instancePath)) {
    const fix = shapeFix(set, a.parentSchema, a.instancePath, data)
    if (fix) shapes.set(a.instancePath, fix)
  }

  // 2. Discriminated unions (e.g. applicationType): pick the branch whose const matches
  let chosen = -1
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const keys = commonConstKeys(resolved)
    for (const key of keys) {
      const value = (data as Record<string, unknown>)[key]
      const i = resolved.findIndex((b) => b.properties?.[key]?.const === value)
      if (i >= 0) {
        chosen = i
        break
      }
    }
  }

  // 3. Otherwise: the branch with fewest errors, preferring matching JSON type
  const run = (i: number) => {
    const fn = set.validator(where.root, `${where.pointer}/anyOf/${i}`)
    return fn(data) ? [] : [...(fn.errors ?? [])]
  }
  let best: ErrorObject[] | undefined
  if (chosen >= 0) {
    best = run(chosen)
  } else {
    // Look through $ref and nested anyOf: how well does each branch's best alternative fit?
    const fits = branches.map((b) => {
      let best = { consts: 0, fraction: 0 }
      if (!isPlainObject(data)) return best
      flattenBranches(rootSchema, b).forEach((leaf, n) => {
        const f = branchFit(rootSchema, leaf.node, data)
        const consts = f.match - f.mismatch
        if (n === 0 || consts > best.consts || (consts === best.consts && f.fraction > best.fraction)) {
          best = { consts, fraction: f.fraction }
        }
      })
      return best
    })
    const topConsts = Math.max(...fits.map((f) => f.consts))
    let bestScore = Infinity
    resolved.forEach((b, i) => {
      if (b.type && typeof b.type === 'string' && b.type !== jsonType(data) && !(b.type === 'number' && jsonType(data) === 'integer')) return
      const fit = fits[i] ?? { consts: 0, fraction: 0 }
      // A branch whose consts match the data beats any branch whose consts don't
      if (topConsts > 0 && fit.consts < topConsts) return
      const errs = run(i)
      const score =
        errs.length + errs.filter((e) => e.keyword === 'const').length * 50 - fit.consts * 1000 - fit.fraction * 20
      if (score < bestScore) {
        bestScore = score
        best = errs
      }
    })
  }
  if (!best) return [{ ...a, keyword: 'type', params: { type: resolved.map((b) => b.type).filter(Boolean).join(' or ') } }]
  return refine(set, best.map((e) => prefixed(a.instancePath, e)), shapes, depth + 1)
}

const commonConstKeys = (branches: JsonSchema[]): string[] => {
  const first = branches[0]?.properties
  if (!first) return []
  return Object.keys(first).filter((k) =>
    branches.every((b) => b.properties?.[k]?.const !== undefined)
  )
}

const jsonType = (v: unknown) =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v

const dedupe = (errors: ErrorObject[]) => {
  const seen = new Set<string>()
  return errors.filter((e) => {
    const k = `${e.instancePath}|${e.keyword}|${JSON.stringify(e.params)}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// ---------------------------------------------------------------------------
// Plain-English messages
// ---------------------------------------------------------------------------

const FORMAT_HINT: Record<string, string> = {
  date: 'a date like 2024-02-19 (YYYY-MM-DD)',
  'date-time': 'a date and time like 2024-02-19T15:54:31.021Z (ISO 8601)',
  email: 'an email address',
  uri: 'a full web address starting https://',
  uuid: 'a UUID like 0d1f9ea3-5ad1-4b5b-9a3d-…',
  'iso-date-time': 'a date and time like 2024-02-19T15:54:31.021Z (ISO 8601)'
}

const article = (t: string) => (/^[aeiou]/i.test(t) ? `an ${t}` : `a ${t}`)
const describe = (v: unknown) => {
  const t = jsonType(v)
  if (t === 'string') return `the text ${JSON.stringify(v).slice(0, 40)}`
  if (t === 'number' || t === 'integer' || t === 'boolean') return `${t} ${String(v)}`
  return t === 'null' ? 'null' : article(t)
}
const list = (values: unknown[], max = 8) => {
  const shown = values.slice(0, max).map((v) => JSON.stringify(v))
  return values.length > max ? `${shown.join(', ')} … (${values.length} options)` : shown.join(', ')
}

/** Closest allowed key by edit distance, for "did you mean" */
export const closest = (word: string, options: string[]): string | undefined => {
  let best: string | undefined
  let bestD = Infinity
  for (const o of options) {
    const d = distance(word.toLowerCase(), o.toLowerCase())
    if (d < bestD) {
      bestD = d
      best = o
    }
  }
  return best !== undefined && bestD <= Math.max(2, Math.floor(word.length / 3)) ? best : undefined
}

const distance = (a: string, b: string) => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j] ?? 0
      row[j] = Math.min(tmp + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length] ?? Infinity
}

const insertFix = (set: SchemaSet, e: ErrorObject, key: string): Fix | undefined =>
  safe(() => {
    const node: unknown = (e.parentSchema as JsonSchema | undefined)?.properties?.[key]
    const root = rootOf(set, e.parentSchema)
    if (!root || !node) return undefined
    const options = optionsFor(root, node, key)
    return options.length ? { kind: 'insertKey', at: e.instancePath, key, options } : undefined
  })

const toIssue = (set: SchemaSet, e: ErrorObject): Omit<RawIssue, 'task'> => {
  const p = e.params as Record<string, unknown>
  const schemaPointer = set.locate(e.parentSchema)?.pointer
  const base = { anchor: e.instancePath, keyword: e.keyword, schemaPointer }
  switch (e.keyword) {
    case 'required': {
      const key = String(p.missingProperty)
      return {
        ...base,
        pointer: `${e.instancePath}/${escapePointer(key)}`,
        key,
        message: `Missing required field "${key}"`,
        fix: insertFix(set, e, key)
      }
    }
    case 'additionalProperties': {
      const key = String(p.additionalProperty)
      const allowed = Object.keys((e.parentSchema as JsonSchema)?.properties ?? {})
      const hint = closest(key, allowed)
      return {
        ...base,
        pointer: `${e.instancePath}/${escapePointer(key)}`,
        anchor: `${e.instancePath}/${escapePointer(key)}`,
        key,
        message: hint
          ? `"${key}" is not part of the standard here. Did you mean "${hint}"?`
          : `"${key}" is not part of the standard here${allowed.length ? `. Allowed: ${list(allowed, 10)}` : ''}`
      }
    }
    case 'oneOfValues': {
      const allowed = p.allowed as unknown[]
      const types = (p.types as string[]).filter(Boolean)
      const suggestion =
        typeof e.data === 'string' ? closest(e.data, allowed.filter((v): v is string => typeof v === 'string')) : undefined
      const parts = [
        allowed.length ? `one of ${list(allowed)}` : '',
        types.length ? types.map((t) => article(t === 'null' ? 'null' : t)).join(' or ') : ''
      ].filter(Boolean)
      return {
        ...base,
        pointer: e.instancePath,
        message: `Should be ${parts.join(', or ')}, but found ${describe(e.data)}${suggestion ? `. Did you mean ${JSON.stringify(suggestion)}?` : ''}`
      }
    }
    case 'enum': {
      const allowed = p.allowedValues as unknown[]
      return { ...base, pointer: e.instancePath, message: `Should be one of ${list(allowed)}, but found ${describe(e.data)}` }
    }
    case 'const':
      return { ...base, pointer: e.instancePath, message: `Should be ${JSON.stringify(p.allowedValue)}, but found ${describe(e.data)}` }
    case 'type':
      return { ...base, pointer: e.instancePath, message: `Should be ${article(String(p.type))}, but found ${describe(e.data)}` }
    case 'format': {
      const hint = FORMAT_HINT[String(p.format)] ?? `format "${String(p.format)}"`
      return { ...base, pointer: e.instancePath, message: `Should be ${hint}, but found ${describe(e.data)}` }
    }
    case 'pattern': {
      // The upstream DateTime/URL definitions carry both a format and a pattern
      const fmt = (e.parentSchema as JsonSchema)?.format
      const hint = fmt ? FORMAT_HINT[fmt] : undefined
      return { ...base, pointer: e.instancePath, message: hint ? `Should be ${hint}, but found ${describe(e.data)}` : `Doesn't match the expected pattern` }
    }
    default:
      return { ...base, pointer: e.instancePath, message: capitalise(e.message ?? e.keyword) }
  }
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export { isUnder }
