import { describe, expect, it } from 'bun:test'
import { must } from '../../../core/__tests__/helpers'
import type { EndpointReport } from '../../../core/endpoints/check'
import {
  guide,
  isSimpleSearch,
  minimum,
  partOf,
  runOptions,
  secondaryAudience,
  snapshot,
  summaryMarkdown,
  TARGET_CHOICES,
  type FeatureId,
  type GuideResult,
  type PartId
} from '../model'
import { demoInputs, demoTargetInputs } from './demo'

const step = (r: GuideResult, id: PartId) => must(r.minimum.steps.find((s) => s.id === id), id)
const feature = (r: GuideResult, id: FeatureId) => must(r.features.find((f) => f.id === id), id)

describe('guide model: good demo API', () => {
  it('passes all 4 DPR minimum steps, and every feature is compliant', async () => {
    const r = guide(await demoInputs('good'))
    expect(r.minimum.steps.map((s) => [s.n, s.title, s.status])).toEqual([
      [1, 'Endpoints', 'pass'],
      [2, 'Simple search', 'pass'],
      [3, 'Response wrapper', 'pass'],
      [4, 'Application data', 'pass']
    ])
    expect(r.minimum.passed).toBe(4)
    expect(r.minimum.compliant).toBe(true)
    expect(r.minimum.next).toContain('meets the DPR minimum')
    for (const f of r.features) expect([f.id, f.status]).toEqual([f.id, 'compliant'])
  }, 120000)

  it('puts each check in the right step', async () => {
    const r = guide(await demoInputs('good'))
    expect(step(r, 'endpoints').checks.map((c) => c.endpoint).sort()).toEqual(['application', 'application', 'applications'])
    const params = new Set(step(r, 'filters').checks.map((c) => c.param))
    expect([...params].sort()).toEqual(['orderBy', 'page', 'query', 'resultsPerPage', 'sortBy'])
    expect(step(r, 'filters').checks.some((c) => c.param === 'reference')).toBe(false)
    expect(feature(r, 'advancedSearch').parts.find((p) => p.id === 'filters')?.checks.map((c) => c.param)).toEqual(['reference'])
    expect(step(r, 'wrapper').checks).toHaveLength(2)
    // Step 4 keeps the list and single responses for the fix cards
    expect(step(r, 'data').responses.map((q) => q.endpoint)).toEqual(['applications', 'application'])
    expect(step(r, 'data').responses.every((q) => q.document?.target === 'dpr')).toBe(true)
  }, 120000)

  it('makes a snapshot for the Reference tab and a Markdown summary', async () => {
    const inputs = await demoInputs('good')
    const r = guide(inputs)
    const snap = must(snapshot(inputs, r))
    expect(snap.minimum).toEqual({ endpoints: 'pass', filters: 'pass', wrapper: 'pass', data: 'pass' })
    expect(snap.endpoints['public:applications']).toBe('pass')
    expect(snap.endpoints['private:documents']).toBe('pass')
    expect(snap.params['public:applications?query']).toBe('pass')
    expect(snap.features.internal).toBe('compliant')
    const md = summaryMarkdown(must(inputs.report), r)
    expect(md).toStartWith('# DPR minimum: compliant ✓')
    expect(md).toContain('- [x] Step 4 · Application data: Passed')
    expect(md).toContain('- Documents: Compliant')
  }, 120000)
})

describe('guide model: broken demo API', () => {
  it('shows the planted faults step by step, later steps waiting', async () => {
    const r = guide(await demoInputs('broken'))
    // Step 1: both endpoints respond, but an unknown ID returns 200 with data: null (a warning)
    expect(step(r, 'endpoints').status).toBe('partial')
    expect(step(r, 'endpoints').checks.find((c) => c.state === 'warn')?.label).toContain('unknown ID')
    // Step 2: the list ignores the page size and the page number
    expect(step(r, 'filters').status).toBe('fail')
    const failed = step(r, 'filters').checks.filter((c) => c.state === 'fail').map((c) => c.param)
    expect(failed).toContain('resultsPerPage')
    expect(failed).toContain('page')
    // Steps 3 and 4 wait on step 2, but keep their results (the pagination is incomplete; the data has errors)
    expect([step(r, 'wrapper').status, step(r, 'wrapper').waitingOn]).toEqual(['waiting', 2])
    expect([step(r, 'data').status, step(r, 'data').waitingOn]).toEqual(['waiting', 2])
    expect(step(r, 'wrapper').checks.find((c) => c.endpoint === 'applications')?.detail).toContain('totalPages')
    expect(step(r, 'data').checks.every((c) => c.state === 'fail')).toBe(true)
    expect(r.minimum.passed).toBe(0)
    expect(r.minimum.compliant).toBe(false)
    expect(r.minimum.next).toContain('Next: fix step 2 (simple search)')
    expect(r.minimum.next).toContain('Step 1 also has warnings')
  }, 120000)

  it('features: comments not offered, the rest have problems', async () => {
    const r = guide(await demoInputs('broken'))
    expect(feature(r, 'publicComments').status).toBe('notOffered')
    expect(feature(r, 'advancedSearch').status).toBe('problems')
    expect(feature(r, 'advancedSearch').headline).toContain('advanced filters')
    // Documents are not wrapped in ApiResponse at all
    expect(feature(r, 'documents').status).toBe('problems')
    expect(feature(r, 'documents').parts.find((p) => p.id === 'filters')?.status).toBe('fail')
    // Specialist comments: the page size is ignored, and the comments are not redacted
    expect(feature(r, 'specialistComments').status).toBe('problems')
    expect(feature(r, 'publishedSchema').status).toBe('problems')
    expect(feature(r, 'internal').status).toBe('problems')
  }, 120000)
})

