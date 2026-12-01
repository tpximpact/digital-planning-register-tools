import { BLOCKS } from '../blocks'
import type { SchemaSet } from '../schema-set'
import type { BlockId, BlockResult, CellState, DocumentResult, Issue, Level, Target } from '../types'
import {
  getAt,
  validateEnvelope,
  validateFragment,
  validateValue,
  type EnvelopeKind,
  type FragmentBlock
} from '../validate'
import { ENDPOINT, fullPath, type Audience, type EndpointSpec, type PathOptions } from './manifest'

/**
 * Tiers (schema-notes.md, "A validator UI structured in the way I think"):
 *  1. endpoint  – do you have all the endpoints?
 *  2. behaviour – does each endpoint accept these filters and behave this way?
 *     wrapper   – is every response an ApiResponse envelope?
 *  3. data      – is the data valid, per level?
 */
export type Row = 'endpoint' | 'behaviour' | 'wrapper' | 'data'
export type CheckState = 'pass' | 'warn' | 'fail' | 'skip'

export interface Check {
  id: string
  row: Row
  block: BlockId
  endpoint: string
  label: string
  state: CheckState
  detail?: string
  /** Proposed rules are not yet written down in the standard */
  proposed?: boolean
  /** Behaviour checks: the query parameter (filter) this check exercises, e.g. "page" or "reference" */
  param?: string
  requestId?: string
}

export interface RequestRecord {
  id: string
  endpoint: string
  purpose: string
  url: string
  status: number
  ms: number
  error?: string
  /** Set when the API asked for a username and password (HTTP 401, e.g. an .htaccess login) */
  signIn?: string
  body?: unknown
  /** Validation of this response, when it carried data */
  document?: DocumentResult
  fragment?: BlockResult
  envelope?: Issue[]
}

export interface DataCell {
  levels: [CellState, CellState, CellState]
  achieved: Level | null
  /** How many records / responses this is based on */
  samples: number
}

export interface EndpointReport {
  kind: 'dpr-conformance-report'
  version: 1
  baseUrl: string
  audience: Audience
  target: Target
  /** Only when the API does not use the standard paths */
  paths?: PathOptions
  startedAt: string
  finishedAt?: string
  ids: Partial<Record<'applicationId' | 'documentId' | 'publicCommentId' | 'specialistId', string>>
  requests: RequestRecord[]
  checks: Check[]
  data: Record<BlockId, DataCell>
  /** Set when the run could not continue (e.g. API unreachable) */
  fatal?: string
}

/** Validation, possibly running elsewhere (a Web Worker in the browser) */
export interface Validators {
  document(value: unknown, target: Target, wrapper: 'apiResponse' | 'apiResponsePaginated'): Promise<DocumentResult>
  envelope(value: unknown, kind: EnvelopeKind): Promise<Issue[]>
  fragment(target: Target, block: FragmentBlock, kind: 'list' | 'item', data: unknown): Promise<BlockResult>
  enumValues(target: Target, definition: string): Promise<string[]>
}

export const localValidators = (set: SchemaSet): Validators => ({
  document: async (value, target, wrapper) => validateValue(set, value, { target, wrapper }),
  envelope: async (value, kind) => validateEnvelope(set, value, kind),
  fragment: async (target, block, kind, data) => validateFragment(set, target, block, kind, data),
  enumValues: async (target, name) => set.enumValues(target, name)
})

export interface CheckOptions {
  baseUrl: string
  audience: Audience
  /** For the public API: check data against the full published schema (default) or the DPR minimum */
  publicTarget?: Extract<Target, 'published' | 'dpr'>
  /** Where the endpoints live; defaults to the standard /api/@next and /public */
  paths?: PathOptions
  headers?: Record<string, string>
  /** Use this application instead of the first one listed */
  applicationId?: string
  validators: Validators
  /** Defaults to global fetch; the browser passes one that can go via a proxy */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  /** Pause between requests, to be gentle with rate-limited APIs */
  delayMs?: number
  onUpdate?: (report: EndpointReport) => void
  signal?: AbortSignal
}

const emptyData = (): Record<BlockId, DataCell> =>
  Object.fromEntries(BLOCKS.map((b) => [b.id, { levels: ['na', 'na', 'na'], achieved: null, samples: 0 }])) as unknown as Record<BlockId, DataCell>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Run every check against an API. Never writes: GET requests only.
 */
