import publishedUrl from 'digital-planning-data-schemas/schemas/postSubmissionPublishedApplication.json?url'
import fullUrl from 'digital-planning-data-schemas/schemas/postSubmissionApplication.json?url'
import wrappers from '../../generated/wrappers.json'
import type { RawSchemas } from '../schema-set'

/** Load the upstream schemas as static assets (1.5 MB each, so fetched lazily rather than bundled) */
export const loadSchemasInBrowser = async (): Promise<RawSchemas> => {
  const get = (url: string) => fetch(url).then((r) => r.json())
  const [published, full] = await Promise.all([get(publishedUrl), get(fullUrl)])
  return { published, full, wrappers }
}
