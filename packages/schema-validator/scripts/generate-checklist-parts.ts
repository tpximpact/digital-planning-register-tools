/**
 * Builds the compact list of "parts" the Checklist tab ticks off, from the upstream
 * digital-planning-data-schemas package:
 *
 * - the JSON Schemas (schemas/*.json, ~1.5 MB each) give the property tree and
 *   required / optional, walked two levels deep for one representative application
 *   type (pp.full.householder);
 * - the TypeScript index.ts files give the TS type name and any comment for each part.
 *
 * Only the small result is bundled, never the big schemas.
 *
 * Output: src/generated/checklist-parts.json (git-ignored, rebuilt on dev/build/test)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any

interface Part {
  /** Dotted path from the root, e.g. "data.application" */
  path: string
  key: string
  required: boolean
  kind: 'object' | 'array' | 'value'
  /** TS type from index.ts, e.g. "Application<T>" */
  tsType?: string
  description?: string
  children?: Part[]
}

interface PartsSchema {
  /** Upstream root type name, e.g. "PostSubmissionApplication" */
  title: string
  description?: string
  /** Definition used for the walk, e.g. "PostSubmissionPlanningPermissionFullHouseholder" */
  definition: string
  parts: Part[]
}

const REPRESENTATIVE = 'pp.full.householder'

const pkgDir = dirname(Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir))
const readJson = (file: string): Json => JSON.parse(readFileSync(join(pkgDir, file), 'utf8'))

interface TsMember {
  tsType: string
  optional: boolean
  comment?: string
}

/**
 * Members of `interface <name>… { … }` in a TS file, flattened to dotted paths.
 * A small line-based reader: enough for the index.ts files, which are plain
 * `key?: Type;` lines with inline `{ … }` objects.
 */
const readInterface = (source: string, name: string): Map<string, TsMember> => {
  const out = new Map<string, TsMember>()
  const start = source.search(new RegExp(`interface ${name}\\b`))
  if (start < 0) return out
  const open = source.indexOf('{', start)
  let depth = 0
  let end = open
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) {
      end = i
      break
    }
  }
  const stack: string[] = []
  let comment: string[] = []
  for (const raw of source.slice(open + 1, end).split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('/**') || line.startsWith('*') || line.startsWith('//')) {
      const text = line.replace(/^\/\*\*|^\*\/|^\*|^\/\/|\*\/$/g, '').trim()
      if (text && !text.startsWith('@')) comment.push(text)
      continue
    }
    if (line.startsWith('}')) {
      stack.pop()
      comment = []
      continue
    }
    const m = /^(\w+)(\?)?:\s*(.*?);?$/.exec(line)
    if (!m) continue
    const [, key = '', optional, type = ''] = m
    const path = [...stack, key].join('.')
    const member: TsMember = { tsType: type === '{' ? '{ … }' : type, optional: Boolean(optional) }
    if (comment.length) member.comment = comment.join(' ')
    out.set(path, member)
    comment = []
    if (type === '{') stack.push(key)
  }
  return out
}

