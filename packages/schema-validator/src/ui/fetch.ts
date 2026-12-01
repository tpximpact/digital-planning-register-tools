/**
 * Browsers block calls to APIs that don't send CORS headers. The dev/preview
 * server has a small local proxy (/__proxy) for that; GitHub Pages does not.
 */
export const proxyUrl = (url: string) => `${location.origin}/__proxy?url=${encodeURIComponent(url)}`

export const hasLocalProxy = async () => {
  try {
    const res = await fetch(`${location.origin}/__proxy/health`)
    return res.ok && (await res.text()) === 'ok'
  } catch {
    return false
  }
}

/** Is this one of our own demo APIs (same origin, no proxy needed)? */
const sameOrigin = (url: string) => {
  try {
    return new URL(url).origin === location.origin
  } catch {
    return false
  }
}

export type FetchMode = 'direct' | 'proxy'

export const makeFetch =
  (mode: FetchMode) =>
  (url: string, init: RequestInit): Promise<Response> =>
    mode === 'proxy' && !sameOrigin(url) ? fetch(proxyUrl(url), init) : fetch(url, init)

/** Try directly, then through the local proxy if the browser blocked it */
export const fetchVia = async (url: string, init: RequestInit, proxyAvailable: boolean) => {
  try {
    return await fetch(url, init)
  } catch {
    if (!proxyAvailable || sameOrigin(url)) {
      throw new Error('The browser blocked the request (the server does not allow cross-origin requests). Run the site locally to use the proxy, or download the file and upload it.')
    }
    return fetch(proxyUrl(url), init)
  }
}
