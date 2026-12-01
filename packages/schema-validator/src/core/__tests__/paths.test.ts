import { describe, expect, test } from 'bun:test'
import { demoFetch } from '../../dev/demo-api'
import { checkEndpoints, localValidators } from '../endpoints/check'
import { ENDPOINT, fullPath, isStandardPaths } from '../endpoints/manifest'
import { endpointUrl, pathsFromListPath, previewUrls, splitApiUrl } from '../endpoints/paths'
import { schemaSet } from './helpers'

describe('endpoint paths', () => {
  test('the standard paths by default', () => {
    expect(fullPath(ENDPOINT.applications, 'public')).toBe('/api/@next/public/applications')
    expect(fullPath(ENDPOINT.application, 'private')).toBe('/api/@next/applications/{applicationId}')
    expect(isStandardPaths()).toBe(true)
    expect(isStandardPaths({ prefix: '/api/@next/' })).toBe(true)
  })

  test('a custom prefix and public segment (which may be empty)', () => {
    const paths = { prefix: '/planning/api', publicSegment: '' }
    expect(fullPath(ENDPOINT.applications, 'public', paths)).toBe('/planning/api/applications')
    expect(fullPath(ENDPOINT.documents, 'private', paths)).toBe('/planning/api/applications/{applicationId}/documents')
    expect(fullPath(ENDPOINT.applications, 'public', { prefix: 'v2/', publicSegment: 'open' })).toBe('/v2/open/applications')
    expect(fullPath(ENDPOINT.applications, 'public', { prefix: '' })).toBe('/public/applications')
    expect(isStandardPaths(paths)).toBe(false)
  })

  test('the path of an applications list gives the paths', () => {
    expect(pathsFromListPath('/planning/api/applications')).toEqual({ prefix: '/planning/api', publicSegment: '' })
    expect(pathsFromListPath('planning/api/applications/')).toEqual({ prefix: '/planning/api', publicSegment: '' })
    expect(pathsFromListPath('/applications')).toEqual({ prefix: '', publicSegment: '' })
    expect(pathsFromListPath('/planning/api/apps')).toBeUndefined()
    expect(pathsFromListPath('  ')).toBeUndefined()
  })

  test('a pasted list URL is split into base URL and paths', () => {
    expect(splitApiUrl('https://x.gov.uk/api/@next/public/applications')).toEqual({
      baseUrl: 'https://x.gov.uk',
      standard: true,
      listPath: '/api/@next/public/applications',
      audience: 'public'
    })
    expect(splitApiUrl('https://x.gov.uk/council/api/%40next/applications/?page=1')).toMatchObject({ baseUrl: 'https://x.gov.uk/council', standard: true, audience: 'private' })
    expect(splitApiUrl('https://x.gov.uk/planning/api/applications?page=2')).toEqual({
      baseUrl: 'https://x.gov.uk',
      standard: false,
      paths: { prefix: '/planning/api', publicSegment: '' },
      listPath: '/planning/api/applications'
    })
    expect(splitApiUrl('https://x.gov.uk')).toBeUndefined()
    expect(splitApiUrl('https://x.gov.uk/api/@next/public/applications/ABC-1')).toBeUndefined()
    expect(splitApiUrl('not a url')).toBeUndefined()
  })

  test('URLs for the preview', () => {
    expect(endpointUrl('https://x.gov.uk/', 'application', 'public', undefined, { applicationId: 'A/1' })).toBe('https://x.gov.uk/api/@next/public/applications/A%2F1')
    const urls = previewUrls('https://x.gov.uk', 'public', { prefix: '/planning/api', publicSegment: '' }).map((u) => u.url)
    expect(urls).toEqual([
      'https://x.gov.uk/planning/api/applications',
      'https://x.gov.uk/planning/api/applications/{applicationId}',
      'https://x.gov.uk/planning/api/applications/{applicationId}/documents',
      'https://x.gov.uk/planning/api/applications/{applicationId}/publicComments',
      'https://x.gov.uk/planning/api/applications/{applicationId}/specialistComments'
    ])
  })

  test('checkEndpoints calls the custom paths (and keeps them in the report)', async () => {
    const base = 'http://demo.local/__demo/good'
    const urls: string[] = []
    // The demo API only serves /api/@next: record each URL, then map it back to the standard path
    const fetch = (u: string) => {
      urls.push(u)
      return demoFetch(u.replace(`${base}/planning/api/`, `${base}/api/@next/public/`))
    }
    const report = await checkEndpoints({
      baseUrl: base,
      audience: 'public',
      publicTarget: 'dpr',
      paths: { prefix: '/planning/api', publicSegment: '' },
      validators: localValidators(await schemaSet()),
      fetch
    })
    expect(report.paths).toEqual({ prefix: '/planning/api', publicSegment: '' })
    expect(urls[0]).toBe(`${base}/planning/api/applications?page=1&resultsPerPage=10`)
    expect(urls.every((u) => u.startsWith(`${base}/planning/api/applications`))).toBe(true)
    expect(urls.some((u) => u.includes('/api/@next'))).toBe(false)
    expect(urls.some((u) => /\/planning\/api\/applications\/DEMO-24-\d+\/documents\?/.test(u))).toBe(true)
    expect(report.checks.filter((c) => c.row === 'endpoint').every((c) => c.state === 'pass')).toBe(true)
  }, 120000)

  test('without paths, the report has none and the standard URLs are called', async () => {
    const urls: string[] = []
    const report = await checkEndpoints({
      baseUrl: 'http://demo.local/__demo/good',
      audience: 'private',
      validators: localValidators(await schemaSet()),
      fetch: (u) => {
        urls.push(u)
        return demoFetch(u)
      }
    })
    expect(report.paths).toBeUndefined()
    expect(urls[0]).toBe('http://demo.local/__demo/good/api/@next/applications?page=1&resultsPerPage=10')
  }, 120000)
})