describe('guide model: edge cases', () => {
  it('nothing checked yet', () => {
    const r = guide({ report: null })
    expect(r.minimum.steps.map((s) => s.status)).toEqual(['notChecked', 'notChecked', 'notChecked', 'notChecked'])
    expect(r.minimum.next).toContain('Enter your API')
    expect(r.features.every((f) => f.status === 'notChecked')).toBe(true)
  })

  it('an unreachable API fails step 1; the rest wait on it', () => {
    const report: EndpointReport = {
      kind: 'dpr-conformance-report',
      version: 1,
      baseUrl: 'http://x.invalid',
      audience: 'public',
      target: 'dpr',
      startedAt: '2026-01-01T00:00:00Z',
      finishedAt: '2026-01-01T00:00:01Z',
      ids: {},
      requests: [],
      checks: [],
      data: {} as EndpointReport['data'],
      fatal: 'Could not connect.'
    }
    const m = minimum(report)
    expect(m.steps.map((s) => s.status)).toEqual(['fail', 'waiting', 'waiting', 'waiting'])
    expect(m.steps[1]?.waitingOn).toBe(1)
    expect(m.next).toContain('could not reach')
  })

  it('classifies checks', () => {
    const base = { id: 'c', block: 'application' as const, label: '', state: 'pass' as const }
    expect(partOf({ ...base, row: 'behaviour', endpoint: 'application' })).toBe('endpoints')
    expect(partOf({ ...base, row: 'behaviour', endpoint: 'applications' })).toBe('filters')
    expect(isSimpleSearch({ ...base, row: 'behaviour', endpoint: 'applications', param: 'query' })).toBe(true)
    expect(isSimpleSearch({ ...base, row: 'behaviour', endpoint: 'applications', param: 'reference' })).toBe(false)
  })
})

describe('guide model: what the LPA is aiming for', () => {
  it('maps each choice to a run', () => {
    expect(TARGET_CHOICES.map((t) => [t.id, runOptions(t.id), secondaryAudience(t.id)])).toEqual([
      ['dpr', { audience: 'public', publicTarget: 'dpr' }, 'private'],
      ['published', { audience: 'public', publicTarget: 'published' }, 'private'],
      ['full', { audience: 'private', publicTarget: 'dpr' }, 'public']
    ])
  })

  it('DPR minimum (default): the Full public schema is a feature', async () => {
    const r = guide(await demoTargetInputs('good', 'dpr'))
    expect(r.minimum.title).toBe('DPR minimum')
    expect(r.minimum.steps[0]?.question).toContain('/api/@next/public/applications')
    expect(r.features.map((f) => f.id)).toEqual(['advancedSearch', 'documents', 'publicComments', 'specialistComments', 'publishedSchema', 'internal'])
  }, 120000)

  it('full public standard: step 4 checks PostSubmissionPublished; no Full public schema feature', async () => {
    const inputs = await demoTargetInputs('good', 'published')
    const r = guide(inputs)
    expect(r.minimum.title).toBe('Full public standard')
    expect(r.minimum.compliant).toBe(true)
    expect(r.minimum.next).toContain('meets the full public standard')
    expect(step(r, 'data').question).toContain('PostSubmissionPublished')
    expect(step(r, 'data').responses.every((q) => q.document?.target === 'published')).toBe(true)
    expect(r.features.map((f) => f.id)).toEqual(['advancedSearch', 'documents', 'publicComments', 'specialistComments', 'internal'])
    expect(feature(r, 'advancedSearch').parts[0]?.note).toContain('step 1 of the full public standard')
    expect(summaryMarkdown(must(inputs.report), r)).toStartWith('# Full public standard: compliant ✓')
  }, 120000)

  it('full internal standard: the private endpoints are the steps; the public API is a feature', async () => {
    const inputs = await demoTargetInputs('good', 'full')
    const r = guide(inputs)
    expect(inputs.report?.audience).toBe('private')
    expect(r.minimum.title).toBe('Full internal standard')
    expect(r.minimum.steps[0]?.question).toContain('/api/@next/applications')
    expect(r.minimum.steps[0]?.question).not.toContain('/public')
    expect(step(r, 'data').responses.every((q) => q.document?.target === 'full')).toBe(true)
    expect(r.minimum.compliant).toBe(true)
    expect(r.features.map((f) => f.id)).toEqual(['advancedSearch', 'documents', 'publicComments', 'specialistComments', 'publicApi'])
    expect(feature(r, 'publicApi').status).toBe('compliant')
    expect(feature(r, 'publicApi').parts[0]?.question).toContain('/api/@next/public/applications')
    const snap = must(snapshot(inputs, r))
    expect(snap.endpoints['public:applications']).toBe('pass')
    expect(snap.endpoints['private:applications']).toBe('pass')
  }, 120000)

  it('custom paths show in the step questions', () => {
    const r = guide({ report: null, target: 'full', paths: { prefix: '/planning/api', publicSegment: '' } })
    expect(r.minimum.steps[0]?.question).toContain('/planning/api/applications/{applicationId}')
    expect(feature(r, 'publicApi').parts[0]?.question).toContain('/planning/api/applications')
  })
})
