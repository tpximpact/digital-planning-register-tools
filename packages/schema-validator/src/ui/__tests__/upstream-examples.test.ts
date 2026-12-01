import { describe, expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { schemaSet } from '../../core/__tests__/helpers'
import { validateEnvelope, validateValue } from '../../core/validate'
import {
  dprReduced,
  exampleApplication,
  exampleGroups,
  friendlyName,
  listEnvelope,
  singleEnvelope,
  UPSTREAM_EXAMPLES
} from '../upstream-examples'

const root = join(dirname(Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir)), 'examples')

/** Every JSON example of the two post-submission schemas, as installed */
const installed = ['postSubmissionApplication', 'postSubmissionPublishedApplication'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json') && !f.startsWith('data/'))
    .map((f) => `${dir}/${f}`)
)

const problems = (r: { issues: { severity: string }[] }) => r.issues.filter((i) => i.severity !== 'info')

describe('upstream example catalogue', () => {
  test('lists every installed upstream example', () => {
    expect(installed.length).toBeGreaterThan(30)
    expect(UPSTREAM_EXAMPLES.map((e) => e.file).sort()).toEqual([...installed].sort())
  })

  test('friendly names, types and groups', () => {
    expect(friendlyName('x/fullHouseholder-04-assessment-03-committee-determined.json')).toBe('Full householder · 04 assessment · committee determined')
    expect(friendlyName('proposed-02-validation-01-invalid.json')).toBe('Proposed · 02 validation · invalid')
    expect(friendlyName('largerExtension-06-assessment-withdrawn.json')).toBe('Larger extension · 06 assessment withdrawn')
    const ex = UPSTREAM_EXAMPLES.find((e) => e.file === 'postSubmissionApplication/priorApproval/largerExtension-03-consultation.json')
    expect(ex).toMatchObject({ schema: 'full', type: 'Prior approval', name: 'Larger extension · 03 consultation' })
    const groups = exampleGroups()
    expect(groups[0]?.label).toBe('Public · Planning permission')
    expect(groups.map((g) => g.label)).toContain('Internal · Lawful development certificate')
    expect(groups.reduce((n, g) => n + g.examples.length, 0)).toBe(UPSTREAM_EXAMPLES.length)
  })

  test('each example loads lazily as JSON text', async () => {
    for (const ex of UPSTREAM_EXAMPLES.filter((_, i) => i % 6 === 0)) {
      const text = await ex.load()
      expect(typeof (JSON.parse(text) as { applicationType?: unknown }).applicationType).toBe('string')
    }
  })

  test('the DPR example (reduced submission) meets the DPR minimum, not the full public schema', async () => {
    const set = await schemaSet()
    const app = dprReduced()
    expect(Object.keys((app.submission as { data: object }).data).sort()).toEqual(['applicant', 'property', 'proposal'])
    expect(problems(validateValue(set, app, { target: 'dpr', wrapper: 'none' }))).toEqual([])
    expect(problems(validateValue(set, app, { target: 'published', wrapper: 'none' })).length).toBeGreaterThan(0)
  }, 60000)

  test('the published and full examples meet their targets', async () => {
    const set = await schemaSet()
    for (const t of ['published', 'full'] as const) expect(problems(validateValue(set, exampleApplication(t), { target: t, wrapper: 'none' }))).toEqual([])
  }, 60000)

  test('the example envelopes are valid ApiResponses', async () => {
    const set = await schemaSet()
    const app = exampleApplication('dpr')
    expect(validateEnvelope(set, listEnvelope(app), 'apiResponsePaginated')).toEqual([])
    expect(validateEnvelope(set, singleEnvelope(app), 'apiResponse')).toEqual([])
    const list = listEnvelope(app) as { data: { data: { application: { reference: string } } }[] }
    expect(list.data[1]?.data.application.reference).not.toBe(list.data[0]?.data.application.reference)
    expect(JSON.stringify(list)).toContain('"…"')
  }, 60000)
})
