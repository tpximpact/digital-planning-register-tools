/**
 * The Guide's model: turns an endpoint report into the LPA's journey.
 *
 *  - The LPA picks what it is aiming for (TARGET_CHOICES): the DPR minimum (default), the full public
 *    standard or the full internal standard. That sets which API is checked and against which schema.
 *  - Either way, 4 steps, in order: endpoints → simple search → response wrapper → application data.
 *  - Everything else is an optional feature with the same 4 parts.
 *
 * Pure: no React, no DOM, no network. Tested against the demo APIs.
 */
import { ENDPOINT, fullPath, type Audience, type EndpointId, type PathOptions } from '../../core/endpoints/manifest'
import type { Check, CheckState, EndpointReport, RequestRecord } from '../../core/endpoints/check'
import type { DocumentResult, Target } from '../../core/types'

/* ---------- what the LPA is aiming for ---------- */

export interface TargetChoice {
  id: Target
  /** The radio label */
  label: string
  /** The hint under it */
  hint: string
  /** The name of the 4 steps' standard, e.g. "DPR minimum" */
  title: string
  /** Which API the main run checks */
  audience: Audience
}

export const TARGET_CHOICES: TargetChoice[] = [
  {
    id: 'dpr',
    label: 'DPR minimum — enough to appear on the Planning Register',
    hint: 'Your public API, with the data the Digital Planning Register needs. Start here.',
    title: 'DPR minimum',
    audience: 'public'
  },
  {
    id: 'published',
    label: 'Full public standard — PostSubmissionPublished',
    hint: 'Your public API, with everything the public standard can show.',
    title: 'Full public standard',
    audience: 'public'
  },
  {
    id: 'full',
    label: 'Full internal standard — PostSubmission',
    hint: 'Your internal (private) API, with the full data, including sensitive information.',
    title: 'Full internal standard',
    audience: 'private'
  }
]

export const targetChoice = (target: Target = 'dpr'): TargetChoice =>
  TARGET_CHOICES.find((t) => t.id === target) ?? (TARGET_CHOICES[0] as TargetChoice)

/** The options for the main run: which API, and which schema its data is checked against */
export const runOptions = (target: Target = 'dpr'): { audience: Audience; publicTarget: 'dpr' | 'published' } => ({
  audience: targetChoice(target).audience,
  publicTarget: target === 'published' ? 'published' : 'dpr'
})

/** The other API, checked on request as a feature: internal for the public targets, public for the internal one */
export const secondaryAudience = (target: Target = 'dpr'): Audience => (targetChoice(target).audience === 'public' ? 'private' : 'public')

/** pass ✓ · partial ◐ (warnings only) · fail ✕ · waiting (an earlier step failed) · notChecked · notOffered (404) */
export type Status = 'pass' | 'partial' | 'fail' | 'waiting' | 'notChecked' | 'notOffered'

export type PartId = 'endpoints' | 'filters' | 'wrapper' | 'data'

export const PART_IDS: PartId[] = ['endpoints', 'filters', 'wrapper', 'data']

/** One step of the DPR minimum, or one part of a feature */
export interface Part {
  id: PartId
  /** 1-based position */
  n: number
  title: string
  /** The question this part answers, in plain English */
  question: string
  status: Status
  /** The step this one waits on (when status is waiting) */
  waitingOn?: number
  checks: Check[]
  /** Requests whose data was checked (data parts), to show as fix cards */
  responses: RequestRecord[]
  /** Shown instead of checks, e.g. "The same as step 3 of the DPR minimum" */
  note?: string
}

export interface MinimumResult {
  steps: Part[]
  passed: number
  compliant: boolean
  /** What the steps are for, e.g. "DPR minimum" */
  title: string
  target: Target
  /** What to do next, in one sentence */
  next: string
}

export type FeatureId = 'advancedSearch' | 'documents' | 'publicComments' | 'specialistComments' | 'publishedSchema' | 'internal' | 'publicApi'

export type FeatureStatus = 'compliant' | 'problems' | 'notOffered' | 'notChecked'

export interface FeatureResult {
  id: FeatureId
  title: string
  summary: string
  status: FeatureStatus
  /** One line under the status, e.g. "2 problems to fix" */
  headline: string
  parts: Part[]
}

export interface GuideResult {
  minimum: MinimumResult
  features: FeatureResult[]
}

