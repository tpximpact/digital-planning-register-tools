import { describe, expect, it } from 'bun:test'
import slimDoc from '../../../../vendor/openapi.slim.json'
import parts from '../../../generated/checklist-parts.json'
import wrappers from '../../../generated/wrappers.json'
import { must } from '../../../core/__tests__/helpers'
import { allItems, leaves, type ChecklistParts, type KeyValueStorage } from '../../checklist/model'
import { listEndpoints } from '../../endpoints/openapi'
import { guide, snapshot } from '../../guide/model'
import { demoInputs } from '../../guide/__tests__/demo'
import {
  autoTicks,
  buildReference,
  effective,
  endpointKey,
  itemsOf,
  loadOverrides,
  referenceMarkdown,
  saveOverrides,
  sectionsOf,
  storageKey,
  toggleOverride
} from '../model'

const ref = buildReference(listEndpoints(slimDoc), parts as ChecklistParts, wrappers)
const all = sectionsOf(ref).flatMap(itemsOf)
const item = (id: string) => must(allItems(all).find((i) => i.id === id), id)
const group = (sectionId: string, groupId: string) => must(sectionsOf(ref).find((s) => s.id === sectionId)?.groups.find((g) => g.id === groupId), groupId)

describe('buildReference', () => {
  it('DPR minimum: 2 endpoints, simple search filters, wrappers, data', () => {
    expect(ref.minimum.groups.map((g) => g.title)).toEqual(['1 · Endpoints', '2 · Simple search', '3 · Response wrapper', '4 · Application data'])
    expect(group('minimum', 'min-endpoints').items.map((i) => i.label)).toEqual(['GET /api/@next/public/applications', 'GET /api/@next/public/applications/{applicationId}'])
    expect(group('minimum', 'min-endpoints').items.every((i) => i.op)).toBe(true)
    expect(group('minimum', 'min-search').items.map((i) => i.label)).toEqual(['page', 'resultsPerPage', 'query', 'sortBy', 'orderBy'])
    expect(group('minimum', 'min-data').definition).toContain('DprSearchPage')
    expect(allItems(group('minimum', 'min-wrapper').items).map((i) => i.id)).toContain('dpr:search:pagination.totalResults')
  })

  it('features: advanced search, documents, comments, full public schema, internal; then other routes', () => {
    expect(ref.features.map((f) => f.id)).toEqual(['advancedSearch', 'documents', 'publicComments', 'specialistComments', 'publishedSchema', 'internal'])
    expect(group('advancedSearch', 'adv-filters').items.map((i) => i.label)).toEqual(['reference'])
    expect(group('publicComments', 'publicComments-filters').items.map((i) => i.label)).toContain('sentiment')
    expect(group('internal', 'int-endpoints').items.some((i) => i.label === 'POST /api/@next/applications/{applicationId}/publicComments')).toBe(true)
    expect(ref.other.every((o) => !o.path.startsWith('/api/@next'))).toBe(true)
    const ids = allItems(all).map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('maps openapi paths to the checker’s endpoints', () => {
    expect(endpointKey('/api/@next/public/applications')).toBe('public:applications')
    expect(endpointKey('/api/@next/applications/{applicationId}/specialistComments/{specialistId}')).toBe('private:specialist')
    expect(endpointKey('/api/handlers/bops/public/applications')).toBeUndefined()
  })
})

describe('ticks', () => {
  it('the good demo ticks every leaf in the minimum and the features', async () => {
    const inputs = await demoInputs('good')
    const snap = must(snapshot(inputs, guide(inputs)))
    const auto = autoTicks(ref, snap)
    for (const l of itemsOf(ref.minimum).flatMap(leaves)) expect([l.id, auto.has(l.id)]).toEqual([l.id, true])
    // Filters are ticked when the checker tested them; others (e.g. documents?name) stay for the LPA to tick
    for (const s of ref.features.filter((f) => f.id !== 'internal'))
      for (const l of itemsOf(s).flatMap(leaves)) {
        const [, name] = l.id.split(':filter:')
        const key = `public:${s.id === 'advancedSearch' ? 'applications' : s.id}?${name ?? ''}`
        expect([l.id, auto.has(l.id)]).toEqual([l.id, name === undefined || snap.params[key] === 'pass'])
      }
    expect(auto.has('documents:filter:name')).toBe(false)
    // Only the GET endpoints the checker knows about
    expect(auto.has('int:ep:POST /api/@next/applications/{applicationId}/publicComments')).toBe(false)
    expect(auto.has('int:ep:GET /api/@next/applications')).toBe(true)
  }, 120000)

  it('the broken demo ticks only what works', async () => {
    const inputs = await demoInputs('broken')
    const auto = autoTicks(ref, snapshot(inputs, guide(inputs)))
    expect(auto.has('min:ep:GET /api/@next/public/applications')).toBe(true)
    expect(auto.has('min:filter:sortBy')).toBe(true)
    expect(auto.has('min:filter:resultsPerPage')).toBe(false)
    expect(auto.has('min:filter:page')).toBe(false)
    expect(auto.has('adv:filter:reference')).toBe(false)
    expect(auto.has('dpr:data.application')).toBe(false)
    expect(auto.has('publicComments:ep:GET /api/@next/public/applications/{applicationId}/publicComments')).toBe(false)
  }, 120000)

  it('manual changes override the automatic ticks, and are saved', () => {
    const auto = new Set(['min:filter:page'])
    const page = item('min:filter:page')
    const query = item('min:filter:query')
    let overrides = toggleOverride(page, effective(ref, auto, {}), {})
    expect(overrides).toEqual({ 'min:filter:page': false })
    overrides = toggleOverride(query, effective(ref, auto, overrides), overrides)
    const checked = effective(ref, auto, overrides)
    expect(checked.has('min:filter:page')).toBe(false)
    expect(checked.has('min:filter:query')).toBe(true)

    const map = new Map<string, string>()
    const storage: KeyValueStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
    const key = storageKey('0.7.5')
    saveOverrides(storage, key, overrides)
    expect(loadOverrides(storage, key)).toEqual(overrides)
    saveOverrides(storage, key, {})
    expect(map.has(key)).toBe(false)

    const md = referenceMarkdown(ref, checked, { version: '0.7.5' })
    expect(md).toStartWith('# ODP standard checklist')
    expect(md).toContain('## DPR minimum (1 of ')
    expect(md).toContain('### 2 · Simple search')
    expect(md).toContain('- [x] `query`')
    expect(md).toContain('- [ ] `page`')
    expect(md.indexOf('## DPR minimum')).toBeLessThan(md.indexOf('## Advanced search'))
  })
})
