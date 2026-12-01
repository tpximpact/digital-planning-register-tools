import { parse, type ParseError, printParseErrorCode } from 'jsonc-parser'
import { BLOCKS, LEVELS, blockOf } from './blocks'
import { DPR_MINIMUM, rulePointers } from './profiles'
import { getAt, isPlainObject, parentPointer, pointerSegments, taskOf } from './pointer'
import { closest, isUnder, validateAndRefine, type RawIssue } from './refine'
import { escapePointer, type JsonSchema, type SchemaSet } from './schema-set'
import { deref, fitScore, flattenBranches, optionsFor } from './skeleton'
import type {
  ApplicationResult,
  BlockResult,
  CellState,
  DocumentResult,
  Fix,
  Issue,
  Level,
  Target,
  Wrapper
} from './types'

const SCHEMA_NAME: Record<Target, string> = {
  published: 'PostSubmissionPublished',
  full: 'PostSubmission',
  dpr: 'DPR minimum (PostSubmissionPublished)'
}

export { getAt, pointerSegments }

/** Prefix an issue's pointers (pointer, anchor, task, fix) with `base` */
const rebaseIssue = (i: Issue, rebase: (p: string) => string): Issue => ({
  ...i,
  pointer: rebase(i.pointer),
  anchor: rebase(i.anchor),
  task: rebase(i.task),
  ...(i.fix ? { fix: { ...i.fix, at: rebase(i.fix.at) } } : {})
})

/**
 * The schema node for a path in the data, starting from `node`: follows
 * properties and items, and picks the alternative that fits the data best.
 */
const schemaForPath = (root: JsonSchema, node: unknown, data: unknown, segments: string[]): unknown => {
  let cur: unknown = node
  let value: unknown = data
  for (const seg of segments) {
    const branches = flattenBranches(root, cur).filter((b) => {
      const props: unknown = b.node.properties
      return (isPlainObject(props) && seg in props) || (b.node.items && /^\d+$/.test(seg))
    })
    const best = [...branches].sort((a, b) => fitScore(root, b.node, value) - fitScore(root, a.node, value))[0]
    if (!best) return undefined
    const props: unknown = best.node.properties
    cur = isPlainObject(props) && seg in props ? props[seg] : best.node.items
    value = isPlainObject(value) || Array.isArray(value) ? (value as Record<string, unknown>)[seg] : undefined
  }
  return deref(root, cur) ? cur : undefined
}

/** For a missing DPR field: insert the first missing segment into the nearest object that exists */
const profileFix = (set: SchemaSet, target: Target, defName: string | undefined, record: unknown, pointer: string, anchor: string): Fix | undefined => {
  try {
    const root = set.roots[target]
    if (!defName || !isPlainObject(getAt(record, anchor).value)) return undefined
    const anchorSegs = pointerSegments(anchor)
    const segs = pointerSegments(pointer)
    const key = segs[anchorSegs.length]
    if (key === undefined || key === '*') return undefined
    const node = schemaForPath(root, root.definitions?.[defName], record, [...anchorSegs, key])
    if (!node) return undefined
    const options = optionsFor(root, node, key)
    return options.length ? { kind: 'insertKey', at: anchor, key, options } : undefined
  } catch {
    return undefined
  }
}

/** Expand `/files/*\/name` over the data. Groups share the same wildcard indices. */
const expand = (value: unknown, pattern: string) => {
  const out: { group: string; pointer: string; exists: boolean }[] = []
  const walk = (cur: unknown, segs: string[], path: string, group: string) => {
    if (segs.length === 0) return out.push({ group, pointer: path, exists: true })
    const [seg, ...rest] = segs as [string, ...string[]]
    if (seg === '*') {
      if (Array.isArray(cur)) cur.forEach((item, i) => walk(item, rest, `${path}/${i}`, `${group}/${i}`))
      return
    }
    if (cur && typeof cur === 'object' && !Array.isArray(cur) && seg in (cur as object)) {
      return walk((cur as Record<string, unknown>)[seg], rest, `${path}/${escapePointer(seg)}`, group)
    }
    // Missing: report the full intended path, unless a wildcard lies beyond (nothing to iterate)
    if (!rest.includes('*')) out.push({ group, pointer: [path, seg, ...rest].join('/'), exists: false })
  }
  walk(value, pointerSegments(pattern), '', '')
  return out
}