export interface GuideInputs {
  /** The main run: the public API for 'dpr' and 'published', the internal API for 'full' */
  report: EndpointReport | null
  /** What the LPA is aiming for (default 'dpr') */
  target?: Target
  /** Where the endpoints live, when not the standard paths */
  paths?: PathOptions
  /** 'dpr' only: the same list and single responses checked against the full public schema, by request id */
  published?: Record<string, DocumentResult>
  /** 'dpr' and 'published': a separate run against the internal (private) API */
  internal?: EndpointReport | null
  /** 'full': a separate run against the public API */
  publicRun?: EndpointReport | null
}

/** How the steps and features are worded and built */
interface Ctx {
  target: Target
  title: string
  audience: Audience
  paths?: PathOptions
}

const ctxOf = (target: Target = 'dpr', paths?: PathOptions): Ctx => {
  const t = targetChoice(target)
  return { target: t.id, title: t.title, audience: t.audience, ...(paths ? { paths } : {}) }
}

const DATA_QUESTION: Record<Target, string> = {
  dpr: 'Does each application have what the Planning Register needs?',
  published: 'Does each application match the whole public schema (PostSubmissionPublished)?',
  full: 'Does each application match the full internal schema (PostSubmission)?'
}

/* ---------- classification ---------- */

/** The filters of the DPR minimum ("simple search"); every other filter is "advanced search" */
export const SIMPLE_SEARCH = ['page', 'resultsPerPage', 'sortBy', 'orderBy', 'query']

export const MINIMUM_ENDPOINTS: EndpointId[] = ['applications', 'application']

const FEATURE_ENDPOINTS: Record<'documents' | 'publicComments' | 'specialistComments', [EndpointId, EndpointId]> = {
  documents: ['documents', 'document'],
  publicComments: ['publicComments', 'publicComment'],
  specialistComments: ['specialistComments', 'specialist']
}

/** Which part of the 4-part structure a check belongs to */
export const partOf = (c: Check): PartId => {
  if (c.row === 'wrapper') return 'wrapper'
  if (c.row === 'data') return 'data'
  if (c.row === 'endpoint') return 'endpoints'
  // Behaviour on a single-item endpoint (unknown ID → 404) is about the endpoint itself
  return ENDPOINT[c.endpoint as EndpointId]?.kind === 'item' ? 'endpoints' : 'filters'
}

/** Is this behaviour check part of simple search (the DPR minimum)? */
export const isSimpleSearch = (c: Check): boolean => c.param !== undefined && SIMPLE_SEARCH.includes(c.param)

/* ---------- status ---------- */

const statusOf = (checks: Check[], skipsCount: boolean): Status => {
  const real = checks.filter((c) => c.state !== 'skip')
  if (real.length === 0) return 'notChecked'
  if (real.some((c) => c.state === 'fail')) return 'fail'
  if (real.some((c) => c.state === 'warn')) return 'partial'
  if (skipsCount && real.length < checks.length) return 'partial'
  return 'pass'
}

/** Strict ordering: once a step fails (or waits), every later step waits on it */
const inOrder = (parts: Part[]): Part[] => {
  let blocker: number | undefined
  return parts.map((p) => {
    if (p.note) return p
    if (blocker !== undefined) return { ...p, status: 'waiting', waitingOn: blocker }
    if (p.status === 'fail') blocker = p.n
    return p
  })
}

const QUESTIONS: Record<PartId, { title: string; question: string }> = {
  endpoints: { title: 'Endpoints', question: 'Do the endpoints exist and respond?' },
  filters: { title: 'Filters', question: 'Do the filters work?' },
  wrapper: { title: 'Response wrapper', question: 'Is every response wrapped in ApiResponse?' },
  data: { title: 'Data', question: 'Does the data match the standard?' }
}

const part = (id: PartId, checks: Check[], over: Partial<Part> = {}): Part => ({
  id,
  n: PART_IDS.indexOf(id) + 1,
  ...QUESTIONS[id],
  status: statusOf(checks, id !== 'filters'),
  checks,
  responses: [],
  ...over
})

const dataResponses = (report: EndpointReport, endpoints: string[]) =>
  report.requests.filter((r) => endpoints.includes(r.endpoint) && r.purpose === 'Fetch' && (r.document || r.fragment))

/* ---------- DPR minimum ---------- */

const fatalCheck = (report: EndpointReport): Check => ({
  id: 'fatal',
  row: 'endpoint',
  block: 'application',
  endpoint: 'applications',
  label: report.requests.some((r) => r.signIn) ? 'The API asks for a login' : 'Could not reach the API',
  state: 'fail',
  detail: report.fatal
})

