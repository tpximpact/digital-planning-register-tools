import type { ApiResponseStatus } from '@dpr/odp-schemas/types/schemas/postSubmissionApplication/implementation/ApiResponse.ts'
import type { OdpApplication } from '../converters/toStatutory'

/**
 * Reading published ODP applications, page by page, from wherever they live.
 *
 * Shared by the DPR API's statutory endpoints (which read through the client's handler) and the
 * LPA export CLI (which reads the council's own public ODP API over HTTP), so both walk the list
 * and fill in summary-only list items in exactly the same way.
 */

/** Applications per page when walking the public list */
export const PAGE_SIZE = 50
/** Upper bound on pages walked, so a misbehaving upstream can not loop forever */
export const MAX_PAGES = 200
/** Single application fetches in flight at once, for list items without a submission */
export const CONCURRENCY = 5

/** The ODP `ApiResponse` envelope, read loosely */
export interface Envelope<T> {
  data?: T | null
  status?: ApiResponseStatus
  pagination?: { totalPages?: number; currentPage?: number }
}

/** Where published applications come from */
export interface OdpSource {
  /** One page of `/public/applications` */
  fetchPage: (
    page: number,
    resultsPerPage: number
  ) => Promise<Envelope<OdpApplication[]>>
  /** `/public/applications/{applicationId}` */
  fetchOne: (applicationId: string) => Promise<Envelope<OdpApplication>>
}

export type FetchResult<T> =
  | { ok: true; data: T }
  /** `status` is the upstream status, when it gave one */
  | { ok: false; status?: ApiResponseStatus }

export const referenceOf = (application: OdpApplication) =>
  (application as { data?: { application?: { reference?: string } } }).data
    ?.application?.reference

/** One published application, or the upstream status */
export const fetchApplication = async (
  source: OdpSource,
  applicationId: string
): Promise<FetchResult<OdpApplication>> => {
  const result = await source.fetchOne(applicationId)
  return result.data
    ? { ok: true, data: result.data }
    : { ok: false, status: result.status }
}

export interface FetchAllOptions {
  pageSize?: number
  maxPages?: number
  concurrency?: number
}

/**
 * Every published application, walking the public list page by page. List items often leave out
 * the submission (description, address, boundary), which the converter needs, so those are
 * fetched one by one, as /public/applications/{applicationId} would return them. Fails only when
 * the first page fails.
 */
export const fetchAllApplications = async (
  source: OdpSource,
  {
    pageSize = PAGE_SIZE,
    maxPages = MAX_PAGES,
    concurrency = CONCURRENCY
  }: FetchAllOptions = {}
): Promise<FetchResult<OdpApplication[]>> => {
  const applications: OdpApplication[] = []
  for (let page = 1; page <= maxPages; page++) {
    const result = await source.fetchPage(page, pageSize)
    if (!Array.isArray(result.data)) {
      if (page === 1) return { ok: false, status: result.status }
      break
    }
    applications.push(...result.data)
    const totalPages = result.pagination?.totalPages ?? 1
    if (page >= totalPages || result.data.length === 0) break
  }

  for (let i = 0; i < applications.length; i += concurrency) {
    await Promise.all(
      applications.slice(i, i + concurrency).map(async (item, offset) => {
        const reference = referenceOf(item)
        if ((item as { submission?: unknown }).submission || !reference) return
        const full = await source.fetchOne(reference)
        if (full.data) applications[i + offset] = full.data
      })
    )
  }
  return { ok: true, data: applications }
}

export interface HttpSourceOptions {
  /** The ODP API root, e.g. `https://lpa.example.gov.uk/api/@next` (no trailing `/public`) */
  apiRoot: string
  headers?: Record<string, string>
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
}

/** The URL of a published application on an ODP API */
export const publishedApplicationUrl = (apiRoot: string, reference: string) =>
  `${apiRoot.replace(/\/+$/, '')}/public/applications/${encodeURIComponent(reference)}`

/** An ODP API's public endpoints, read over HTTP */
export const httpSource = ({
  apiRoot,
  headers = {},
  fetch: fetcher = (url, init) => fetch(url, init)
}: HttpSourceOptions): OdpSource => {
  const root = apiRoot.replace(/\/+$/, '')
  const get = async <T>(url: string): Promise<Envelope<T>> => {
    try {
      const response = await fetcher(url, {
        headers: { accept: 'application/json', ...headers }
      })
      const body = (await response.json().catch(() => null)) as Envelope<T> | null
      if (!response.ok || !body || typeof body !== 'object') {
        return {
          data: null,
          status: body?.status ?? {
            code: response.status,
            message: response.statusText || `Upstream error from ${url}`
          }
        }
      }
      return body
    } catch (error) {
      return {
        data: null,
        status: { code: 502, message: `${url}: ${String(error)}` }
      }
    }
  }
  return {
    fetchPage: (page, resultsPerPage) =>
      get(
        `${root}/public/applications?page=${page}&resultsPerPage=${resultsPerPage}`
      ),
    fetchOne: (applicationId) =>
      get(publishedApplicationUrl(root, applicationId))
  }
}
