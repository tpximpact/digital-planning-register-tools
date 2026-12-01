/**
 * The Reference tab's model: the upstream openapi.json and schemas laid out the same
 * way as the Guide (DPR minimum in 4 steps, then features), as a tick-list that the
 * last Guide run ticks automatically. Pure: no React, no DOM.
 */
import { ENDPOINTS, fullPath, type Audience } from '../../core/endpoints/manifest'
import {
  DPR_DEFINITION,
  dprSection,
  itemLines,
  leaves,
  paramNote,
  partsSection,
  progress,
  toggle,
  type Checked,
  type ChecklistItem,
  type ChecklistParts,
  type KeyValueStorage,
  type WrapperDefs
} from '../checklist/model'
import type { EndpointList, Operation } from '../endpoints/openapi'
import { SIMPLE_SEARCH, type FeatureId, type GuideSnapshot, type PartId } from '../guide/model'

export interface RefGroup {
  id: string
  title: string
  intro?: string
  /** TypeScript shown in a "Definition" block */
  definition?: string
  items: ChecklistItem[]
}

export interface RefSection {
  id: string
  title: string
  intro: string
  groups: RefGroup[]
}

export interface Reference {
  minimum: RefSection
  features: RefSection[]
  /** Routes outside /api/@next: listed, not ticked */
  other: Operation[]
  /** Leaf id → is it met, according to the last Guide run */
  auto: Map<string, (s: GuideSnapshot) => boolean>
}

const LIST_PATH = '/api/@next/public/applications'
const SINGLE_PATH = '/api/@next/public/applications/{applicationId}'

/** "/api/@next/public/applications/{applicationId}/documents" → public:documents */
export const endpointKey = (path: string): string | undefined => {
  for (const audience of ['public', 'private'] as Audience[]) {
    const e = ENDPOINTS.find((x) => fullPath(x, audience) === path)
    if (e) return `${audience}:${e.id}`
  }
  return undefined
}

const ops = (groups: EndpointList['public']) => groups.flatMap((g) => g.operations)

const isList = (op: Operation) => !op.path.endsWith('}')

export const buildReference = (list: EndpointList, parts: ChecklistParts, wrappers: WrapperDefs): Reference => {
  const auto = new Map<string, (s: GuideSnapshot) => boolean>()
  /** Tick every leaf of these items when the rule holds */
  const rule = (items: ChecklistItem[], fn: (s: GuideSnapshot) => boolean) => {
    for (const l of items.flatMap(leaves)) auto.set(l.id, fn)
    return items
  }
  const partPasses = (part: PartId) => (s: GuideSnapshot) => s.minimum[part] === 'pass'
  const featurePart = (f: FeatureId, part: PartId) => (s: GuideSnapshot) => s.featureParts[f][part] === 'pass'

  const endpointItem = (prefix: string, op: Operation): ChecklistItem => {
    const item: ChecklistItem = { id: `${prefix}:ep:${op.method} ${op.path}`, label: `${op.method} ${op.path}`, code: true, op, children: [] }
    if (op.summary) item.title = op.summary
    const key = endpointKey(op.path)
    if (key && op.method === 'GET') rule([item], (s) => s.endpoints[key] === 'pass')
    return item
  }
  const filterItems = (prefix: string, op: Operation | undefined, keep: (name: string) => boolean): ChecklistItem[] => {
    if (!op) return []
    const key = endpointKey(op.path)
    return op.queryParams
      .filter((p) => keep(p.name))
      .map((p) => {
        const item: ChecklistItem = { id: `${prefix}:filter:${p.name}`, label: p.name, code: true, note: paramNote(p), children: [] }
        if (p.description) item.title = p.description
        if (key) rule([item], (s) => s.params[`${key}?${p.name}`] === 'pass')
        return item
      })
  }

  const pub = ops(list.public)
  const listOp = pub.find((o) => o.method === 'GET' && o.path === LIST_PATH)
  const singleOp = pub.find((o) => o.method === 'GET' && o.path === SINGLE_PATH)
  const dpr = dprSection(list, parts, wrappers)
  const [search, result, ...data] = dpr.items

  const minimum: RefSection = {
    id: 'minimum',
    title: 'DPR minimum',
    intro: 'What the Digital Planning Register needs, in the same 4 steps as the Guide. Every LPA API should meet this.',
    groups: [
      {
        id: 'min-endpoints',
        title: '1 · Endpoints',
        intro: 'The list of applications, and one application by its reference.',
        items: [listOp, singleOp].flatMap((op) => (op ? [endpointItem('min', op)] : []))
      },
      {
        id: 'min-search',
        title: '2 · Simple search',
        intro: 'Paging, sorting and a free-text query on the list.',
        items: filterItems('min', listOp, (n) => SIMPLE_SEARCH.includes(n))
      },
      {
        id: 'min-wrapper',
        title: '3 · Response wrapper',
        intro: 'The list is an ApiResponse with pagination (OffsetPagination or CursorPagination); the single application is an ApiResponseNoPagination.',
        items: rule(
          [
            { id: 'min:wrapper:list', label: 'List: ApiResponse with pagination', children: search?.children ?? [] },
            { id: 'min:wrapper:single', label: 'Single application: ApiResponseNoPagination', children: result?.children ?? [] }
          ],
          partPasses('wrapper')
        )
      },
      {
        id: 'min-data',
        title: '4 · Application data',
        intro: 'A DprApplication: a PostSubmissionPublishedApplication whose submission only needs the applicant, the property address and boundary, and the proposal.',
        definition: DPR_DEFINITION,
        items: rule(data, partPasses('data'))
      }
    ]
  }

  const resource = (name: string) => list.public.find((g) => g.resource === name)?.operations ?? []
  const subFeature = (id: FeatureId, name: string, intro: string): RefSection => {
    const fops = resource(name)
    return {
      id,
      title: name,
      intro,
      groups: [
        { id: `${id}-endpoints`, title: 'Endpoints', items: fops.map((op) => endpointItem(id, op)) },
        { id: `${id}-filters`, title: 'Filters', items: filterItems(id, fops.find(isList), () => true) },
        {
          id: `${id}-wrapper-data`,
          title: 'Wrapper and data',
          items: [
            ...rule([{ id: `${id}:wrapper`, label: 'Responses are wrapped in ApiResponse (with pagination on the list)', children: [] }], featurePart(id, 'wrapper')),
            ...rule([{ id: `${id}:data`, label: `The ${name.toLowerCase()} match the standard`, children: [] }], featurePart(id, 'data'))
          ]
        }
      ]
    }
  }

  const rep = parts.representative ? ` Parts are taken from the ${parts.representative} schema; other application types differ in detail.` : ''
  const published = partsSection('pub', 'Full public schema', '', parts.postSubmissionPublished)
  const internalData = partsSection('int', 'Internal data', '', parts.postSubmission)

  const features: RefSection[] = [
    {
      id: 'advancedSearch',
      title: 'Advanced search',
      intro: 'Every other filter on the applications list.',
      groups: [{ id: 'adv-filters', title: 'Filters', items: filterItems('adv', listOp, (n) => !SIMPLE_SEARCH.includes(n)) }]
    },
    subFeature('documents', 'Documents', 'The documents of each application.'),
    subFeature('publicComments', 'Public comments', 'Comments from the public, with a summary.'),
    subFeature('specialistComments', 'Specialist comments', 'Comments from consultees, redacted for the public.'),
    {
      id: 'publishedSchema',
      title: 'Full public schema',
      intro: `Every part of a PostSubmissionPublishedApplication, not just the DPR minimum.${rep}`,
      groups: [{ id: 'pub-data', title: 'Data', items: rule(published.items, (s) => s.features.publishedSchema === 'compliant') }]
    },
    {
      id: 'internal',
      title: 'Internal API',
      intro: `Authenticated endpoints under /api/@next (not /public) that return the full data, a PostSubmissionApplication, including sensitive information.${rep}`,
      groups: [
        { id: 'int-endpoints', title: 'Endpoints', items: ops(list.private).map((op) => endpointItem('int', op)) },
        { id: 'int-data', title: 'Data', items: rule(internalData.items, featurePart('internal', 'data')) }
      ]
    }
  ]

  return { minimum, features, other: list.other, auto }
}

