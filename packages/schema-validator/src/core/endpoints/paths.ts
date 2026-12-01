import { DEFAULT_PATHS, ENDPOINT, fullPath, type Audience, type EndpointId, type PathOptions } from './manifest'

/**
 * Helpers for where an API's endpoints live: the standard ODP paths
 * (/api/@next[/public]/applications) or the LPA's own.
 */

const LIST = '/applications'

/**
 * From the path of an LPA's applications list (e.g. /planning/api/applications), the paths to use:
 * everything before /applications is the prefix, with no separate public segment.
 * Undefined when it does not end with /applications.
 */
export const pathsFromListPath = (listPath: string): PathOptions | undefined => {
  let p = listPath.trim().replace(/[?#].*$/, '').replace(/\/+$/, '')
  if (p === '') return undefined
  if (!p.startsWith('/')) p = `/${p}`
  if (!p.endsWith(LIST)) return undefined
  return { prefix: p.slice(0, -LIST.length), publicSegment: '' }
}

/** What a pasted URL turned out to be */
export interface SplitUrl {
  /** The part before the paths, e.g. https://planning.example.gov.uk */
  baseUrl: string
  /** true when it used /api/@next or /api/@next/public */
  standard: boolean
  /** Set when it is not standard */
  paths?: PathOptions
  /** The path of the list, e.g. /planning/api/applications (custom paths) */
  listPath: string
  /** For the standard paths: which API the URL was for */
  audience?: Audience
}

/**
 * Split a full applications-list URL into a base URL and paths. Undefined when the input is not a
 * URL ending in /applications (then it is taken to be a base URL already).
 *
 *   https://x.gov.uk/api/@next/public/applications → base https://x.gov.uk, standard, public
 *   https://x.gov.uk/council/api/@next/applications → base https://x.gov.uk/council, standard, private
 *   https://x.gov.uk/planning/api/applications?page=1 → base https://x.gov.uk, prefix /planning/api
 */
export const splitApiUrl = (input: string): SplitUrl | undefined => {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  let path = url.pathname.replace(/\/+$/, '')
  try {
    path = decodeURI(path).replace(/%40/gi, '@')
  } catch {
    // Keep it as it is
  }
  if (!path.endsWith(LIST)) return undefined
  const before = path.slice(0, -LIST.length)
  const pub = `${DEFAULT_PATHS.prefix}${DEFAULT_PATHS.publicSegment}`
  if (before.endsWith(pub)) return { baseUrl: `${url.origin}${before.slice(0, -pub.length)}`, standard: true, listPath: path, audience: 'public' }
  if (before.endsWith(DEFAULT_PATHS.prefix))
    return { baseUrl: `${url.origin}${before.slice(0, -DEFAULT_PATHS.prefix.length)}`, standard: true, listPath: path, audience: 'private' }
  return { baseUrl: url.origin, standard: false, paths: { prefix: before, publicSegment: '' }, listPath: path }
}

/** A URL the checker will call, with {placeholders} filled where given */
export const endpointUrl = (baseUrl: string, id: EndpointId, audience: Audience, paths?: PathOptions, ids: Record<string, string> = {}) => {
  let path = fullPath(ENDPOINT[id], audience, paths)
  for (const [k, v] of Object.entries(ids)) path = path.replace(`{${k}}`, encodeURIComponent(v))
  return `${baseUrl.trim().replace(/\/+$/, '')}${path}`
}

/** The main URLs that will be called, for a live preview */
export const previewUrls = (baseUrl: string, audience: Audience, paths?: PathOptions) =>
  (['applications', 'application', 'documents', 'publicComments', 'specialistComments'] as EndpointId[]).map((id) => ({
    id,
    label: ENDPOINT[id].label,
    url: endpointUrl(baseUrl, id, audience, paths)
  }))
