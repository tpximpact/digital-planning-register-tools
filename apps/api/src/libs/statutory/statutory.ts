import {
  buildStatutory,
  convertApplication,
  DATASET_NAMES,
  fetchAllApplications,
  fetchApplication,
  publishedApplicationUrl,
  SPECIFICATION,
  toCsvRows,
  type DatasetName,
  type Envelope,
  type FetchResult,
  type OdpApplication,
  type OdpSource,
  type StatutoryExport,
  type StatutoryRecord
} from '@dpr/converter-mhclg'
import type { ApiResponseStatus } from '@dpr/odp-schemas/types/schemas/postSubmissionApplication/implementation/ApiResponse.ts'
import {
  fetchAllApplications as fetchAllBopsApplications,
  fetchApplication as fetchBopsApplication
} from '@dpr/handler-bops'
import { notImplemented, proxy } from '../handle-requests'
import {
  BadRequestResponseObject,
  NotFoundResponseObject,
  OkResponseObject
} from '../standard-responses/standard-response-objects'

/**
 * MHCLG planning application data (draft specification), built from PUBLISHED ODP data only.
 *
 * Statutory publication is public, so these are always built from the public
 * (PostSubmissionPublished, redacted) application, fetched through the same handler as
 * /public/applications for the client. Nothing is built from the private application.
 */

export const STATUTORY_TITLE =
  'MHCLG planning application data (draft specification)'

export const STATUTORY_NOTE = `Converted from ODP by @dpr/converter-mhclg against ${SPECIFICATION.repository}@${SPECIFICATION.commit.slice(0, 7)}. The specification is a working draft: conformance with the planning data platform's collection format (column names, value formats) should be confirmed before this is used as a statutory return.`

/**
 * Fetches a public ODP path from the client's own API (the `external` handler), by sending
 * the incoming request's headers to `<apiUrl>/public/...` through the shared proxy.
 */
const fetchExternal = async <T>(
  client: string,
  request: Request,
  path: string
): Promise<Envelope<T>> => {
  const url = new URL(request.url)
  const upstream = new Request(`${url.origin}/api/@next/public${path}`, {
    headers: request.headers
  })
  const response = await proxy(client, upstream)
  const body = (await response.json().catch(() => null)) as Envelope<T> | null
  // the proxy replaces upstream error bodies, so a 404 is reported as the standard Not Found
  if (response.status === 404) return { data: null, status: NotFoundResponseObject }
  if (!response.ok || !body) {
    return {
      data: null,
      status: body?.status ?? {
        code: response.status,
        message: response.statusText || 'Upstream error'
      }
    }
  }
  return body
}

export interface PublishedSource {
  handler: string
  client: string
  request: Request
}

/**
 * The client's published applications, through the same handler as /public/applications.
 * Paging and filling in summary-only list items is shared with the LPA export CLI
 * (`fetchAllApplications` in @dpr/converter-mhclg).
 */
export const publishedSource = ({
  handler,
  client,
  request
}: PublishedSource): OdpSource => ({
  fetchPage: async (page, resultsPerPage) => {
    if (handler === 'bops') {
      return (await fetchAllBopsApplications(client, {
        page,
        resultsPerPage
      })) as Envelope<OdpApplication[]>
    }
    if (handler === 'external') {
      return fetchExternal<OdpApplication[]>(
        client,
        request,
        `/applications?page=${page}&resultsPerPage=${resultsPerPage}`
      )
    }
    return notImplemented as Envelope<OdpApplication[]>
  },
  fetchOne: async (applicationId) => {
    if (handler === 'bops') {
      return (await fetchBopsApplication(
        client,
        applicationId
      )) as Envelope<OdpApplication>
    }
    if (handler === 'external') {
      return fetchExternal<OdpApplication>(
        client,
        request,
        `/applications/${encodeURIComponent(applicationId)}`
      )
    }
    return notImplemented as Envelope<OdpApplication>
  }
})

type Result<T> =
  | { ok: true; data: T }
  | { ok: false; status: ApiResponseStatus }

const withFallback = <T>(
  result: FetchResult<T>,
  fallback: ApiResponseStatus
): Result<T> => (result.ok ? result : { ok: false, status: result.status ?? fallback })

/** One published application, or the upstream status (404 when it does not exist) */
export const fetchPublishedApplication = async (
  source: PublishedSource,
  applicationId: string
): Promise<Result<OdpApplication>> =>
  withFallback(
    await fetchApplication(publishedSource(source), applicationId),
    NotFoundResponseObject
  )

/** Every published application for the client, walking the public list page by page */
export const fetchAllPublishedApplications = async (
  source: PublishedSource
): Promise<Result<OdpApplication[]>> =>
  withFallback(
    await fetchAllApplications(publishedSource(source)),
    BadRequestResponseObject
  )

/** submitted-data-uri: the URL of the published application on this API */
const buildOptions = (request: Request) => ({
  submittedDataUri: (reference: string) =>
    publishedApplicationUrl(`${new URL(request.url).origin}/api/@next`, reference)
})

export const convertPublished = (
  request: Request,
  application: OdpApplication
): StatutoryRecord => convertApplication(application, buildOptions(request))

/** Every published application as one table per dataset, with gaps and coverage */
export const buildPublished = (
  request: Request,
  applications: readonly OdpApplication[]
) => buildStatutory(applications, buildOptions(request))

/** `planning-application`, `planning-application.csv` or `planning-application.json` */
export const parseDataset = (
  value: string,
  format?: string
): { dataset?: DatasetName; format: 'json' | 'csv' } => {
  const match = /^(.*?)(?:\.(csv|json))?$/.exec(value)
  const name = match?.[1] ?? value
  const suffix = match?.[2] as 'csv' | 'json' | undefined
  const dataset = (DATASET_NAMES as readonly string[]).includes(name)
    ? (name as DatasetName)
    : undefined
  return { dataset, format: suffix ?? (format === 'csv' ? 'csv' : 'json') }
}

export const csvResponse = (csv: string, filename: string) =>
  new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`
    }
  })

export const datasetNotFound = (value: string) => ({
  data: null,
  status: {
    ...NotFoundResponseObject,
    detail: `Unknown dataset '${value}'. Datasets: ${DATASET_NAMES.join(', ')}`
  }
})

export const statutoryIndex = (
  request: Request,
  { records, counts }: Pick<StatutoryExport, 'records' | 'counts'>
) => {
  const base = `${new URL(request.url).origin}/api/@next/public/statutory`
  return {
    data: {
      title: STATUTORY_TITLE,
      specification: { ...SPECIFICATION },
      note: STATUTORY_NOTE,
      applications: records.length,
      datasets: counts.map((item) => ({
        ...item,
        json: `${base}/${item.dataset}.json`,
        csv: `${base}/${item.dataset}.csv`
      }))
    },
    status: OkResponseObject
  }
}

export { toCsvRows }
