import { describe, expect, it } from 'bun:test'
import { demoFetch } from '../../dev/demo-api'
import { checkEndpoints, localValidators } from '../endpoints/check'
import { must, schemaSet } from './helpers'

const run = async (flavour: 'good' | 'broken', audience: 'public' | 'private' = 'public') =>
  checkEndpoints({
    baseUrl: `http://demo.local/__demo/${flavour}`,
    audience,
    validators: localValidators(await schemaSet()),
    fetch: (u) => demoFetch(u)
  })

const find = (r: Awaited<ReturnType<typeof run>>, endpoint: string, label: string) =>
  r.checks.find((c) => c.endpoint === endpoint && c.label.includes(label))

describe('endpoint checks against the demo APIs', () => {
  it.each(['public', 'private'] as const)('a conforming %s API passes everything', async (audience) => {
    const r = await run('good', audience)
    expect(r.checks.filter((c) => c.state !== 'pass')).toEqual([])
    for (const cell of Object.values(r.data)) expect(cell.achieved).toBe(2)
  }, 60000)

  it('finds the mistakes in the broken API', async () => {
    const r = await run('broken')
    expect(must(find(r, 'applications', 'resultsPerPage=1')).state).toBe('fail')
    expect(must(find(r, 'applications', 'reference=')).state).toBe('fail')
    expect(must(find(r, 'applications', 'page=2')).state).toBe('fail')
    expect(must(find(r, 'applications', 'page=2')).param).toBe('page')
    expect(must(find(r, 'applications', 'query=')).param).toBe('query')
    expect(must(find(r, 'applications', 'ApiResponse')).state).toBe('fail')
    expect(must(find(r, 'application', 'unknown ID')).state).toBe('warn')
    expect(must(find(r, 'documents', 'ApiResponse')).state).toBe('fail')
    expect(must(find(r, 'publicComments', 'endpoint responds')).detail).toContain('404')
    expect(must(find(r, 'specialistComments', 'Specialist comments:')).detail).toContain('un-redacted')
    expect(r.data.application.achieved).toBe(0)
  }, 60000)

  it('stops cleanly when the API cannot be reached', async () => {
    const r = await checkEndpoints({
      baseUrl: 'http://unreachable.invalid',
      audience: 'public',
      validators: localValidators(await schemaSet()),
      fetch: () => Promise.reject(new TypeError('fetch failed'))
    })
    expect(r.fatal).toContain('Could not connect')
    expect(r.requests).toHaveLength(1)
  })
})

describe('APIs that ask for a login', () => {
  it('reports an .htaccess / Basic auth prompt as an error and stops', async () => {
    const r = await checkEndpoints({
      baseUrl: 'https://lpa.example.gov.uk',
      audience: 'public',
      validators: localValidators(await schemaSet()),
      fetch: async () =>
        new Response('<h1>401 Authorization Required</h1>', {
          status: 401,
          headers: { 'www-authenticate': 'Basic realm="Restricted"', 'content-type': 'text/html' }
        })
    })
    expect(r.fatal).toContain('username and password')
    expect(r.fatal).toContain('Basic authentication')
    expect(r.requests).toHaveLength(1)
    const responds = r.checks.find((c) => c.row === 'endpoint')
    expect(responds?.state).toBe('fail')
    expect(responds?.detail).toContain('.htaccess')
  })
})