export const minimumSteps = (report: EndpointReport | null, target: Target = 'dpr', paths?: PathOptions): Part[] => {
  const ctx = ctxOf(target, paths)
  const list = fullPath(ENDPOINT.applications, ctx.audience, ctx.paths)
  const single = fullPath(ENDPOINT.application, ctx.audience, ctx.paths)
  const checks = report ? report.checks.filter((c) => MINIMUM_ENDPOINTS.includes(c.endpoint as EndpointId)) : []
  const of = (id: PartId) => checks.filter((c) => partOf(c) === id)
  const endpoints = report?.fatal ? [fatalCheck(report), ...of('endpoints')] : of('endpoints')
  return inOrder([
    part('endpoints', endpoints, {
      title: 'Endpoints',
      question: `Do the list (${list}) and single application (${single}) endpoints respond?`
    }),
    part('filters', of('filters').filter(isSimpleSearch), {
      title: 'Simple search',
      question: 'Do page, resultsPerPage, sortBy, orderBy and query work on the list?'
    }),
    part('wrapper', of('wrapper'), {
      title: 'Response wrapper',
      question: 'Is the list an ApiResponse with pagination, and the single application an ApiResponseNoPagination?'
    }),
    part('data', of('data'), {
      title: 'Application data',
      question: DATA_QUESTION[ctx.target],
      responses: report ? dataResponses(report, MINIMUM_ENDPOINTS) : []
    })
  ])
}

const problems = (p: Part) => p.checks.filter((c) => c.state === 'fail' || c.state === 'warn').length

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "DPR minimum" stays as it is; "Full public standard" → "full public standard" */
const inSentence = (title: string) => (title.startsWith('DPR') ? title : title.toLowerCase())

export const nextStep = (report: EndpointReport | null, steps: Part[], title = 'DPR minimum'): string => {
  if (!report) return 'Enter your API’s base URL above and press Check. We only send GET requests.'
  if (report.fatal && report.requests.some((r) => r.signIn)) {
    return `Your API asks for a login, so nothing else can be checked. ${report.fatal}`
  }
  if (report.fatal) return `We could not reach your API. ${report.fatal ?? ''} Check the base URL and headers, then try again.`
  const first = steps.find((s) => s.status === 'fail') ?? steps.find((s) => s.status !== 'pass')
  if (!first) return `Your API meets the ${inSentence(title)}. Next, look at the optional features below.`
  if (!report.finishedAt) return 'Checking your API…'
  const name = `step ${first.n} (${first.title.toLowerCase()})`
  const warned = steps.filter((s) => s.n < first.n && s.status === 'partial')
  const also = warned.length > 0 ? ` Step ${warned.map((s) => s.n).join(' and ')} also has warnings.` : ''
  if (first.status === 'fail') return `Next: fix ${name}. ${plural(problems(first), 'check')} failed. Open it to see what to change, then check again.${also}`
  if (first.status === 'partial') return `Nearly there: ${name} has ${plural(problems(first), 'warning')}. Open it to see why, then check again.`
  return `We could not check ${name}. Open it to see why.`
}

export const minimum = (report: EndpointReport | null, target: Target = 'dpr', paths?: PathOptions): MinimumResult => {
  const ctx = ctxOf(target, paths)
  const steps = minimumSteps(report, ctx.target, paths)
  const passed = steps.filter((s) => s.status === 'pass').length
  return { steps, passed, compliant: passed === steps.length, next: nextStep(report, steps, ctx.title), title: ctx.title, target: ctx.target }
}

/* ---------- features ---------- */

const SAME_AS = (n: number, title: string, standard: string) => `The same as step ${n} of the ${inSentence(standard)} (${title.toLowerCase()}).`

const featureStatus = (parts: Part[], notOffered = false): FeatureStatus => {
  if (notOffered) return 'notOffered'
  const own = parts.filter((p) => !p.note)
  if (own.some((p) => p.status === 'fail' || p.status === 'partial')) return 'problems'
  if (own.length > 0 && own.every((p) => p.status === 'pass')) return 'compliant'
  return 'notChecked'
}

