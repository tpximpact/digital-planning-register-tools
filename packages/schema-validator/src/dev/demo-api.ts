/**
 * A tiny fake LPA API for trying the endpoint checker, built from the upstream
 * examples. Two flavours:
 *
 *  - good:   follows the contract (filters, paging, 404s, redaction)
 *  - broken: the kinds of mistakes we see in practice
 *
 * Served by the Vite dev/preview server at /__demo/good and /__demo/broken,
 * and used directly by the tests.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const require = createRequire(import.meta.url)
const example = (path: string): Json =>
  JSON.parse(readFileSync(require.resolve(`digital-planning-data-schemas/examples/${path}`), 'utf8'))

const PUBLISHED = 'postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'
const FULL = 'postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'

/** Three applications per audience, published on different days */
const makeApplications = (base: Json): Json[] =>
  ['DEMO-24-0001', 'DEMO-24-0002', 'DEMO-24-0003'].map((reference, i) => {
    const app = structuredClone(base)
    app.data.application.reference = reference
    app.data.application.publishedAt = `2024-0${i + 2}-19T15:54:31.021Z`
    app.data.validation.receivedAt = `2024-0${i + 2}-18T15:54:31.021Z`
    return app
  })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }
  })

const page = <T>(items: T[], q: URLSearchParams) => {
  const resultsPerPage = Math.max(1, Number(q.get('resultsPerPage') ?? 10) || 10)
  const currentPage = Math.max(1, Number(q.get('page') ?? 1) || 1)
  const totalPages = Math.max(1, Math.ceil(items.length / resultsPerPage))
  return {
    items: items.slice((currentPage - 1) * resultsPerPage, currentPage * resultsPerPage),
    pagination: { resultsPerPage, currentPage, totalPages, totalResults: items.length, totalAvailableItems: items.length }
  }
}

const dateOf = (item: Json): string =>
  item?.metadata?.publishedAt ?? item?.data?.application?.publishedAt ?? item?.firstConsultedAt ?? ''

const sortItems = (items: Json[], q: URLSearchParams, key: (i: Json) => string) => {
  const sorted = [...items].sort((a, b) => key(a).localeCompare(key(b)))
  return q.get('orderBy') === 'asc' ? sorted : sorted.reverse()
}

const inRange = (item: Json, q: URLSearchParams) => {
  const d = dateOf(item).slice(0, 10)
  const from = q.get('publishedAtFrom')
  const to = q.get('publishedAtTo')
  return (!from || d >= from) && (!to || d <= to)
}

const notFound = () => json({ data: null, status: { code: 404, message: 'Not found' } }, 404)
const ok = (data: unknown, pagination?: unknown) =>
  json({ data, ...(pagination ? { pagination } : {}), status: { code: 200, message: 'OK' } })

// ---------------------------------------------------------------------------

const good = (audience: 'public' | 'private', path: string, q: URLSearchParams): Response => {
  const apps = makeApplications(example(audience === 'public' ? PUBLISHED : FULL))
  const parts = path.split('/').filter(Boolean)
  // applications
  if (parts.length === 0) {
    let list = apps
    const ref = q.get('reference')
    if (ref) list = list.filter((a) => a.data.application.reference === ref)
    const query = q.get('query')?.toLowerCase()
    if (query) {
      list = list.filter((a) =>
        `${a.data.application.reference} ${a.submission?.data?.proposal?.description ?? ''}`.toLowerCase().includes(query)
      )
    }
    const sortKey = q.get('sortBy') === 'receivedAt' ? (a: Json) => a.data.validation.receivedAt : (a: Json) => a.data.application.publishedAt
    const { items, pagination } = page(sortItems(list, q, sortKey), q)
    return ok(items, pagination)
  }
  const app = apps.find((a) => a.data.application.reference === decodeURIComponent(parts[0] ?? ''))
  if (!app) return notFound()
  if (parts.length === 1) return ok(app)

  const [, section, id] = parts
  if (section === 'documents') {
    let files: Json[] = (app.files ?? []).filter((f: Json) => inRange(f, q))
    const name = q.get('name')?.toLowerCase()
    if (name) files = files.filter((f) => String(f.name).toLowerCase().includes(name))
    const type = q.get('type')
    if (type) files = files.filter((f) => (Array.isArray(f.type) ? f.type.includes(type) : f.type === type))
    if (id) return files.find((f) => String(f.id) === id) ? ok(files.find((f) => String(f.id) === id)) : notFound()
    const sorted = sortItems(files, q, q.get('sortBy') === 'name' ? (f) => String(f.name) : dateOf)
    const { items, pagination } = page(sorted, q)
    return ok(items, pagination)
  }
  if (section === 'publicComments' || section === 'specialistComments') {
    const block: Json | undefined = app.comments?.[section === 'publicComments' ? 'public' : 'specialist']
    if (!block) return ok({ comments: [], summary: { totalComments: 0, sentiment: {} } }, page([], q).pagination)
    let comments: Json[] = block.comments.filter((c: Json) => inRange(c, q))
    const sentiment = q.get('sentiment')
    if (sentiment) {
      comments = comments.filter((c) =>
        section === 'publicComments' ? c.sentiment === sentiment : (c.comments ?? []).some((s: Json) => s.sentiment === sentiment)
      )
    }
    const query = q.get('query')?.toLowerCase()
    if (query) comments = comments.filter((c) => JSON.stringify(c).toLowerCase().includes(query))
    if (id) return comments.find((c) => String(c.id) === id) ? ok(comments.find((c) => String(c.id) === id)) : notFound()
    const { items, pagination } = page(sortItems(comments, q, dateOf), q)
    return ok({ ...block, comments: items }, pagination)
  }
  return notFound()
}

