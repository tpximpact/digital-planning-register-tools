import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { demoFetch } from '@dpr/schema-validator/src/dev/demo-api.ts'
import { parseArgs, run, USAGE } from './cli'
import { DATASET_NAMES } from './schemas/specification'

const DEMO = 'http://demo.test/__demo/good/api/@next'
const NOW = new Date('2026-12-01T12:00:00Z')
const temp = mkdtempSync(join(tmpdir(), 'mhclg-cli-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')

/** Runs the CLI against the schema-validator's demo LPA API, without a server */
const runDemo = async (args: string[], fetch = (url: string) => demoFetch(url)) => {
  const log: string[] = []
  const code = await run(['export', '--from', DEMO, ...args], {
    fetch,
    now: NOW,
    log: (line) => log.push(line)
  })
  return { code, log }
}

describe('parseArgs', () => {
  it('reads every option', () => {
    expect(
      parseArgs([
        'export', '--from', 'https://lpa.example/api/@next', '--out=out',
        '--header', 'x-api-key: abc', '--header', 'x-client:camden',
        '--format', 'json', '--documentation-url', 'https://x/{reference}', '--check'
      ])
    ).toEqual({
      from: 'https://lpa.example/api/@next',
      out: 'out',
      headers: { 'x-api-key': 'abc', 'x-client': 'camden' },
      format: 'json',
      documentationUrl: 'https://x/{reference}',
      check: true
    })
  })

  it('explains mistakes', () => {
    expect(parseArgs([])).toBe(USAGE)
    expect(parseArgs(['export'])).toStartWith('--from is required')
    expect(parseArgs(['export', '--from', 'x', '--format', 'xml'])).toStartWith('--format must be')
    expect(parseArgs(['export', '--from', 'x', '--header', 'nocolon'])).toStartWith('--header must')
    expect(parseArgs(['export', '--from'])).toBe('--from needs a value')
    expect(parseArgs(['import'])).toStartWith("Unknown command 'import'")
  })
})

describe('export from an ODP API (the demo LPA API)', () => {
  const out = join(temp, 'api')

  it('walks every page, sends the headers and writes one CSV per dataset', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    const { code, log } = await runDemo(
      ['--out', out, '--header', 'x-api-key: secret'],
      (url, init?: RequestInit) => {
        calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
        return demoFetch(url)
      }
    )
    expect(code).toBe(0)
    expect(calls[0]?.url).toBe(`${DEMO}/public/applications?page=1&resultsPerPage=50`)
    expect(calls[0]?.headers['x-api-key']).toBe('secret')
    expect(log.join('\n')).toContain('Read 3 application(s)')

    expect(readdirSync(out).sort()).toEqual(
      [...DATASET_NAMES.map((d) => `${d}.csv`), 'README.txt', 'gaps.md', 'metadata.json'].sort()
    )
    const [header, ...rows] = read(out, 'planning-application.csv').trim().split('\r\n')
    expect(header).toStartWith('reference,name,description,application-types,site,')
    expect(rows.map((row) => row.split(',')[0])).toEqual(['DEMO-24-0003', 'DEMO-24-0002', 'DEMO-24-0001'])
    // planning-application-data points at the council's own published record
    expect(read(out, 'planning-application-data.csv')).toContain(
      `DEMO-24-0003:data,DEMO-24-0003,${DEMO}/public/applications/DEMO-24-0003,`
    )
    // datasets ODP has no source for are written with their header only
    expect(read(out, 'section-106.csv').split('\r\n').filter(Boolean)).toHaveLength(1)
  })

  it('writes metadata, a README and the gaps', () => {
    const metadata = JSON.parse(read(out, 'metadata.json'))
    expect(metadata).toMatchObject({
      source: DEMO,
      format: 'csv',
      generatedAt: '2026-12-01T12:00:00.000Z',
      applications: 3,
      specification: { name: 'planning-application-data', status: 'working-draft' }
    })
    expect(metadata.specification.commit).toHaveLength(40)
    expect(metadata.datasets.find((d: { dataset: string }) => d.dataset === 'site')).toEqual({
      dataset: 'site', records: 3, file: 'site.csv'
    })
    expect(read(out, 'README.txt')).toContain(`Source:        ${DEMO}`)
    const gaps = read(out, 'gaps.md')
    expect(gaps).toContain('| MUST | planning-application | documentation-url | no-source | 3 |')
    expect(gaps).toContain('| MUST | section-106 | (whole dataset) | no-source | - |')
  })

  it('fills documentation-url from a template, and writes JSON', async () => {
    const json = join(temp, 'json')
    const { code } = await runDemo(['--out', json, '--format', 'json', '--documentation-url', 'https://lpa.example/planning/{reference}'])
    expect(code).toBe(0)
    const records = JSON.parse(read(json, 'planning-application.json'))
    expect(records[0]['documentation-url']).toBe('https://lpa.example/planning/DEMO-24-0003')
    expect(read(json, 'gaps.md')).not.toContain('| planning-application | documentation-url |')
  })

  it('--check exits 1 when MUST fields are missing', async () => {
    const { code, log } = await runDemo(['--out', join(temp, 'check'), '--check'])
    expect(code).toBe(1)
    expect(log.at(-1)).toMatch(/^--check: \d+ MUST field value\(s\) missing$/)
  })

  it('fetches list items that leave out the submission one by one', async () => {
    const urls: string[] = []
    const summaryOnly = async (url: string) => {
      urls.push(url)
      const response = await demoFetch(url)
      if (!url.includes('/applications?')) return response
      const body = (await response.json()) as { data: Record<string, unknown>[] }
      body.data = body.data.map(({ submission: _, ...rest }: Record<string, unknown>) => rest)
      return Response.json(body)
    }
    const out = join(temp, 'summary')
    expect((await runDemo(['--out', out], summaryOnly)).code).toBe(0)
    expect(urls).toContain(`${DEMO}/public/applications/DEMO-24-0001`)
    expect(read(out, 'site.csv').split('\r\n')[1]).toContain('POLYGON')
  })

  it('fails when the API can not be read', async () => {
    const { code, log } = await runDemo(['--out', join(temp, 'fail')], async () =>
      Response.json({ data: null, status: { code: 401, message: 'Unauthorized' } }, { status: 401 })
    )
    expect(code).toBe(1)
    expect(log[0]).toContain('401 Unauthorized')
  })
})

describe('export from a folder of ODP JSON (the upstream examples)', () => {
  const examples = join(
    dirname(Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir)),
    'examples'
  )

  it('converts every PostSubmission and PostSubmissionPublished example and skips the rest', async () => {
    const out = join(temp, 'folder')
    const log: string[] = []
    const code = await run(['export', '--from', examples, '--out', out], { now: NOW, log: (l) => log.push(l) })
    expect(code).toBe(0)
    const metadata = JSON.parse(read(out, 'metadata.json'))
    expect(metadata.applications).toBe(36)
    expect(log[0]).toStartWith('Skipped ')
    // no API, so no submitted-data-uri and no planning-application-data records
    expect(read(out, 'planning-application-data.csv')).toBe('reference,planning-application,submitted-data-uri,validated-data-uri\r\n')
    expect(read(out, 'planning-application.csv').trim().split('\r\n').length).toBeGreaterThan(1)
  })

  it('rejects a path that is neither a URL nor a folder', async () => {
    const log: string[] = []
    expect(await run(['export', '--from', join(temp, 'nope')], { log: (l) => log.push(l) })).toBe(2)
  })
})
