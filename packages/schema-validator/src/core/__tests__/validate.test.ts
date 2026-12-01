import { describe, expect, it } from 'bun:test'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { locateIssue, lineCol, parseForLocations } from '../locate'
import { validateDocument, validateValue } from '../validate'
import { FULL, PUBLISHED, example, must, schemaSet } from './helpers'

describe('upstream examples (the source of truth must pass itself)', () => {
  const root = dirname(Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir))
  const files = (dir: string) =>
    readdirSync(join(root, 'examples', dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.json'))
      .map((f) => `${dir}/${f}`)

  it.each(files('postSubmissionApplication'))('%s reaches Level 2 as PostSubmission', async (file) => {
    const r = validateValue(await schemaSet(), example(file), { target: 'full', wrapper: 'none' })
    expect(r.issues.filter((i) => i.severity !== 'info')).toEqual([])
    expect(must(r.applications[0]).achieved).toBe(2)
  }, 30000)

  it.each(files('postSubmissionPublishedApplication'))('%s reaches Level 2 as PostSubmissionPublished', async (file) => {
    const r = validateValue(await schemaSet(), example(file), { target: 'published', wrapper: 'none' })
    expect(must(r.applications[0]).achieved).toBe(2)
  }, 30000)
})

describe('levels and blocks', () => {
  it('a typo in an enum blocks Level 1 and suggests the fix', async () => {
    const app = example(PUBLISHED)
    app.data.application.stage = 'assesment'
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    const issue = must(r.issues.find((i) => i.pointer === '/data/application/stage'))
    expect(issue.blocksLevel).toBe(1)
    expect(issue.block).toBe('application')
    expect(issue.message).toContain('Did you mean "assessment"?')
    const block = must(must(r.applications[0]).blocks.find((b) => b.block === 'application'))
    expect(block.levels).toEqual(['pass', 'fail', 'fail'])
    expect(block.achieved).toBe(0)
  })

  it('an extra field only blocks Level 2', async () => {
    const app = example(PUBLISHED)
    app.data.application.decisionType = 'delegated'
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    const issue = must(r.issues.find((i) => i.key === 'decisionType'))
    expect(issue.blocksLevel).toBe(2)
    expect(must(must(r.applications[0]).blocks.find((b) => b.block === 'application')).achieved).toBe(1)
  })

  it('a missing DPR field is reported once, as Level 1', async () => {
    const app = example(PUBLISHED)
    delete app.data.application.reference
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    const hits = r.issues.filter((i) => i.pointer === '/data/application/reference')
    expect(hits).toHaveLength(1)
    expect(must(hits[0]).blocksLevel).toBe(1)
  })

  it('problems are attributed to the right block', async () => {
    const app = example(PUBLISHED)
    app.files[0].nmae = app.files[0].name
    delete app.files[0].name
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    const blocks = Object.fromEntries(must(r.applications[0]).blocks.map((b) => [b.block, b.achieved]))
    expect(blocks).toMatchObject({ application: 2, submission: 2, documents: 0, publicComments: 2, specialistComments: 2 })
    expect(must(r.issues.find((i) => i.key === 'nmae')).message).toContain('Did you mean "name"?')
  })

  it('un-redacted fields in a public response block Level 1', async () => {
    const r = validateValue(await schemaSet(), example(FULL), { target: 'published', wrapper: 'none' })
    const leak = must(r.issues.find((i) => i.key === 'comment'))
    expect(leak.blocksLevel).toBe(1)
    expect(leak.message).toContain('un-redacted')
  })

  it('an unknown application type fails Level 0 but the rest is still checked', async () => {
    const app = example(PUBLISHED)
    app.applicationType = 'pp.full.housholder'
    app.data.application.stage = 'nope'
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    expect(must(r.applications[0]).assumedType).toBe('pp.full.householder')
    expect(must(r.applications[0]).achieved).toBeNull()
    expect(r.issues.some((i) => i.pointer === '/data/application/stage')).toBe(true)
  })

  it('optional blocks that are missing are "absent", not failures', async () => {
    const app = example(PUBLISHED)
    delete app.files
    delete app.comments
    const r = validateValue(await schemaSet(), app, { target: 'published', wrapper: 'none' })
    const docs = must(must(r.applications[0]).blocks.find((b) => b.block === 'documents'))
    expect(docs.levels).toEqual(['absent', 'absent', 'absent'])
    expect(must(r.applications[0]).achieved).toBe(2)
  })
})

describe('wrappers', () => {
  it('detects and checks ApiResponse with pagination', async () => {
    const r = validateValue(await schemaSet(), { data: [example(PUBLISHED)], pagination: { resultsPerPage: 10, currentPage: 1 } }, { target: 'published', wrapper: 'auto' })
    expect(r.wrapper).toBe('apiResponsePaginated')
    expect(r.envelope.map((i) => i.key).sort()).toEqual(['totalPages', 'totalResults'])
    expect(must(r.applications[0]).base).toBe('/data/0')
    expect(must(r.applications[0]).achieved).toBe(2)
  })

  it('a single ApiResponse checks data', async () => {
    const r = validateValue(await schemaSet(), { data: example(PUBLISHED), status: { code: 200, message: 'OK' } }, { target: 'published', wrapper: 'auto' })
    expect(r.wrapper).toBe('apiResponse')
    expect(r.envelope).toEqual([])
    expect(must(r.applications[0]).base).toBe('/data')
  })
})

describe('positions in the text', () => {
  it('reports syntax errors with an offset', async () => {
    const r = validateDocument(await schemaSet(), '{ "a": 1, }', { target: 'published', wrapper: 'auto' })
    expect(r.parseError?.message).toBeTruthy()
  })

  it('places a wrong value on its own line', async () => {
    const app = example(PUBLISHED)
    app.data.application.stage = 'assesment'
    const text = JSON.stringify(app, null, 2)
    const r = validateDocument(await schemaSet(), text, { target: 'published', wrapper: 'none' })
    const issue = must(r.issues.find((i) => i.pointer === '/data/application/stage'))
    const at = lineCol(text, locateIssue(parseForLocations(text), issue).offset)
    expect(text.split('\n')[at.line - 1]).toContain('"assesment"')
  })
})
