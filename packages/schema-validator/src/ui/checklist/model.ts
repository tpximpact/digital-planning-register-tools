/**
 * Tick-list building blocks, used by the Reference tab: items with ticks, the parts
 * of the upstream schemas, and the DPR minimum. Pure: no React, no DOM. Items come
 * from the vendored openapi.json, the generated checklist-parts.json (built from the
 * upstream JSON Schemas and index.ts files) and the generated wrappers.json.
 */
import type { EndpointList, Json, Operation, ParamInfo } from '../endpoints/openapi'

export interface ChecklistItem {
  /** Unique across the whole checklist; also the localStorage key suffix */
  id: string
  /** Main text, e.g. "GET /api/@next/public/applications" or "data.application" */
  label: string
  /** Show the label as code */
  code?: boolean
  /** Short text after the label, e.g. the endpoint summary */
  title?: string
  /** Small print, e.g. allowed values, the TS type, the schema description */
  note?: string
  /** undefined when required / optional doesn't apply */
  required?: boolean
  /** The endpoint this item stands for (shown with its details) */
  op?: Operation
  children: ChecklistItem[]
}

export interface ChecklistSection {
  id: string
  title: string
  intro: string
  /** TypeScript shown in a collapsible "Definition" block */
  definition?: string
  items: ChecklistItem[]
}

/** One part of an upstream schema, as written by scripts/generate-checklist-parts.ts */
export interface Part {
  path: string
  key: string
  required: boolean
  kind: 'object' | 'array' | 'value'
  tsType?: string
  description?: string
  children?: Part[]
}

export interface PartsSchema {
  title: string
  description?: string
  definition: string
  parts: Part[]
}

export interface ChecklistParts {
  'x-upstream-version'?: string
  representative?: string
  postSubmission: PartsSchema
  postSubmissionPublished: PartsSchema
  prototype: PartsSchema & { propertyParts?: Part[] }
}

export const DPR_SEARCH_PATH = '/api/@next/public/applications'
export const DPR_RESULT_PATH = '/api/@next/public/applications/{applicationId}'

export const DPR_DEFINITION = `// this is the bare minimum required to show on the DPR
type DprApplication = Omit<PostSubmissionPublishedApplication, 'submission'> & {
  submission: { data: {
    applicant: PrototypeApplication['data']['applicant'];
    property: Pick<PrototypeApplication['data']['property'], 'address' | 'boundary'>;
    proposal: PrototypeApplication['data']['proposal'];
  } };
};
type DprSearchPage = ApiResponse<DprApplication[]>;           // search/listing page
type DprResultPage = ApiResponseNoPagination<DprApplication>; // details page`

/* ---------- building the items ---------- */

const MAX_VALUES = 8

export const paramNote = (p: ParamInfo): string => {
  const bits: string[] = [p.type]
  if (p.required) bits.push('required')
  if (p.default !== undefined) bits.push(`default ${p.default}`)
  if (p.values?.length) {
    const shown = p.values.slice(0, MAX_VALUES).join(', ')
    bits.push(`one of ${shown}${p.values.length > MAX_VALUES ? `, … (+${p.values.length - MAX_VALUES} more)` : ''}`)
  }
  return bits.join(' · ')
}

const partNote = (p: Part): string | undefined => {
  const bits = [p.tsType, p.description].filter((b): b is string => Boolean(b))
  return bits.length ? bits.join(' — ') : undefined
}

const partItem = (prefix: string, p: Part, labelPrefix = ''): ChecklistItem => {
  const item: ChecklistItem = {
    id: `${prefix}:${p.path}`,
    label: `${labelPrefix}${p.path}`,
    code: true,
    required: p.required,
    children: (p.children ?? []).map((c) => partItem(prefix, c, labelPrefix))
  }
  const note = partNote(p)
  if (note) item.note = note
  return item
}

export const partsSection = (id: string, title: string, intro: string, schema: PartsSchema): ChecklistSection => ({
  id,
  title,
  intro,
  items: schema.parts.map((p) => partItem(id, p))
})

export interface WrapperDefs {
  definitions?: Record<string, Json>
}

/** Fields of a wrapper definition (from wrappers.json), as checklist items */
const wrapperFields = (prefix: string, wrappers: WrapperDefs, name: string, labelPrefix: string): ChecklistItem[] => {
  const def = wrappers.definitions?.[name]
  const props: Record<string, Json> = def?.properties ?? {}
  const required: string[] = def?.required ?? []
  return Object.keys(props).map((key) => {
    const item: ChecklistItem = { id: `${prefix}.${key}`, label: `${labelPrefix}${key}`, code: true, required: required.includes(key), children: [] }
    if (typeof props[key]?.description === 'string') item.note = props[key].description
    return item
  })
}

const find = (list: EndpointList, path: string): Operation | undefined =>
  list.public.flatMap((g) => g.operations).find((o) => o.method === 'GET' && o.path === path)