export const sectionsOf = (ref: Reference): RefSection[] => [ref.minimum, ...ref.features]

export const itemsOf = (section: RefSection): ChecklistItem[] => section.groups.flatMap((g) => g.items)

/* ---------- ticks: automatic from the Guide, with manual overrides ---------- */

/** Leaf id → ticked by hand (true) or unticked by hand (false) */
export type Overrides = Readonly<Record<string, boolean>>

export const autoTicks = (ref: Reference, snap: GuideSnapshot | null): Set<string> =>
  new Set(snap ? [...ref.auto.entries()].filter(([, fn]) => fn(snap)).map(([id]) => id) : [])

export const effective = (ref: Reference, auto: Checked, overrides: Overrides): Set<string> =>
  new Set(
    sectionsOf(ref)
      .flatMap(itemsOf)
      .flatMap(leaves)
      .map((l) => l.id)
      .filter((id) => overrides[id] ?? auto.has(id))
  )

/** Toggle an item by hand: its leaves get an override that matches the new state */
export const toggleOverride = (item: ChecklistItem, checked: Checked, overrides: Overrides): Overrides => {
  const next = toggle(item, checked)
  return { ...overrides, ...Object.fromEntries(leaves(item).map((l) => [l.id, next.has(l.id)])) }
}

export const storageKey = (version: string) => `odp-reference:${version}:overrides`

export const loadOverrides = (storage: KeyValueStorage, key: string): Overrides => {
  try {
    const v: unknown = JSON.parse(storage.getItem(key) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === 'boolean')) : {}
  } catch {
    return {}
  }
}

export const saveOverrides = (storage: KeyValueStorage, key: string, overrides: Overrides) => {
  if (Object.keys(overrides).length === 0) storage.removeItem(key)
  else storage.setItem(key, JSON.stringify(overrides))
}

/** A GitHub-style task list of the whole reference */
export const referenceMarkdown = (ref: Reference, checked: Checked, meta: { version?: string; snap?: GuideSnapshot | null } = {}): string => {
  const lines = ['# ODP standard checklist', '']
  if (meta.snap) lines.push(`- **API:** ${meta.snap.baseUrl}`, `- **Last checked:** ${meta.snap.at}`)
  if (meta.version) lines.push(`- **Standard:** digital-planning-data-schemas ${meta.version}`)
  if (lines.length > 2) lines.push('')
  for (const s of sectionsOf(ref)) {
    const p = progress(itemsOf(s), checked)
    lines.push(`## ${s.title} (${p.done} of ${p.total})`, '')
    for (const g of s.groups) lines.push(`### ${g.title}`, '', ...g.items.flatMap((i) => itemLines(i, checked, 0)), '')
  }
  return lines.join('\n')
}