const headlineOf = (status: FeatureStatus, parts: Part[]): string => {
  if (status === 'compliant') return 'Works and matches the standard'
  if (status === 'notOffered') return 'Your API does not offer this (404). That is fine: it is optional.'
  if (status === 'notChecked') return 'Not checked yet'
  const n = parts.reduce((sum, p) => sum + (p.note ? 0 : problems(p)), 0)
  const first = parts.find((p) => !p.note && (p.status === 'fail' || p.status === 'partial'))
  return `${n > 0 ? `${plural(n, 'problem')} to fix` : 'Problems to fix'}${first ? `, starting with ${first.title.toLowerCase()}` : ''}`
}

const feature = (id: FeatureId, title: string, summary: string, parts: Part[], notOffered = false): FeatureResult => {
  const status = featureStatus(parts, notOffered)
  return { id, title, summary, status, headline: headlineOf(status, parts), parts }
}

const listNotFound = (report: EndpointReport | null | undefined, endpoint: EndpointId) =>
  report?.requests.some((r) => r.endpoint === endpoint && r.purpose === 'Fetch' && r.status === 404) ?? false

const sameAs = (min: Part[], id: PartId, ctx: Ctx): Part => {
  const m = min.find((p) => p.id === id)
  return part(id, [], { status: m?.status ?? 'notChecked', note: SAME_AS(m?.n ?? 0, m?.title ?? id, ctx.title), title: m?.title ?? id })
}

const advancedSearch = (report: EndpointReport | null, min: Part[], ctx: Ctx): FeatureResult => {
  const checks = (report?.checks ?? []).filter((c) => c.endpoint === 'applications' && partOf(c) === 'filters' && !isSimpleSearch(c))
  const filters = part('filters', checks, { title: 'Advanced filters', question: 'Do the other filters on the list (such as reference) work?' })
  const waiting = min[0]?.status === 'fail' ? { status: 'waiting' as const, waitingOn: 1 } : {}
  return feature('advancedSearch', 'Advanced search', 'Every other filter on the applications list, such as reference.', [
    sameAs(min, 'endpoints', ctx),
    { ...filters, ...waiting },
    sameAs(min, 'wrapper', ctx),
    sameAs(min, 'data', ctx)
  ])
}

const subFeature = (report: EndpointReport | null, id: keyof typeof FEATURE_ENDPOINTS, title: string, summary: string): FeatureResult => {
  const ids: string[] = FEATURE_ENDPOINTS[id]
  const checks = (report?.checks ?? []).filter((c) => ids.includes(c.endpoint))
  const of = (p: PartId) => checks.filter((c) => partOf(c) === p)
  const [list] = FEATURE_ENDPOINTS[id]
  const parts = inOrder([
    part('endpoints', of('endpoints'), { question: `Do the ${title.toLowerCase()} endpoints (list and single) respond?` }),
    part('filters', of('filters'), { question: 'Do paging, sorting and the filters work on the list?' }),
    part('wrapper', of('wrapper'), { question: 'Is the list an ApiResponse with pagination, and the single item an ApiResponseNoPagination?' }),
    part('data', of('data'), { question: `Do the ${title.toLowerCase()} match the standard?`, responses: report ? dataResponses(report, ids) : [] })
  ])
  return feature(id, title, summary, parts, listNotFound(report, list))
}

/** The bodies to check against the full public schema: the DPR minimum's list and single responses */
export const publishedInputs = (report: EndpointReport | null): { requestId: string; value: unknown; wrapper: 'apiResponse' | 'apiResponsePaginated' }[] =>
  (report?.requests ?? [])
    .filter((r) => MINIMUM_ENDPOINTS.includes(r.endpoint as EndpointId) && r.purpose === 'Fetch' && r.document)
    .map((r) => {
      const body = r.body
      const wrapped = body !== null && typeof body === 'object' && !Array.isArray(body) && 'data' in body
      return { requestId: r.id, value: wrapped ? body : { data: body }, wrapper: r.endpoint === 'applications' ? 'apiResponsePaginated' : 'apiResponse' }
    })