const isRelated = (a: string, b: string) => isUnder(a, b) || isUnder(b, a)

/**
 * Fields that only exist in the internal (un-redacted) schema. Finding one in a
 * public response is a privacy problem, not just an extra field.
 */
const UNREDACTED_KEYS = new Set(['url', 'comment', 'address', 'email', 'telephone', 'phone'])
const isUnredacted = (target: Target, r: RawIssue) =>
  target !== 'full' && r.keyword === 'additionalProperties' && !!r.key && UNREDACTED_KEYS.has(r.key)
const UNREDACTED_WHY = 'Level 1 · Safe to publish: the public API must only carry redacted data'
const unredactedMessage = (key: string) =>
  `"${key}" looks like un-redacted data and must not appear in the public API${key === 'url' ? ' (use "redactedUrl")' : key === 'comment' ? ' (use "commentRedacted")' : ''}`

// ---------------------------------------------------------------------------
// One application record
// ---------------------------------------------------------------------------

/**
 * Check one application against the target schema and the levels.
 * Returned pointers are relative to the application (prefix them with `base`).
 */
export const validateApplication = (
  set: SchemaSet,
  target: Target,
  value: unknown,
  base = ''
): ApplicationResult => {
  const issues: Issue[] = []
  const add = (i: Omit<Issue, 'block' | 'task'> & { block?: Issue['block']; task?: string }) =>
    issues.push({ ...i, block: i.block ?? blockOf(i.pointer), task: i.task ?? taskOf(value, i) })

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    add({
      pointer: '',
      anchor: '',
      block: 'application',
      blocksLevel: 0,
      severity: 'error',
      keyword: 'type',
      message: `Should be one application (a JSON object), but found ${Array.isArray(value) ? 'a list' : typeof value}`,
      why: 'Level 0 · Well-formed'
    })
    return finish(base, value, issues, target)
  }
  const record = value as Record<string, unknown>

  // Level 0: we need to know what kind of application this is to pick the rules
  const types = set.applicationTypes(target)
  let typeName = typeof record.applicationType === 'string' ? record.applicationType : undefined
  let assumedType: string | undefined
  if (!typeName || !set.typeToDefinition[target].has(typeName)) {
    const guess = (typeName && closest(typeName, types)) ?? 'pp.full.householder'
    add({
      pointer: '/applicationType',
      anchor: typeName === undefined ? '' : '/applicationType',
      key: 'applicationType',
      blocksLevel: 0,
      severity: 'error',
      keyword: typeName === undefined ? 'required' : 'const',
      message:
        typeName === undefined
          ? 'Missing "applicationType", so we cannot tell which rules apply'
          : `"${typeName}" is not an ODP application type${closest(typeName, types) ? `. Did you mean "${guess}"?` : ''}`,
      why: `Level 0 · Well-formed: the rest was checked as if it were "${guess}"`
    })
    assumedType = guess
    typeName = guess
  }

  // Level 0: each present block has the right basic shape
  for (const b of BLOCKS) {
    const at = getAt(record, b.shape.pointer)
    if (!at.found) continue
    const ok = b.shape.type === 'array' ? Array.isArray(at.value) : at.value !== null && typeof at.value === 'object' && !Array.isArray(at.value)
    if (!ok) {
      add({
        pointer: b.shape.pointer,
        anchor: b.shape.pointer,
        block: b.id,
        blocksLevel: 0,
        severity: 'error',
        keyword: 'type',
        message: `${b.label} should be ${b.shape.type === 'array' ? 'a list' : 'an object'}`,
        why: 'Level 0 · Well-formed'
      })
    }
  }

  const defName = set.typeToDefinition[target].get(typeName)
  if (!defName) throw new Error(`No definition for ${typeName}`)

  // Level 1: key fields are present. Only required fields make errors beneath them Level 1.
  const l1Pointers: string[] = []
  for (const rule of DPR_MINIMUM) {
    if (rule.when && !rule.when(record)) continue
    const groups = new Map<string, { pointers: string[]; exists: boolean }>()
    for (const p of rulePointers(rule, target)) {
      for (const hit of expand(record, p)) {
        const g = groups.get(hit.group) ?? { pointers: [], exists: false }
        g.pointers.push(hit.pointer)
        g.exists ||= hit.exists
        groups.set(hit.group, g)
        if (rule.need === 'required') l1Pointers.push(hit.pointer)
      }
    }
    for (const g of groups.values()) {
      if (g.exists) continue
      const pointer = g.pointers[0] ?? ''
      const segs = pointerSegments(pointer)
      const anchor = nearestExisting(record, pointer)
      add({
        pointer,
        anchor,
        fix: profileFix(set, target, defName, record, pointer, anchor),
        key: segs[segs.length - 1],
        block: rule.block,
        blocksLevel: rule.need === 'required' ? 1 : 2,
        severity: rule.need === 'required' ? 'error' : 'info',
        keyword: 'profile',
        message:
          rule.need === 'required'
            ? `Missing ${rule.label.toLowerCase()} ("${segs.join('.')}")`
            : `Recommended: ${rule.label.toLowerCase()} ("${segs.join('.')}")`,
        why: `Level 1 · Key fields: ${rule.reason}`
      })
    }
  }

  // Levels 1 and 2: the full schema, attributed to blocks and levels
  const fn = set.definitionValidator(target, defName)
  const raw: RawIssue[] = validateAndRefine(set, fn, record, () => fn.errors)
  for (const r of raw) {
    if (assumedType && r.pointer === '/applicationType') continue
    // The profile already reported a missing DPR field more helpfully
    if (r.keyword === 'required' && issues.some((i) => i.keyword === 'profile' && i.pointer === r.pointer && i.severity === 'error')) continue
    const unredacted = isUnredacted(target, r)
    const l1 = unredacted || l1Pointers.some((p) => isRelated(r.pointer, p))
    const parent = pointerSegments(r.pointer).slice(0, -1).join('.') || '(root)'
    add({
      pointer: r.pointer,
      anchor: r.anchor,
      key: r.key,
      task: r.task,
      ...(r.fix ? { fix: r.fix } : {}),
      blocksLevel: l1 ? 1 : 2,
      severity: l1 ? 'error' : 'warning',
      keyword: r.keyword,
      message: unredacted ? unredactedMessage(r.key ?? '') : r.message,
      why: unredacted
        ? UNREDACTED_WHY
        : l1
          ? `Level 1 · Key fields: the Digital Planning Register reads this field`
          : `Level 2 · ${SCHEMA_NAME[target]} › ${parent}`
    })
  }

  // A required block that is missing entirely
  for (const b of BLOCKS) {
    if (b.required && !getAt(record, b.shape.pointer).found && b.id !== 'application') {
      for (const i of issues) if (i.block === b.id && i.pointer === b.shape.pointer) i.blocksLevel = 0
    }
  }

  const result = finish(base, record, issues, target)
  if (assumedType) result.assumedType = assumedType
  return result
}

