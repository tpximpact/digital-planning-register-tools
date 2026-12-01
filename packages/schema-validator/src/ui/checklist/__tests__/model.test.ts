import { describe, expect, it } from 'bun:test'
import slimDoc from '../../../../vendor/openapi.slim.json'
import parts from '../../../generated/checklist-parts.json'
import wrappers from '../../../generated/wrappers.json'
import { listEndpoints } from '../../endpoints/openapi'
import {
  allItems,
  DPR_RESULT_PATH,
  DPR_SEARCH_PATH,
  dprSection,
  itemLines,
  leaves,
  partsSection,
  progress,
  tickState,
  toggle,
  type ChecklistItem,
  type ChecklistParts,
  type ChecklistSection
} from '../model'

const dpr = dprSection(listEndpoints(slimDoc), parts as ChecklistParts, wrappers)
const ids = (s: ChecklistSection) => allItems(s.items).map((i) => i.id)
const item = (s: ChecklistSection, id: string): ChecklistItem => {
  const i = allItems(s.items).find((x) => x.id === id)
  if (!i) throw new Error(`no item ${id}`)
  return i
}

describe('dprSection', () => {
  it('has the two endpoints, published parts without submission, and the submission minimum', () => {
    const all = ids(dpr)
    expect(dpr.definition).toContain('type DprSearchPage = ApiResponse<DprApplication[]>')
    expect(item(dpr, 'dpr:search').label).toBe(`GET ${DPR_SEARCH_PATH}`)
    expect(item(dpr, 'dpr:search').title).toContain('DprSearchPage')
    expect(item(dpr, 'dpr:result').label).toBe(`GET ${DPR_RESULT_PATH}`)
    for (const id of ['dpr:search:data', 'dpr:search:pagination.currentPage', 'dpr:search:pagination.totalResults', 'dpr:result:data']) expect(all).toContain(id)
    expect(all).not.toContain('dpr:result:pagination')
    for (const id of ['dpr:applicationType', 'dpr:data.application', 'dpr:data.localPlanningAuthority', 'dpr:comments.public', 'dpr:files', 'dpr:metadata'])
      expect(all).toContain(id)
    for (const id of ['dpr:submission.data.applicant', 'dpr:submission.data.property.address', 'dpr:submission.data.property.boundary', 'dpr:submission.data.proposal'])
      expect(all).toContain(id)
    expect(all).not.toContain('dpr:submission.data.user')
    expect(all.filter((i) => i.startsWith('dpr:submission'))).toHaveLength(6)
    expect(item(dpr, 'dpr:submission.data.property.boundary').required).toBe(false)
    expect(item(dpr, 'dpr:data.application').required).toBe(true)
    expect(item(dpr, 'dpr:data.appeal').required).toBe(false)
  })

  it('ids are unique', () => {
    const all = ids(dpr)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('partsSection', () => {
  it('comes from the schemas', () => {
    const ps = partsSection('ps', 'PostSubmission', '', (parts as ChecklistParts).postSubmission)
    expect(ps.items.map((i) => i.label)).toEqual(['applicationType', 'data', 'comments', 'files', 'submission', 'metadata'])
    expect(item(ps, 'ps:data.application').required).toBe(true)
    expect(item(ps, 'ps:data.application').note).toContain('Application<T>')
    expect(ids(ps)).toEqual(expect.arrayContaining(['ps:data.caseOfficer', 'ps:data.validation', 'ps:comments.public', 'ps:comments.specialist']))
  })
})

describe('state', () => {
  const search = item(dpr, 'dpr:search')
  const data = item(dpr, 'dpr:search:data')

  it('a leaf toggles; its parent becomes mixed, then checked', () => {
    let c = toggle(data, new Set())
    expect(tickState(data, c)).toBe('checked')
    expect(tickState(search, c)).toBe('mixed')
    for (const l of leaves(search)) if (!c.has(l.id)) c = toggle(l, c)
    expect(tickState(search, c)).toBe('checked')
  })

  it('ticking a parent ticks all its leaves; ticking again clears them', () => {
    const c = toggle(search, new Set([data.id]))
    expect(leaves(search).every((l) => c.has(l.id))).toBe(true)
    expect(toggle(search, c).size).toBe(0)
  })

  it('counts progress over leaves', () => {
    const c = toggle(search, new Set())
    const n = leaves(search).length
    expect(progress([search], c)).toEqual({ done: n, total: n })
  })

  it('writes items as a nested GitHub task list', () => {
    const lines = itemLines(search, toggle(data, new Set()), 0)
    expect(lines[0]).toBe(`- [ ] \`GET ${DPR_SEARCH_PATH}\` — ${search.title ?? ''}`)
    expect(lines).toContain('  - [x] `data` (required)')
  })
})
