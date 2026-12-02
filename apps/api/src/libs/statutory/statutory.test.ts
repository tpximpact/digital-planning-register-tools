import { afterAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { readFileSync } from 'fs'

const example = JSON.parse(
  readFileSync(
    Bun.resolveSync(
      'digital-planning-data-schemas/examples/postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json',
      import.meta.dir
    ),
    'utf8'
  )
)

const withReference = (reference: string) => ({
  ...example,
  data: {
    ...example.data,
    application: { ...example.data.application, reference }
  }
})

// The bops handler, as the app sees it. Replaced per test.
const bops = {
  fetchAllApplications: mock(async (..._args: unknown[]) => ({})),
  fetchApplication: mock(async (..._args: unknown[]) => ({}))
}
mock.module('@dpr/handler-bops', () => ({
  fetchAllApplications: (...args: unknown[]) =>
    bops.fetchAllApplications(...args),
  fetchApplication: (...args: unknown[]) => bops.fetchApplication(...args),
  fetchAllApplicationDocuments: async () => ({}),
  fetchAllApplicationPublicComments: async () => ({}),
  fetchAllApplicationSpecialistComments: async () => ({}),
  fetchApplicationSpecialistComment: async () => ({})
}))

const { app } = await import('../../app')

const API_URL = 'https://lpa.example/api'
process.env.TESTCOUNCIL_API_URL = API_URL

/** The client's own API, for the external handler */
const upstream = (url: string) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  const { pathname, searchParams } = new URL(url)
  if (pathname === '/api/public/applications') {
    const page = Number(searchParams.get('page'))
    // list items come without the submission, as they often do
    const { submission: _submission, ...withoutSubmission } =
      withReference(`APP-${page}`)
    return json({
      data: [withoutSubmission],
      pagination: {
        currentPage: page,
        totalPages: 2,
        resultsPerPage: 50,
        totalResults: 2
      },
      status: { code: 200, message: 'OK' }
    })
  }
  const single = /^\/api\/public\/applications\/([^/]+)$/.exec(pathname)
  if (single?.[1] && single[1].startsWith('APP-')) {
    return json({
      data: withReference(single[1]),
      status: { code: 200, message: 'OK' }
    })
  }
  return json({ data: null, status: { code: 404, message: 'Not Found' } }, 404)
}

const fetchSpy = spyOn(globalThis, 'fetch')

beforeEach(() => {
  fetchSpy.mockReset()
  fetchSpy.mockImplementation((async (input: RequestInfo | URL) =>
    upstream(String(input instanceof Request ? input.url : input))) as typeof fetch)
})

afterAll(() => {
  fetchSpy.mockRestore()
})

const get = (path: string, handler = 'external', client = 'testcouncil') =>
  app().handle(
    new Request(`http://localhost${path}`, {
      headers: {
        'x-client': client,
        'x-service': 'test',
        'x-handler': handler
      }
    })
  )

describe('GET /api/@next/public/statutory', () => {
  it('lists the datasets with record counts across all published applications', async () => {
    const response = await get('/api/@next/public/statutory')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.title).toBe(
      'MHCLG planning application data (draft specification)'
    )
    expect(body.data.applications).toBe(2)
    const counts = Object.fromEntries(
      body.data.datasets.map((item: { dataset: string; records: number }) => [
        item.dataset,
        item.records
      ])
    )
    expect(counts).toMatchObject({
      'planning-application': 2,
      site: 2,
      'planning-application-document': 8,
      'planning-condition': 0,
      'section-106': 0
    })
    expect(body.data.datasets[0].csv).toBe(
      'http://localhost/api/@next/public/statutory/planning-application.csv'
    )
  })
})