const nearestExisting = (value: unknown, pointer: string) => {
  const segs = pointerSegments(pointer)
  while (segs.length) {
    segs.pop()
    const p = segs.length ? '/' + segs.map(escapePointer).join('/') : ''
    if (getAt(value, p).found) return p
  }
  return ''
}

/** Work out the level ladder for one block from its issues */
export const blockResult = (block: BlockResult['block'], present: boolean, issues: Issue[]): BlockResult => {
  const counting = issues.filter((i) => i.severity !== 'info')
  const worst = counting.reduce<Level | 3>((m, i) => (i.blocksLevel < m ? i.blocksLevel : m), 3)
  const levels: [CellState, CellState, CellState] =
    !present && counting.length === 0
      ? ['absent', 'absent', 'absent']
      : (LEVELS.map((l) => (l.level < worst ? 'pass' : 'fail')) as [CellState, CellState, CellState])
  const achieved = levels[0] === 'pass' ? ((worst === 3 ? 2 : worst - 1) as Level) : null
  return { block, present, levels, achieved, issues }
}

/** Lowest level across the blocks that are present (null = something fails Level 0) */
export const overallLevel = (blocks: BlockResult[]): Level | null => {
  const scored = blocks.filter((b) => b.levels[0] !== 'absent')
  if (scored.length === 0 || scored.some((b) => b.achieved === null)) return null
  return Math.min(...scored.map((b) => b.achieved as number)) as Level
}