/** The same API with the mistakes the checker should find */
const broken = (audience: 'public' | 'private', path: string, _q: URLSearchParams): Response => {
  const parts = path.split('/').filter(Boolean)
  const apps = makeApplications(example(audience === 'public' ? PUBLISHED : FULL)).map((a, i) => {
    if (i === 1) {
      a.data.application.stage = 'assesment' // typo in an enum
      a.data.validation.receivedAt = '18/03/2024' // UK date, not ISO 8601
      a.data.application.decisionType = 'delegated' // field not in the standard
    }
    if (i === 2) delete a.data.application.status // missing DPR field
    a.files = (a.files ?? []).map((f: Json) => {
      const { name: nmae, redactedUrl: url, ...rest } = f
      return { ...rest, nmae, url } // typo + unredacted URL field
    })
    return a
  })
  if (parts.length === 0) {
    // Ignores page size, filters and sorting; pagination is incomplete
    return json({ data: apps, pagination: { resultsPerPage: 10, currentPage: 1 } })
  }
  const app = apps.find((a) => a.data.application.reference === decodeURIComponent(parts[0] ?? ''))
  // Unknown IDs come back as 200 with no data
  if (!app) return json({ data: null })
  if (parts.length === 1) return json({ data: app })
  const [, section, id] = parts
  if (section === 'documents') {
    if (id) return json({ data: app.files.find((f: Json) => String(f.id) === id) ?? null })
    return json(app.files) // not wrapped in ApiResponse at all
  }
  if (section === 'publicComments') return new Response('Not Found', { status: 404 }) // endpoint missing
  if (section === 'specialistComments') {
    const block = structuredClone(app.comments.specialist)
    for (const s of block.comments) for (const c of s.comments) c.comment = c.commentRedacted // unredacted text
    if (id) return json({ data: block.comments.find((c: Json) => String(c.id) === id) ?? null })
    return json({ data: block, pagination: { resultsPerPage: 10, currentPage: 1, totalPages: 1, totalResults: block.comments.length } })
  }
  return notFound()
}

export type DemoFlavour = 'good' | 'broken'

/**
 * Handle a request whose path starts after the demo prefix, e.g.
 * `/api/@next/public/applications?page=1`
 */
export const handleDemo = (flavour: DemoFlavour, url: URL): Response => {
  const m = url.pathname.match(/^\/api\/@next(\/public)?\/applications(\/.*)?$/)
  if (!m) return new Response('Not Found', { status: 404 })
  const audience = m[1] ? 'public' : 'private'
  return (flavour === 'good' ? good : broken)(audience, m[2] ?? '', url.searchParams)
}

/** A fetch() that talks to the demo API without a server (for tests and the CLI) */
export const demoFetch = async (input: string): Promise<Response> => {
  const url = new URL(input)
  const m = url.pathname.match(/^\/__demo\/(good|broken)(\/.*)$/)
  if (!m) return new Response('Not Found', { status: 404 })
  url.pathname = m[2] ?? '/'
  return handleDemo(m[1] as DemoFlavour, url)
}