export const checkEndpoints = async (opts: CheckOptions): Promise<EndpointReport> => {
  const target: Target = opts.audience === 'public' ? (opts.publicTarget ?? 'published') : 'full'
  const base = opts.baseUrl.replace(/\/+$/, '')
  const doFetch = opts.fetch ?? ((url, init) => fetch(url, init))
  const v = opts.validators
  const report: EndpointReport = {
    kind: 'dpr-conformance-report',
    version: 1,
    baseUrl: base,
    audience: opts.audience,
    target,
    ...(opts.paths ? { paths: opts.paths } : {}),
    startedAt: new Date().toISOString(),
    ids: {},
    requests: [],
    checks: [],
    data: emptyData()
  }
  const blockSamples: Record<BlockId, BlockResult[]> = {
    application: [],
    submission: [],
    documents: [],
    publicComments: [],
    specialistComments: []
  }
  const update = () => {
    report.data = aggregate(blockSamples)
    opts.onUpdate?.(structuredClone(report))
  }
  let n = 0

  const url = (spec: EndpointSpec, ids: Record<string, string>, query: Record<string, string | number> = {}) => {
    let path = fullPath(spec, opts.audience, opts.paths)
    for (const [k, val] of Object.entries(ids)) path = path.replace(`{${k}}`, encodeURIComponent(val))
    const qs = new URLSearchParams(Object.entries(query).map(([k, val]) => [k, String(val)])).toString()
    return `${base}${path}${qs ? `?${qs}` : ''}`
  }

  const request = async (spec: EndpointSpec, purpose: string, href: string): Promise<RequestRecord> => {
    if (opts.signal?.aborted) throw new Error('Cancelled')
    if (n > 0 && opts.delayMs) await sleep(opts.delayMs)
    const rec: RequestRecord = { id: `r${++n}`, endpoint: spec.id, purpose, url: href, status: 0, ms: 0 }
    const t0 = performance.now()
    try {
      const res = await doFetch(href, { headers: { accept: 'application/json', ...opts.headers }, signal: opts.signal })
      rec.status = res.status
      if (res.status === 401 || res.status === 407) {
        // The local proxy renames the header so the browser doesn't pop up a login box
        const scheme = res.headers.get('www-authenticate') ?? res.headers.get('x-upstream-www-authenticate') ?? ''
        rec.signIn = scheme.split(/\s/)[0] || 'unknown'
        rec.error = signInMessage(rec.signIn)
      }
      const text = await res.text()
      try {
        rec.body = text ? JSON.parse(text) : undefined
      } catch {
        if (!rec.signIn) rec.error = `The response was not JSON (${res.headers.get('content-type') ?? 'no content type'})`
        rec.body = text.slice(0, 2000)
      }
    } catch (e) {
      rec.error =
        e instanceof Error && e.name === 'AbortError'
          ? 'Cancelled'
          : 'Could not connect. The server may be down, or (in a browser) it does not allow cross-origin requests (CORS).'
    }
    rec.ms = Math.round(performance.now() - t0)
    report.requests.push(rec)
    return rec
  }

  const check = (c: Omit<Check, 'id'>) => {
    report.checks.push({ ...c, id: `c${report.checks.length + 1}` })
    update()
  }

  /** Tier 1 + wrapper + data for one endpoint call */
  const fetchEndpoint = async (spec: EndpointSpec, ids: Record<string, string>, query: Record<string, string | number> = {}) => {
    const rec = await request(spec, 'Fetch', url(spec, ids, query))
    const exists = rec.status >= 200 && rec.status < 300 && rec.body !== undefined && !rec.error
    check({
      row: 'endpoint',
      block: spec.block,
      endpoint: spec.id,
      label: `${spec.label} endpoint responds`,
      state: exists ? 'pass' : 'fail',
      detail: exists
        ? `${rec.status} in ${rec.ms} ms`
        : rec.signIn
          ? rec.error
          : rec.status === 404
          ? 'Not found (404): this endpoint does not exist'
          : rec.status === 0
            ? rec.error
            : `Returned ${rec.status}${rec.error ? `. ${rec.error}` : ''}`,
      requestId: rec.id
    })
    if (!exists) return { rec, ok: false as const }

    const fragmentBlock = spec.block === 'application' ? undefined : (spec.block as FragmentBlock)
    const envelopeKind: EnvelopeKind =
      spec.kind === 'item' ? 'apiResponse' : fragmentBlock && fragmentBlock !== 'documents' ? 'apiResponsePaginatedObject' : 'apiResponsePaginated'
    rec.envelope = await v.envelope(rec.body, envelopeKind)
    check({
      row: 'wrapper',
      block: spec.block,
      endpoint: spec.id,
      label: `${spec.label} response is an ApiResponse${spec.kind === 'list' ? ' with pagination' : ''}`,
      state: rec.envelope.length === 0 ? 'pass' : 'fail',
      detail: rec.envelope.map((i) => `${i.pointer || '(root)'}: ${i.message}`).join('\n') || undefined,
      requestId: rec.id
    })

    let data = (rec.body as Record<string, unknown> | undefined)?.data
    let documentInput = rec.body
    // Not wrapped at all: still check what came back, so the LPA sees both problems
    if (data === undefined && rec.envelope.length > 0 && rec.body && typeof rec.body === 'object') {
      data = rec.body
      documentInput = { data: rec.body }
    }
    if (data === null || data === undefined) {
      check({ row: 'data', block: spec.block, endpoint: spec.id, label: `${spec.label} returns data`, state: 'fail', detail: '"data" is empty', requestId: rec.id })
      return { rec, ok: false as const }
    }

    if (!fragmentBlock) {
      rec.document = await v.document(documentInput, target, spec.kind === 'list' ? 'apiResponsePaginated' : 'apiResponse')
      for (const app of rec.document.applications) for (const b of app.blocks) if (b.levels[0] !== 'absent') blockSamples[b.block].push(b)
      const levels = rec.document.applications.map((a) => a.achieved)
      check({
        row: 'data',
        block: 'application',
        endpoint: spec.id,
        label: `${spec.label}: ${rec.document.applications.length} record(s) checked`,
        state: levels.every((l) => l === 2) ? 'pass' : levels.every((l) => l !== null && l >= 1) ? 'warn' : 'fail',
        detail: rec.document.applications
          .map((a) => `${a.reference ?? a.base}: ${a.achieved === null ? 'below Level 0' : `Level ${a.achieved}`}`)
          .join('\n'),
        requestId: rec.id
      })
    } else {
      rec.fragment = await v.fragment(target, fragmentBlock, spec.kind, data)
      blockSamples[fragmentBlock].push(rec.fragment)
      const a = rec.fragment.achieved
      check({
        row: 'data',
        block: fragmentBlock,
        endpoint: spec.id,
        label: `${spec.label}: ${a === null ? 'below Level 0' : `Level ${a}`}`,
        state: a === 2 ? 'pass' : a === 1 ? 'warn' : 'fail',
        detail: rec.fragment.issues.filter((i) => i.severity !== 'info').slice(0, 8).map((i) => `${i.pointer}: ${i.message}`).join('\n') || undefined,
        requestId: rec.id
      })
    }
    return { rec, ok: true as const, data }
  }

  /** A behaviour check: one request and a rule about its response */
  const behaviour = async (
    spec: EndpointSpec,
    label: string,
    ids: Record<string, string>,
    query: Record<string, string | number>,
    rule: (rec: RequestRecord) => { state: CheckState; detail?: string },
    extra: { proposed?: boolean; param?: string } = {}
  ) => {
    const rec = await request(spec, label, url(spec, ids, query))
    const r = rec.error && rec.status === 0 ? { state: 'fail' as const, detail: rec.error } : rule(rec)
    check({ row: 'behaviour', block: spec.block, endpoint: spec.id, label, proposed: extra.proposed ?? false, ...(extra.param ? { param: extra.param } : {}), requestId: rec.id, ...r })
  }

  const dataOf = (rec: RequestRecord) => (rec.body as Record<string, unknown> | undefined)?.data
  const paginationOf = (rec: RequestRecord) => (rec.body as Record<string, unknown> | undefined)?.pagination as Record<string, unknown> | undefined
  const okStatus = (rec: RequestRecord) => rec.status >= 200 && rec.status < 300
  const statusRule = (rec: RequestRecord) =>
    okStatus(rec) ? { state: 'pass' as const, detail: `${rec.status}` } : { state: 'fail' as const, detail: `Returned ${rec.status}` }

  /** Shared list behaviour: page size, paging past the end, sort/order values */
  const listBehaviour = async (
    spec: EndpointSpec,
    ids: Record<string, string>,
    items: (data: unknown) => unknown[] | undefined,
    firstPagination: Record<string, unknown> | undefined
  ) => {
    let firstOfPage1: unknown
    await behaviour(
      spec,
      'resultsPerPage=1 returns at most 1 result',
      ids,
      { page: 1, resultsPerPage: 1 },
      (rec) => {
        const list = items(dataOf(rec))
        if (!okStatus(rec)) return { state: 'fail', detail: `Returned ${rec.status}` }
        if (!list) return { state: 'fail', detail: NO_LIST }
        firstOfPage1 = list[0]
        const rpp = paginationOf(rec)?.resultsPerPage
        if (list.length > 1) return { state: 'fail', detail: `Returned ${list.length} results: the page size was ignored` }
        if (rpp !== undefined && rpp !== 1) return { state: 'warn', detail: `Returned 1 result but pagination.resultsPerPage says ${String(rpp)}` }
        return { state: 'pass' }
      },
      { param: 'resultsPerPage' }
    )

    await behaviour(
      spec,
      'page=2 returns the next results',
      ids,
      { page: 2, resultsPerPage: 1 },
      (rec) => {
        if (rec.status === 404) return { state: 'warn', detail: 'Returned 404. The proposed rule for a page past the end is 200 with an empty list.' }
        const list = items(dataOf(rec))
        if (!okStatus(rec)) return { state: 'fail', detail: `Returned ${rec.status}` }
        if (!list) return { state: 'fail', detail: NO_LIST }
        if (list.length > 1) return { state: 'fail', detail: `Returned ${list.length} results for 1 per page: paging was ignored` }
        if (list.length === 1 && firstOfPage1 !== undefined && JSON.stringify(list[0]) === JSON.stringify(firstOfPage1))
          return { state: 'fail', detail: 'Page 2 returned the same result as page 1: the page number was ignored' }
        return { state: 'pass', detail: list.length === 0 ? 'Empty: only one result in total' : undefined }
      },
      { param: 'page' }
    )

    const totalPages = typeof firstPagination?.totalPages === 'number' ? firstPagination.totalPages : 1
    await behaviour(
      spec,
      'A page past the end returns an empty list',
      ids,
      { page: totalPages + 1, resultsPerPage: 10 },
      (rec) => {
        if (rec.status === 404) return { state: 'warn', detail: 'Returned 404. The proposed rule is 200 with an empty list.' }
        if (!okStatus(rec)) return { state: 'fail', detail: `Returned ${rec.status}` }
        const list = items(dataOf(rec))
        if (!list) return { state: 'fail', detail: NO_LIST }
        return list.length === 0 ? { state: 'pass' } : { state: 'fail', detail: `Returned ${list.length} results` }
      },
      { proposed: true, param: 'page' }
    )

    for (const p of spec.query.filter((q) => q.kind === 'sortBy')) {
      for (const value of p.values ?? []) {
        await behaviour(spec, `Accepts sortBy=${value}`, ids, { sortBy: value }, statusRule, { param: 'sortBy' })
      }
    }
    const order = spec.query.find((q) => q.kind === 'orderBy')
    for (const value of order?.values ?? []) {
      await behaviour(spec, `Accepts orderBy=${value}`, ids, { orderBy: value }, statusRule, { param: 'orderBy' })
    }
  }

  // -------------------------------------------------------------------------
  // Applications
  // -------------------------------------------------------------------------
  const appsSpec = ENDPOINT.applications
  const apps = await fetchEndpoint(appsSpec, {}, { page: 1, resultsPerPage: 10 })
  // Nothing else can be checked if we can't connect, or if every request would ask for a login
  if (apps.rec.status === 0 || apps.rec.signIn) {
    report.fatal = apps.rec.error
    report.finishedAt = new Date().toISOString()
    update()
    return report
  }
  const appList = apps.ok && Array.isArray(apps.data) ? (apps.data as unknown[]) : []
  const firstApp = appList[0]
  const firstRef = getAt(firstApp, '/data/application/reference').value
  const applicationId = opts.applicationId ?? (typeof firstRef === 'string' ? firstRef : undefined)
  if (applicationId) report.ids.applicationId = applicationId

  if (apps.ok) {
    await listBehaviour(appsSpec, {}, (d) => (Array.isArray(d) ? d : undefined), paginationOf(apps.rec))
    if (typeof firstRef === 'string') {
      await behaviour(appsSpec, `reference=${firstRef} finds that application`, {}, { reference: firstRef }, (rec) => {
        const list = dataOf(rec)
        if (!okStatus(rec) || !Array.isArray(list)) return { state: 'fail', detail: `Returned ${rec.status}` }
        const refs = list.map((a) => getAt(a, '/data/application/reference').value)
        if (refs.length === 0) return { state: 'fail', detail: 'No results' }
        return refs.every((r) => r === firstRef)
          ? { state: 'pass' }
          : { state: 'fail', detail: `Also returned ${refs.filter((r) => r !== firstRef).length} other application(s): the filter was ignored` }
      }, { param: 'reference' })
      await behaviour(
        appsSpec,
        `query=${firstRef} finds that application`,
        {},
        { query: firstRef },
        (rec) => {
          const list = dataOf(rec)
          if (!okStatus(rec) || !Array.isArray(list)) return { state: 'fail', detail: `Returned ${rec.status}` }
          const refs = list.map((a) => getAt(a, '/data/application/reference').value)
          return refs.includes(firstRef) ? { state: 'pass', detail: `${refs.length} result(s)` } : { state: 'fail', detail: 'The application was not in the results: searching by its reference should find it' }
        },
        { param: 'query' }
      )
    }
    await behaviour(appsSpec, 'orderBy=asc and desc give opposite orders', {}, { sortBy: 'publishedAt', orderBy: 'asc', resultsPerPage: 10 }, (rec) => {
      const list = dataOf(rec)
      if (!okStatus(rec) || !Array.isArray(list)) return { state: 'fail', detail: `Returned ${rec.status}` }
      const dates = list.map((a) => getAt(a, '/data/application/publishedAt').value).filter((d): d is string => typeof d === 'string')
      if (dates.length < 2) return { state: 'skip', detail: 'Not enough applications with publishedAt to tell' }
      const sorted = dates.every((d, i) => i === 0 || (dates[i - 1] ?? '') <= d)
      return sorted ? { state: 'pass' } : { state: 'fail', detail: 'sortBy=publishedAt&orderBy=asc is not in ascending date order' }
    }, { param: 'orderBy' })
  } else {
    skipRow(report, appsSpec, 'behaviour', 'Applications endpoint did not respond')
  }

  // Single application
  const appSpec = ENDPOINT.application
  if (applicationId) {
    await fetchEndpoint(appSpec, { applicationId })
    await notFound(appSpec, { applicationId: 'dpr-conformance-check-does-not-exist' })
  } else {
    skipAll(report, appSpec, 'No application to test with: the list was empty or had no reference')
  }

  // -------------------------------------------------------------------------
  // Documents and comments (need an application)
  // -------------------------------------------------------------------------
  interface Sub {
    list: EndpointSpec
    item: EndpointSpec
    idKey: 'documentId' | 'publicCommentId' | 'specialistId'
    items: (data: unknown) => unknown[] | undefined
  }
  const subs: Sub[] = [
    { list: ENDPOINT.documents, item: ENDPOINT.document, idKey: 'documentId', items: (d) => (Array.isArray(d) ? d : undefined) },
    { list: ENDPOINT.publicComments, item: ENDPOINT.publicComment, idKey: 'publicCommentId', items: (d) => arrayAt(d, '/comments') },
    { list: ENDPOINT.specialistComments, item: ENDPOINT.specialist, idKey: 'specialistId', items: (d) => arrayAt(d, '/comments') }
  ]

  for (const sub of subs) {
    if (!applicationId) {
      skipAll(report, sub.list, 'No application to test with')
      skipAll(report, sub.item, 'No application to test with')
      continue
    }
    const ids = { applicationId }
    const res = await fetchEndpoint(sub.list, ids, { page: 1, resultsPerPage: 10 })
    if (!res.ok) {
      skipRow(report, sub.list, 'behaviour', `${sub.list.label} endpoint did not respond`)
      skipAll(report, sub.item, `${sub.list.label} endpoint did not respond`)
      continue
    }
    const list = sub.items(res.data) ?? []
    await listBehaviour(sub.list, ids, sub.items, paginationOf(res.rec))

    // Filters with values we can predict
    for (const p of sub.list.query) {
      if (p.kind !== 'filter' || !p.valuesFrom) continue
      const values = await v.enumValues(target, p.valuesFrom)
      const value = values[0]
      if (!value) continue
      await behaviour(sub.list, `${p.name}=${value} only returns matching results`, ids, { [p.name]: value }, (rec) => {
        const got = sub.items(dataOf(rec))
        if (!okStatus(rec)) return { state: 'fail', detail: `Returned ${rec.status}` }
        if (!got) return { state: 'fail', detail: NO_LIST }
        const field = p.name
        const wrong = got.filter((c) => {
          const f = (c as Record<string, unknown>)?.[field]
          return Array.isArray(f) ? !f.includes(value) : f !== undefined && f !== value
        })
        return wrong.length === 0 ? { state: 'pass', detail: `${got.length} result(s)` } : { state: 'fail', detail: `${wrong.length} result(s) did not match: the filter was ignored` }
      }, { param: p.name })
    }
    if (sub.list.query.some((q) => q.kind === 'dateFrom')) {
      await behaviour(sub.list, 'publishedAtFrom in the future returns nothing', ids, { publishedAtFrom: '2999-01-01' }, (rec) => {
        const got = sub.items(dataOf(rec))
        if (!okStatus(rec)) return { state: 'fail', detail: `Returned ${rec.status}` }
        if (!got) return { state: 'fail', detail: NO_LIST }
        return got.length === 0 ? { state: 'pass' } : { state: 'fail', detail: `Returned ${got.length} result(s): the date filter was ignored` }
      }, { param: 'publishedAtFrom' })
    }

    // Single item
    const firstId = (list[0] as Record<string, unknown> | undefined)?.id
    if (firstId === undefined || firstId === null) {
      skipAll(report, sub.item, `No ${sub.list.label.toLowerCase()} to test with`)
      continue
    }
    report.ids[sub.idKey] = String(firstId)
    await fetchEndpoint(sub.item, { ...ids, [sub.idKey]: String(firstId) })
    await notFound(sub.item, { ...ids, [sub.idKey]: '999999999' })
  }

  report.finishedAt = new Date().toISOString()
  update()
  return report

  async function notFound(spec: EndpointSpec, ids: Record<string, string>) {
    await behaviour(spec, 'An unknown ID returns 404', ids, {}, (rec) => {
      if (rec.status === 404) return { state: 'pass' }
      const data = dataOf(rec)
      if (okStatus(rec) && data === null) return { state: 'warn', detail: `Returned ${rec.status} with data: null. Expected 404.` }
      return { state: 'fail', detail: `Returned ${rec.status}${data ? ' with data' : ''}` }
    })
  }
}

