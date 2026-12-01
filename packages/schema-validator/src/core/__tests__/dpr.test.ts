import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validateDocument, validateValue } from '../validate'
import { PUBLISHED, example, must, schemaSet } from './helpers'

type Json = Record<string, unknown>

const check = async (value: unknown, target: 'published' | 'dpr') =>
  validateValue(await schemaSet(), value, { target, wrapper: 'none' })

const problems = (r: { issues: { severity: string }[] }) => r.issues.filter((i) => i.severity !== 'info')

/** The published example, with the submission reduced to the DPR minimum */
const reduced = (): Json => {
  const app = example(PUBLISHED) as Json
  const data = must((app.submission as Json | undefined)?.data as Json | undefined, 'submission.data')
  const property = data.property as Json
  app.submission = {
    data: {
      applicant: data.applicant,
      property: { address: property.address, boundary: property.boundary },
      proposal: data.proposal
    }
  }
  return app
}

describe('DPR minimum target', () => {
  test('the upstream published example passes', async () => {
    const r = await check(example(PUBLISHED), 'dpr')
    expect(problems(r)).toEqual([])
    expect(r.applications[0]?.achieved).toBe(2)
  }, 60000)

  test('a reduced submission passes dpr but fails published', async () => {
    const dpr = await check(reduced(), 'dpr')
    expect(problems(dpr)).toEqual([])
    const published = await check(reduced(), 'published')
    expect(problems(published).length).toBeGreaterThan(0)
  }, 60000)

  test('a missing proposal fails dpr', async () => {
    const app = reduced()
    delete ((app.submission as Json).data as Json).proposal
    const r = await check(app, 'dpr')
    const issue = r.issues.find((i) => i.key === 'proposal' && i.severity === 'error')
    expect(issue).toBeDefined()
    expect(issue?.pointer).toBe('/submission/data/proposal')
  }, 60000)

  test('extra fields inside the submission are allowed', async () => {
    const app = reduced()
    const submission = app.submission as Json
    submission.extra = 1
    const data = submission.data as Json
    data.somethingElse = { a: 1 }
    ;(data.property as Json).ward = 'Somewhere'
    const r = await check(app, 'dpr')
    expect(problems(r)).toEqual([])
  }, 60000)

  test('the anonymised LPA example has fewer problems under dpr than published', async () => {
    const text = readFileSync(join(import.meta.dir, 'fixtures/lpa-example.json'), 'utf8')
    const set = await schemaSet()
    const published = problems(validateDocument(set, text, { target: 'published', wrapper: 'auto' })).length
    const dpr = problems(validateDocument(set, text, { target: 'dpr', wrapper: 'auto' })).length
    console.log(`LPA example problems: published ${published}, dpr ${dpr}`)
    expect(dpr).toBeLessThan(published)
  }, 60000)
})