const makeWalker = (schema: Json) => {
  const defs: Record<string, Json> = schema.definitions ?? {}
  const deref = (node: Json): Json => {
    let current = node
    for (let i = 0; i < 20 && current && typeof current.$ref === 'string'; i++) {
      current = defs[decodeURIComponent(current.$ref.split('/').pop() ?? '')]
    }
    return current
  }
  /** The object shape of a node: follows $ref, array items, and anyOf (picking the representative type, or merging) */
  const shape = (raw: Json): { props: Record<string, Json>; required: string[]; kind: Part['kind'] } | undefined => {
    const node = deref(raw)
    if (!node || typeof node !== 'object') return undefined
    if (node.type === 'array') {
      const inner = shape(node.items)
      return inner ? { ...inner, kind: 'array' } : undefined
    }
    const branches: Json[] | undefined = node.anyOf ?? node.oneOf
    if (Array.isArray(branches)) {
      const objects = branches.map(deref).filter((b) => b?.properties)
      const chosen = objects.find((b) => b.properties.applicationType?.const === REPRESENTATIVE)
      if (chosen) return shape(chosen)
      if (!objects.length) return undefined
      const props: Record<string, Json> = {}
      for (const b of objects) for (const [k, v] of Object.entries(b.properties)) props[k] ??= v
      // Required only if every branch requires it
      const required = Object.keys(props).filter((k) => objects.every((b) => (b.required ?? []).includes(k)))
      return { props, required, kind: 'object' }
    }
    if (node.properties) return { props: node.properties, required: node.required ?? [], kind: 'object' }
    return undefined
  }
  const description = (raw: Json): string | undefined => {
    // A referenced primitive's description (e.g. DateTime's "Regex-based implementation…") describes the format, not the part
    const target = deref(raw)
    const structured = target && (target.properties || target.items || target.anyOf || target.oneOf)
    const d = raw?.description ?? (structured ? target.description : undefined)
    return typeof d === 'string' && d ? d.split('\n')[0] : undefined
  }
  const walk = (raw: Json, prefix: string[], depth: number, ts: Map<string, TsMember>): Part[] => {
    const s = shape(raw)
    if (!s) return []
    return Object.keys(s.props)
      .sort((a, b) => Number(s.required.includes(b)) - Number(s.required.includes(a)) || 0)
      .map((key) => {
        const value = s.props[key]
        const path = [...prefix, key].join('.')
        const inner = shape(value)
        const tsm = ts.get(path)
        const part: Part = { path, key, required: s.required.includes(key), kind: inner?.kind ?? 'value' }
        if (tsm) part.tsType = tsm.tsType
        const desc = tsm?.comment ?? description(value)
        if (desc) part.description = desc
        if (depth > 1 && inner) {
          const children = walk(value, [...prefix, key], depth - 1, ts)
          if (children.length) part.children = children
        }
        return part
      })
  }
  return { defs, walk, shape, deref }
}

const build = (file: string, definition: string, ts: Map<string, TsMember>): PartsSchema => {
  const schema = readJson(`schemas/${file}`)
  const w = makeWalker(schema)
  const def = w.defs[definition]
  if (!def) throw new Error(`generate-checklist-parts: ${definition} not found in ${file}`)
  // Keep the order of index.ts where possible (applicationType, data, comments, files, submission, metadata)
  const order = [...ts.keys()]
  const rank = (p: string) => (order.includes(p) ? order.indexOf(p) : order.length)
  const sortParts = (parts: Part[]): Part[] =>
    parts
      .map((p) => (p.children ? { ...p, children: sortParts(p.children) } : p))
      .sort((a, b) => rank(a.path) - rank(b.path))
  const result: PartsSchema = { title: schema.title ?? file, definition, parts: sortParts(w.walk(def, [], 2, ts)) }
  if (typeof schema.description === 'string') result.description = schema.description
  return result
}

const ts = (dir: string, name: string) => readInterface(readFileSync(join(pkgDir, `types/schemas/${dir}/index.ts`), 'utf8'), name)

const postTs = ts('postSubmissionApplication', 'ApplicationSpecification')
const publishedTs = new Map([...postTs, ...ts('postSubmissionPublishedApplication', 'ApplicationSpecification')])
const protoTs = ts('prototypeApplication', 'Application')

const prototype = build('prototypeApplication.json', 'PlanningPermissionFullHouseholder', protoTs)
// data.property's own parts (address, boundary…), for the DPR minimum section
const protoSchema = readJson('schemas/prototypeApplication.json')
const pw = makeWalker(protoSchema)
const protoDef = pw.defs.PlanningPermissionFullHouseholder
const propertyParts = pw.walk(protoDef?.properties?.data?.properties?.property, ['data', 'property'], 1, new Map())

const { version } = readJson('package.json') as { version: string }
const out = join(import.meta.dir, '../src/generated/checklist-parts.json')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(
  out,
  JSON.stringify(
    {
      'x-upstream-version': version,
      representative: REPRESENTATIVE,
      postSubmission: build('postSubmissionApplication.json', 'PostSubmissionPlanningPermissionFullHouseholder', postTs),
      postSubmissionPublished: build('postSubmissionPublishedApplication.json', 'PostSubmissionPublishedPlanningPermissionFullHouseholder', publishedTs),
      prototype: { ...prototype, propertyParts }
    },
    null,
    2
  )
)
console.log(`generate-checklist-parts: wrote ${out}`)