/** Why an HTTP login (e.g. .htaccess / Basic auth) is a failure, in plain English */
export const signInMessage = (scheme: string) =>
  `This API asks for a username and password (HTTP 401${scheme && scheme !== 'unknown' ? `, ${scheme} authentication` : ''}, for example an .htaccess login). ` +
  'The Planning Register and other tools cannot sign in like this, so the API must be open without a login. ' +
  'If access needs controlling, use an API key header (x-api-key) instead.'

const NO_LIST = 'No list found in "data" (is the response wrapped in ApiResponse?)'

const arrayAt = (d: unknown, pointer: string) => {
  const at = getAt(d, pointer)
  return at.found && Array.isArray(at.value) ? at.value : undefined
}

const skipRow = (report: EndpointReport, spec: EndpointSpec, row: Row, detail: string) =>
  report.checks.push({ id: `c${report.checks.length + 1}`, row, block: spec.block, endpoint: spec.id, label: `${spec.label}: not tested`, state: 'skip', detail })

const skipAll = (report: EndpointReport, spec: EndpointSpec, detail: string) => {
  for (const row of ['endpoint', 'wrapper', 'behaviour', 'data'] as Row[]) skipRow(report, spec, row, detail)
}

/** Combine every sample of a block into one cell: a level is met only if every sample meets it */
const aggregate = (samples: Record<BlockId, BlockResult[]>): Record<BlockId, DataCell> =>
  Object.fromEntries(
    BLOCKS.map((b) => {
      const list = samples[b.id]
      if (list.length === 0) return [b.id, { levels: ['na', 'na', 'na'], achieved: null, samples: 0 }]
      const levels = [0, 1, 2].map((l) =>
        list.every((r) => r.levels[l] === 'pass') ? 'pass' : 'fail'
      ) as [CellState, CellState, CellState]
      const achieved = list.some((r) => r.achieved === null)
        ? null
        : (Math.min(...list.map((r) => r.achieved as number)) as Level)
      return [b.id, { levels, achieved, samples: list.length }]
    })
  ) as Record<BlockId, DataCell>

/** Combine checks for one grid cell */
export const cellState = (checks: Check[]): CheckState | 'na' => {
  if (checks.length === 0) return 'na'
  const real = checks.filter((c) => c.state !== 'skip')
  if (real.length === 0) return 'skip'
  if (real.every((c) => c.state === 'pass')) return 'pass'
  if (real.every((c) => c.state === 'fail')) return 'fail'
  return 'warn'
}