const publishedSchema = (report: EndpointReport | null, min: Part[], published: Record<string, DocumentResult> | undefined, ctx: Ctx): FeatureResult => {
  const inputs = publishedInputs(report)
  const checks: Check[] = published
    ? inputs.flatMap((i): Check[] => {
        const r = published[i.requestId]
        if (!r) return []
        const levels = r.applications.map((a) => a.achieved)
        const rec = report?.requests.find((q) => q.id === i.requestId)
        return [
          {
            id: `published:${i.requestId}`,
            row: 'data',
            block: 'application',
            endpoint: rec?.endpoint ?? 'applications',
            label: `${rec?.endpoint === 'applications' ? 'Applications' : 'Application'}: ${plural(r.applications.length, 'record')} checked against the full public schema`,
            state: levels.length > 0 && levels.every((l) => l === 2) ? 'pass' : levels.every((l) => l !== null && l >= 1) && levels.length > 0 ? 'warn' : 'fail',
            detail: r.applications.map((a) => `${a.reference ?? a.base}: ${a.achieved === null ? 'below Level 0' : `Level ${a.achieved}`}`).join('\n'),
            requestId: i.requestId
          }
        ]
      })
    : []
  const data = part('data', checks, {
    title: 'Full public data',
    question: 'Does each application match the whole PostSubmissionPublished schema, not just the DPR minimum?',
    responses: (report?.requests ?? []).filter((r) => checks.some((c) => c.requestId === r.id))
  })
  const waiting = min[0]?.status === 'fail' ? { status: 'waiting' as const, waitingOn: 1 } : {}
  return feature('publishedSchema', 'Full public schema', 'The same responses, checked against the whole public standard (PostSubmissionPublished).', [
    sameAs(min, 'endpoints', ctx),
    sameAs(min, 'filters', ctx),
    sameAs(min, 'wrapper', ctx),
    { ...data, ...waiting }
  ])
}

/** The other API, as a feature with its own run: internal (for the public targets) or public (for the internal one) */
const otherApi = (report: EndpointReport | null | undefined, audience: Audience, paths?: PathOptions): FeatureResult => {
  const checks = report?.checks ?? []
  const of = (p: PartId) => checks.filter((c) => partOf(c) === p)
  const endpoints = report?.fatal ? [fatalCheck(report), ...of('endpoints')] : of('endpoints')
  const internal = audience === 'private'
  const parts = inOrder([
    part('endpoints', endpoints, {
      question: `Do the ${internal ? 'internal' : 'public'} endpoints (${fullPath(ENDPOINT.applications, audience, paths)} and the rest) respond?`
    }),
    part('filters', of('filters'), { question: 'Do paging, sorting and the filters work?' }),
    part('wrapper', of('wrapper'), { question: 'Is every response wrapped in ApiResponse?' }),
    part('data', of('data'), {
      question: internal ? 'Does the data match the full internal schema (PostSubmission)?' : 'Does the data match what the Planning Register needs (the DPR minimum)?',
      responses: report ? report.requests.filter((r) => r.purpose === 'Fetch' && (r.document || r.fragment)) : []
    })
  ])
  const prefix = fullPath({ ...ENDPOINT.applications, path: '' }, 'private', paths) || '/'
  return internal
    ? feature('internal', 'Internal API', `The private endpoints under ${prefix} (not the public ones), with the full data (PostSubmission).`, parts, listNotFound(report, 'applications'))
    : feature('publicApi', 'Public API', 'The public endpoints, with personal data redacted, so the Planning Register can show your applications.', parts, listNotFound(report, 'applications'))
}

export const features = ({ report, published, internal, publicRun, target, paths }: GuideInputs, min: Part[]): FeatureResult[] => {
  const ctx = ctxOf(target, paths)
  return [
    advancedSearch(report, min, ctx),
    subFeature(report, 'documents', 'Documents', 'The documents of each application, with their own list and single endpoints.'),
    subFeature(report, 'publicComments', 'Public comments', 'Comments from the public, with a summary, filters by sentiment and topic.'),
    subFeature(report, 'specialistComments', 'Specialist comments', `Comments from consultees (specialists)${ctx.audience === 'public' ? ', redacted for the public' : ''}.`),
    // Aiming for the full public standard already checks this: it is no longer a feature
    ...(ctx.target === 'dpr' ? [publishedSchema(report, min, published, ctx)] : []),
    ctx.audience === 'public' ? otherApi(internal, 'private', paths) : otherApi(publicRun, 'public', paths)
  ]
}

export const guide = (inputs: GuideInputs): GuideResult => {
  const min = minimum(inputs.report, inputs.target, inputs.paths)
  return { minimum: min, features: features(inputs, min.steps) }
}

/* ---------- text ---------- */

export const STATUS_TEXT: Record<Status, string> = {
  pass: 'Passed',
  partial: 'Nearly',
  fail: 'Not yet',
  waiting: 'Waiting',
  notChecked: 'Not checked',
  notOffered: 'Not offered'
}