describe('GET /api/@next/public/statutory/{dataset}', () => {
  it('returns one dataset as JSON, walking every page and fetching missing submissions', async () => {
    const response = await get(
      '/api/@next/public/statutory/planning-application'
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.status).toEqual({ code: 200, message: 'OK' })
    expect(
      body.data.map((record: { reference: string }) => record.reference)
    ).toEqual(['APP-1', 'APP-2'])
    // the description comes from the submission, fetched one by one
    expect(body.data[0].description).toBe(
      example.submission.data.proposal.description
    )
    expect(body.data[0]['application-types']).toEqual(['hh'])
    const called = fetchSpy.mock.calls.map(([input]) =>
      String(input instanceof Request ? input.url : input)
    )
    expect(called).toContain(
      `${API_URL}/public/applications?page=2&resultsPerPage=50`
    )
    expect(called).toContain(`${API_URL}/public/applications/APP-1`)
  })

  it('returns CSV with ?format=csv', async () => {
    const response = await get(
      '/api/@next/public/statutory/planning-application?format=csv'
    )
    expect(response.headers.get('content-type')).toBe(
      'text/csv; charset=utf-8'
    )
    const [header, first] = (await response.text()).split('\r\n')
    expect(header).toBe(
      'reference,name,description,application-types,site,received-date,planning-authority,officer-name,development-scale,planning-performance-agreement,withdrawn-date,linked-applications,document-url,documentation-url,notes'
    )
    expect(first).toStartWith('APP-1,,')
  })

  it('returns CSV with a .csv suffix and JSON with a .json suffix', async () => {
    const csv = await get('/api/@next/public/statutory/site.csv')
    expect(csv.headers.get('content-disposition')).toBe(
      'attachment; filename="site.csv"'
    )
    expect((await csv.text()).split('\r\n')[0]).toBe(
      'reference,name,address-text,postcode,uprns,usrns,geometry'
    )
    const json = await get('/api/@next/public/statutory/site.json')
    expect((await json.json()).data[0].reference).toBe('APP-1:site')
  })

  it('returns 404 for an unknown dataset', async () => {
    const response = await get('/api/@next/public/statutory/not-a-dataset')
    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.data).toBeNull()
    expect(body.status.detail).toContain('planning-application')
  })

  it('works through the bops handler', async () => {
    bops.fetchAllApplications.mockImplementation(async () => ({
      data: [withReference('BOPS-1')],
      pagination: { currentPage: 1, totalPages: 1 },
      status: { code: 200, message: 'OK' }
    }))
    const response = await get(
      '/api/@next/public/statutory/decision-notice',
      'bops',
      'somecouncil'
    )
    expect(response.status).toBe(200)
    expect((await response.json()).data).toEqual([])
    expect(bops.fetchAllApplications).toHaveBeenCalledWith('somecouncil', {
      page: 1,
      resultsPerPage: 50
    })
  })
})

describe('GET /api/@next/public/applications/{applicationId}/statutory', () => {
  it('previews every dataset for one application, with gaps', async () => {
    const response = await get(
      '/api/@next/public/applications/APP-7/statutory'
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.specification.name).toBe('planning-application-data')
    expect(body.data.datasets['planning-application'][0].reference).toBe(
      'APP-7'
    )
    expect(body.data.datasets['planning-application-data'][0]).toEqual({
      reference: 'APP-7:data',
      'planning-application': 'APP-7',
      'submitted-data-uri':
        'http://localhost/api/@next/public/applications/APP-7'
    })
    expect(body.data.gaps.length).toBeGreaterThan(0)
    expect(body.data.coverage.must.total).toBeGreaterThan(0)
  })

  it('returns 404 when the application does not exist', async () => {
    const response = await get(
      '/api/@next/public/applications/MISSING/statutory'
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({
      data: null,
      status: { code: 404, message: 'Not Found' }
    })
  })

  it('returns 404 through the bops handler too', async () => {
    bops.fetchApplication.mockImplementation(async () => ({
      data: null,
      status: { code: 404, message: 'Not Found', detail: 'missing' }
    }))
    const response = await get(
      '/api/@next/public/applications/NOPE/statutory',
      'bops',
      'somecouncil'
    )
    expect(response.status).toBe(404)
  })

  it('has no private equivalent', async () => {
    const response = await get('/api/@next/applications/APP-7/statutory')
    expect(response.status).toBe(404)
  })
})