/** The bare minimum for an LPA's data to work on the Digital Planning Register */
export const dprSection = (list: EndpointList, parts: ChecklistParts, wrappers: WrapperDefs): ChecklistSection => {
  const search = find(list, DPR_SEARCH_PATH)
  const result = find(list, DPR_RESULT_PATH)
  const endpoint = (id: string, path: string, op: Operation | undefined, type: string, children: ChecklistItem[]): ChecklistItem => ({
    id,
    label: `GET ${path}`,
    code: true,
    title: `${op?.summary ?? ''}${op?.summary ? ' → ' : ''}${type}`,
    children
  })
  const searchItem = endpoint('dpr:search', DPR_SEARCH_PATH, search, 'DprSearchPage (search / listing page)', [
    { id: 'dpr:search:data', label: 'data', code: true, required: true, note: 'DprApplication[] — an array of applications', children: [] },
    {
      id: 'dpr:search:pagination',
      label: 'pagination',
      code: true,
      required: true,
      note: 'OffsetPagination',
      children: wrapperFields('dpr:search:pagination', wrappers, 'OffsetPagination', 'pagination.')
    },
    { id: 'dpr:search:status', label: 'status', code: true, required: false, note: '{ code, message, detail? }', children: [] }
  ])
  const resultItem = endpoint('dpr:result', DPR_RESULT_PATH, result, 'DprResultPage (details page)', [
    { id: 'dpr:result:data', label: 'data', code: true, required: true, note: 'DprApplication — a single application, no pagination', children: [] },
    { id: 'dpr:result:status', label: 'status', code: true, required: false, note: '{ code, message, detail? }', children: [] }
  ])
  // Every PostSubmissionPublished part except submission
  const published = parts.postSubmissionPublished.parts.filter((p) => p.key !== 'submission').map((p) => partItem('dpr', p))
  const proto = parts.prototype.parts.find((p) => p.key === 'data')?.children ?? []
  const protoPart = (key: string) => proto.find((p) => p.key === key)
  const fromPrototype = (p: Part | undefined, path: string, children: ChecklistItem[] = []): ChecklistItem => {
    const item: ChecklistItem = { id: `dpr:submission.${path}`, label: `submission.${path}`, code: true, required: p?.required ?? true, children }
    const note = p ? partNote(p) : undefined
    if (note) item.note = note
    return item
  }
  const property = parts.prototype.propertyParts ?? []
  const submission: ChecklistItem = {
    id: 'dpr:submission',
    label: 'submission.data',
    code: true,
    required: true,
    note: 'Only these parts of the PrototypeApplication submission are needed',
    children: [
      fromPrototype(protoPart('applicant'), 'data.applicant'),
      fromPrototype(protoPart('property'), 'data.property', [
        fromPrototype(property.find((p) => p.key === 'address'), 'data.property.address'),
        fromPrototype(property.find((p) => p.key === 'boundary'), 'data.property.boundary')
      ]),
      fromPrototype(protoPart('proposal'), 'data.proposal')
    ]
  }
  return {
    id: 'dpr',
    title: 'DPR minimum',
    intro:
      'The bare minimum for your data to show on the Digital Planning Register: the two public application endpoints, and a DprApplication — a PostSubmissionPublishedApplication whose submission only needs the applicant, the property address and boundary, and the proposal.',
    definition: DPR_DEFINITION,
    items: [searchItem, resultItem, ...published, submission]
  }
}

/* ---------- state ---------- */

/** Ticked leaf ids. Parents have no state of their own: they are derived from their leaves. */
export type Checked = ReadonlySet<string>

export type TickState = 'checked' | 'unchecked' | 'mixed'

export const leaves = (item: ChecklistItem): ChecklistItem[] => (item.children.length ? item.children.flatMap(leaves) : [item])

export const allItems = (items: ChecklistItem[]): ChecklistItem[] => items.flatMap((i) => [i, ...allItems(i.children)])

export const tickState = (item: ChecklistItem, checked: Checked): TickState => {
  const ls = leaves(item)
  const n = ls.filter((l) => checked.has(l.id)).length
  return n === 0 ? 'unchecked' : n === ls.length ? 'checked' : 'mixed'
}

/** Toggle an item: a leaf flips; a parent ticks all its leaves, or unticks them all if they were all ticked */
export const toggle = (item: ChecklistItem, checked: Checked): Set<string> => {
  const next = new Set(checked)
  const on = tickState(item, checked) !== 'checked'
  for (const l of leaves(item)) {
    if (on) next.add(l.id)
    else next.delete(l.id)
  }
  return next
}

export interface Progress {
  done: number
  total: number
}

export const progress = (items: ChecklistItem[], checked: Checked): Progress => {
  const ls = items.flatMap(leaves)
  return { done: ls.filter((l) => checked.has(l.id)).length, total: ls.length }
}

/* ---------- storage ---------- */

export interface KeyValueStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

/* ---------- Markdown ---------- */

const itemText = (item: ChecklistItem): string => {
  let s = item.code ? `\`${item.label}\`` : item.label
  if (item.title) s += ` — ${item.title}`
  if (item.required !== undefined) s += item.required ? ' (required)' : ' (optional)'
  return s
}

export const itemLines = (item: ChecklistItem, checked: Checked, depth: number): string[] => [
  `${'  '.repeat(depth)}- [${tickState(item, checked) === 'checked' ? 'x' : ' '}] ${itemText(item)}`,
  ...item.children.flatMap((c) => itemLines(c, checked, depth + 1))
]