const finish = (base: string, value: unknown, issues: Issue[], _target: Target): ApplicationResult => {
  const unique = dedupeIssues(issues)
  const blocks: BlockResult[] = BLOCKS.map((b) => {
    const present =
      b.id === 'application'
        ? !!value && typeof value === 'object'
        : getAt(value, b.shape.pointer).found
    return blockResult(b.id, present, unique.filter((i) => i.block === b.id))
  })
  const rec = value as Record<string, unknown> | null
  const reference = getAt(rec, '/data/application/reference')
  return {
    base,
    reference: typeof reference.value === 'string' ? reference.value : undefined,
    applicationType: typeof rec?.applicationType === 'string' ? rec.applicationType : undefined,
    blocks,
    achieved: overallLevel(blocks)
  }
}

const dedupeIssues = (issues: Issue[]) => {
  const seen = new Set<string>()
  return issues.filter((i) => {
    const k = `${i.pointer}|${i.message}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// ---------------------------------------------------------------------------
// A whole document (raw application, or wrapped in ApiResponse)
// ---------------------------------------------------------------------------

export const detectWrapper = (value: unknown): Exclude<Wrapper, 'auto'> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'none'
  const keys = Object.keys(value)
  if (!keys.includes('data') || keys.includes('applicationType')) return 'none'
  const v = value as Record<string, unknown>
  return Array.isArray(v.data) || 'pagination' in v ? 'apiResponsePaginated' : 'apiResponse'
}

const envelopeIssue = (pointer: string, message: string, keyword: string, key: string | undefined, task: string, fix?: Fix): Issue => ({
  pointer,
  anchor: pointer,
  key,
  task,
  ...(fix ? { fix } : {}),
  block: 'application',
  blocksLevel: 0,
  severity: 'error',
  keyword,
  message,
  why: 'Wrapper · ApiResponse (digital-planning-data-schemas implementation/ApiResponse.ts)'
})

export type EnvelopeKind =
  /** ApiResponseNoPagination: one record */
  | 'apiResponse'
  /** ApiResponse with pagination and a list in data */
  | 'apiResponsePaginated'
  /** ApiResponse with pagination around an object (e.g. { comments, summary }) */
  | 'apiResponsePaginatedObject'

/** Check the ApiResponse envelope itself */
export const validateEnvelope = (set: SchemaSet, value: unknown, kind: EnvelopeKind): Issue[] => {
  const name = kind === 'apiResponse' ? 'ApiResponseNoPaginationEnvelope' : 'ApiResponseEnvelope'
  const fn = set.validator('wrappers', `/definitions/${name}`)
  const issues = validateAndRefine(set, fn, value, () => fn.errors).map((r) => ({
    ...envelopeIssue(r.pointer, r.message, r.keyword, r.key, r.task, r.fix),
    anchor: r.anchor
  }))
  if (kind !== 'apiResponse' && value && typeof value === 'object' && !Array.isArray(value)) {
    const v = value as Record<string, unknown>
    if (!('pagination' in v)) issues.push(envelopeIssue('/pagination', 'Missing "pagination" for a list response', 'required', 'pagination', ''))
    if (kind === 'apiResponsePaginated' && v.data !== null && v.data !== undefined && !Array.isArray(v.data)) {
      issues.push(envelopeIssue('/data', 'A list response should have "data" as a list', 'type', undefined, ''))
    }
  }
  return issues
}

export interface DocumentOptions {
  target: Target
  wrapper: Wrapper
}

/** Parse and check a JSON document */
export const validateDocument = (set: SchemaSet, text: string, opts: DocumentOptions): DocumentResult => {
  const errors: ParseError[] = []
  const value = parse(text, errors, { disallowComments: true, allowTrailingComma: false })
  if (errors.length) {
    const e = errors[0] as ParseError
    return {
      target: opts.target,
      wrapper: opts.wrapper === 'auto' ? 'none' : opts.wrapper,
      parseError: { message: parseErrorMessage(printParseErrorCode(e.error)), offset: e.offset, length: e.length },
      envelope: [],
      applications: [],
      issues: []
    }
  }
  return validateValue(set, value, opts)
}

export const validateValue = (set: SchemaSet, value: unknown, opts: DocumentOptions): DocumentResult => {
  const wrapper = opts.wrapper === 'auto' ? detectWrapper(value) : opts.wrapper
  const envelope = wrapper === 'none' ? [] : validateEnvelope(set, value, wrapper)
  const records: { base: string; value: unknown }[] = []
  if (wrapper === 'none') {
    records.push({ base: '', value })
  } else {
    const data = (value as Record<string, unknown> | null)?.data
    if (Array.isArray(data)) data.forEach((v, i) => records.push({ base: `/data/${i}`, value: v }))
    else if (data !== null && data !== undefined) records.push({ base: '/data', value: data })
  }
  const applications = records.map((r) => validateApplication(set, opts.target, r.value, r.base))
  const issues = [
    ...envelope,
    ...applications.flatMap((a) =>
      a.blocks.flatMap((b) =>
        b.issues.map((i) => rebaseIssue(i, (p) => a.base + p))
      )
    )
  ]
  return { target: opts.target, wrapper, envelope, applications, issues }
}

const parseErrorMessage = (code: string) =>
  ({
    InvalidSymbol: 'Unexpected character: this is not valid JSON',
    InvalidNumberFormat: 'Invalid number',
    PropertyNameExpected: 'Expected a field name in double quotes',
    ValueExpected: 'Expected a value',
    ColonExpected: 'Expected a colon (:) after the field name',
    CommaExpected: 'Expected a comma between items',
    CloseBraceExpected: 'Expected a closing }',
    CloseBracketExpected: 'Expected a closing ]',
    EndOfFileExpected: 'Unexpected content after the end of the JSON',
    InvalidCommentToken: 'Comments are not allowed in JSON',
    UnexpectedEndOfComment: 'Comments are not allowed in JSON',
    UnexpectedEndOfString: 'A string is missing its closing quote',
    UnexpectedEndOfNumber: 'Invalid number',
    InvalidUnicode: 'Invalid unicode escape',
    InvalidEscapeCharacter: 'Invalid escape character',
    InvalidCharacter: 'Invalid character'
  })[code] ?? code

// ---------------------------------------------------------------------------
// A fragment from a documents / comments endpoint
// ---------------------------------------------------------------------------

export type FragmentBlock = 'documents' | 'publicComments' | 'specialistComments'

/** Where each endpoint's data sits inside an application, and which definition checks it */
const FRAGMENTS: Record<FragmentBlock, Record<'list' | 'item', { at: string; def: Record<Exclude<Target, 'dpr'>, string>; eachItem?: boolean }>> = {
  documents: {
    list: { at: '/files', def: { published: 'PostSubmissionFileRedacted', full: 'PostSubmissionFile' }, eachItem: true },
    item: { at: '/files/0', def: { published: 'PostSubmissionFileRedacted', full: 'PostSubmissionFile' } }
  },
  publicComments: {
    list: { at: '/comments/public', def: { published: 'PublicCommentsRedacted', full: 'PublicComments' } },
    item: { at: '/comments/public/comments/0', def: { published: 'PublicCommentRedacted', full: 'PublicComment' } }
  },
  specialistComments: {
    list: { at: '/comments/specialist', def: { published: 'SpecialistCommentsRedacted', full: 'SpecialistComments' } },
    item: { at: '/comments/specialist/comments/0', def: { published: 'SpecialistRedacted', full: 'Specialist' } }
  }
}

const setAt = (pointer: string, value: unknown): Record<string, unknown> => {
  const segs = pointerSegments(pointer)
  const root: Record<string, unknown> = {}
  let cur: Record<string, unknown> | unknown[] = root
  segs.forEach((seg, i) => {
    const last = i === segs.length - 1
    const next = last ? value : /^\d+$/.test(segs[i + 1] ?? '') ? [] : {}
    if (Array.isArray(cur)) cur[Number(seg)] = next
    else cur[seg] = next
    cur = next as Record<string, unknown>
  })
  return root
}

/**
 * Check the `data` of a documents or comments endpoint, using the same levels as
 * the matching block of an application. Pointers are returned relative to `base`
 * (normally '/data' in the response).
 */
export const validateFragment = (
  set: SchemaSet,
  target: Target,
  block: FragmentBlock,
  kind: 'list' | 'item',
  data: unknown,
  base = '/data'
): BlockResult => {
  const spec = FRAGMENTS[block][kind]
  // Documents and comments are the same in the DPR minimum as in PostSubmissionPublished
  const defName = spec.def[target === 'dpr' ? 'published' : target]
  const record = setAt(spec.at, data)
  const issues: Issue[] = []
  const rebase = (p: string) => (isUnder(p, spec.at) ? base + p.slice(spec.at.length) : base)

  // Level 0: right basic shape
  const wantArray = !!spec.eachItem
  const shapeOk = wantArray ? Array.isArray(data) : !!data && typeof data === 'object' && !Array.isArray(data)
  if (!shapeOk) {
    issues.push({
      pointer: base, anchor: base, task: parentPointer(base), block, blocksLevel: 0, severity: 'error', keyword: 'type',
      message: `"data" should be ${wantArray ? 'a list' : 'an object'}`, why: 'Level 0 · Well-formed'
    })
    return blockResult(block, true, issues)
  }

  // Level 1: key fields
  const l1Pointers: string[] = []
  for (const rule of DPR_MINIMUM.filter((r) => r.block === block)) {
    const groups = new Map<string, { pointers: string[]; exists: boolean }>()
    for (const p of rulePointers(rule, target)) {
      for (const hit of expand(record, p)) {
        const g = groups.get(hit.group) ?? { pointers: [], exists: false }
        g.pointers.push(hit.pointer)
        g.exists ||= hit.exists
        groups.set(hit.group, g)
        if (rule.need === 'required') l1Pointers.push(hit.pointer)
      }
    }
    for (const g of groups.values()) {
      if (g.exists) continue
      const pointer = g.pointers[0] ?? ''
      const key = pointerSegments(pointer).pop()
      const anchor = rebase(nearestExisting(record, pointer))
      issues.push({
        pointer: rebase(pointer), anchor, task: anchor, key, block,
        blocksLevel: rule.need === 'required' ? 1 : 2,
        severity: rule.need === 'required' ? 'error' : 'info',
        keyword: 'profile',
        message: rule.need === 'required' ? `Missing ${rule.label.toLowerCase()} ("${key}")` : `Recommended: ${rule.label.toLowerCase()} ("${key}")`,
        why: `Level 1 · Key fields: ${rule.reason}`
      })
    }
  }

  // Level 2: the upstream definition
  const fn = set.definitionValidator(target, defName)
  const items: { at: string; value: unknown }[] = spec.eachItem
    ? (data as unknown[]).map((v, i) => ({ at: `${spec.at}/${i}`, value: v }))
    : [{ at: spec.at, value: data }]
  for (const item of items) {
    for (const r of validateAndRefine(set, fn, item.value, () => fn.errors)) {
      const pointer = item.at + r.pointer
      if (r.keyword === 'required' && issues.some((i) => i.keyword === 'profile' && i.pointer === rebase(pointer) && i.severity === 'error')) continue
      const unredacted = isUnredacted(target, r)
      const l1 = unredacted || l1Pointers.some((p) => isRelated(pointer, p))
      issues.push({
        pointer: rebase(pointer), anchor: rebase(item.at + r.anchor), key: r.key, block,
        task: rebase(item.at + r.task),
        ...(r.fix ? { fix: { ...r.fix, at: rebase(item.at + r.fix.at) } } : {}),
        blocksLevel: l1 ? 1 : 2, severity: l1 ? 'error' : 'warning', keyword: r.keyword,
        message: unredacted ? unredactedMessage(r.key ?? '') : r.message,
        why: unredacted ? UNREDACTED_WHY : l1 ? 'Level 1 · Key fields: the Digital Planning Register reads this field' : `Level 2 · ${defName}`
      })
    }
  }
  return blockResult(block, true, dedupeIssues(issues))
}