// Neutral states use a hollow circle / question mark, not '–', which read as "remove this"
export const STATUS_ICON: Record<Status, string> = { pass: '✓', partial: '◐', fail: '✕', waiting: '…', notChecked: '?', notOffered: '○' }

export const FEATURE_TEXT: Record<FeatureStatus, string> = {
  compliant: 'Compliant',
  problems: 'Problems',
  notOffered: 'Not offered',
  notChecked: 'Not checked'
}

export const FEATURE_ICON: Record<FeatureStatus, string> = { compliant: '✓', problems: '!', notOffered: '○', notChecked: '?' }

const CHECK_MARK: Record<CheckState, string> = { pass: 'x', warn: '~', fail: ' ', skip: '-' }

/** A short Markdown summary to paste into an email or an issue */
export const summaryMarkdown = (report: EndpointReport, result: GuideResult): string => {
  const { minimum: min } = result
  const at = report.finishedAt ?? report.startedAt
  const lines = [
    `# ${min.title}: ${min.compliant ? 'compliant ✓' : `not yet (${min.passed} of ${min.steps.length} steps)`}`,
    '',
    `- **API:** ${report.baseUrl}`,
    `- **Checked:** ${at}`,
    '',
    `## ${min.title}`,
    '',
    ...min.steps.map((s) => `- [${s.status === 'pass' ? 'x' : ' '}] Step ${s.n} · ${s.title}: ${STATUS_TEXT[s.status]}`),
    '',
    '## Features',
    '',
    ...result.features.map((f) => `- ${f.title}: ${FEATURE_TEXT[f.status]}`)
  ]
  const failing = min.steps.flatMap((s) => (s.status === 'waiting' ? [] : s.checks.filter((c) => c.state === 'fail' || c.state === 'warn')))
  if (failing.length > 0) lines.push('', '## To fix', '', ...failing.map((c) => `- [${CHECK_MARK[c.state]}] ${c.label}${c.detail ? ` — ${c.detail.split('\n')[0] ?? ''}` : ''}`))
  return `${lines.join('\n')}\n`
}

/* ---------- a compact copy for the Reference tab ---------- */

/** What the Reference tab needs from the last Guide run (small enough for localStorage) */
export interface GuideSnapshot {
  at: string
  baseUrl: string
  minimum: Record<PartId, Status>
  features: Record<FeatureId, FeatureStatus>
  featureParts: Record<FeatureId, Record<PartId, Status>>
  /** "public:applications" → did the endpoint respond (pass / fail / skip) */
  endpoints: Record<string, CheckState>
  /** "public:applications?page" → combined state of that filter's checks */
  params: Record<string, CheckState>
}

const combine = (states: CheckState[]): CheckState => {
  const real = states.filter((s) => s !== 'skip')
  if (real.length === 0) return 'skip'
  if (real.includes('fail')) return 'fail'
  if (real.includes('warn')) return 'warn'
  return 'pass'
}

const collect = (report: EndpointReport | null | undefined, endpoints: Record<string, CheckState[]>, params: Record<string, CheckState[]>) => {
  if (!report) return
  for (const c of report.checks) {
    const key = `${report.audience}:${c.endpoint}`
    if (c.row === 'endpoint') (endpoints[key] ??= []).push(c.state)
    if (c.param) (params[`${key}?${c.param}`] ??= []).push(c.state)
  }
}

export const snapshot = (inputs: GuideInputs, result: GuideResult): GuideSnapshot | null => {
  if (!inputs.report) return null
  const endpoints: Record<string, CheckState[]> = {}
  const params: Record<string, CheckState[]> = {}
  collect(inputs.report, endpoints, params)
  collect(inputs.internal, endpoints, params)
  collect(inputs.publicRun, endpoints, params)
  const byPart = (parts: Part[]) => Object.fromEntries(parts.map((p) => [p.id, p.status])) as Record<PartId, Status>
  return {
    at: inputs.report.finishedAt ?? inputs.report.startedAt,
    baseUrl: inputs.report.baseUrl,
    minimum: byPart(result.minimum.steps),
    features: Object.fromEntries(result.features.map((f) => [f.id, f.status])) as Record<FeatureId, FeatureStatus>,
    featureParts: Object.fromEntries(result.features.map((f) => [f.id, byPart(f.parts)])) as Record<FeatureId, Record<PartId, Status>>,
    endpoints: Object.fromEntries(Object.entries(endpoints).map(([k, v]) => [k, combine(v)])),
    params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, combine(v)]))
  }
}
