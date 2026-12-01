import { cpSync, existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize, relative } from 'node:path'
import type { Plugin } from 'vite'
import { handleDemo, type DemoFlavour } from './demo-api'

type Next = (err?: unknown) => void

const send = async (res: ServerResponse, response: Response) => {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(key)) return
    // Rename so the browser doesn't show a login box; the checker reports the login as an error instead
    if (key === 'www-authenticate') return res.setHeader('x-upstream-www-authenticate', value)
    res.setHeader(key, value)
  })
  res.end(Buffer.from(await response.arrayBuffer()))
}

/** Request headers worth passing on to an LPA API (auth keys and client identifiers) */
const forwardable = (req: IncomingMessage) => {
  const out: Record<string, string> = { accept: 'application/json' }
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v !== 'string') continue
    if (k === 'authorization' || k.startsWith('x-') || k.endsWith('-key')) out[k] = v
  }
  return out
}

const middleware = async (req: IncomingMessage, res: ServerResponse, next: Next) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  try {
    // Fake LPA APIs for trying the checker
    const demo = url.pathname.match(/^\/__demo\/(good|broken)(\/.*)$/)
    if (demo) {
      url.pathname = demo[2] ?? '/'
      return await send(res, handleDemo(demo[1] as DemoFlavour, url))
    }
    // Local-only CORS proxy: lets the browser check APIs that don't send CORS headers
    if (url.pathname === '/__proxy/health') return await send(res, new Response('ok'))
    if (url.pathname === '/__proxy') {
      const target = url.searchParams.get('url')
      if (!target || !/^https?:\/\//.test(target) || req.method !== 'GET') {
        return await send(res, new Response('GET /__proxy?url=https://… only', { status: 400 }))
      }
      const upstream = await fetch(target, { headers: forwardable(req), redirect: 'follow' })
      return await send(res, upstream)
    }
  } catch (e) {
    return send(res, new Response(`Proxy error: ${e instanceof Error ? e.message : String(e)}`, { status: 502 }))
  }
  next()
}

/**
 * Dev and preview only (not in the GitHub Pages build):
 *  /__demo/good, /__demo/broken  – demo APIs
 *  /__proxy?url=…                – CORS proxy for checking real APIs from the browser
 */
export const devTools = (): Plugin => ({
  name: 'schema-validator-dev-tools',
  configureServer(server) {
    server.middlewares.use((req, res, next) => void middleware(req, res, next))
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => void middleware(req, res, next))
  }
})

// ---------------------------------------------------------------------------
// Monaco, served from the site itself
// ---------------------------------------------------------------------------

const monacoVs = () => join(dirname(createRequire(import.meta.url).resolve('monaco-editor/package.json')), 'min/vs')

/** Only what a JSON editor needs: ~4.5 MB instead of 14 MB */
const KEEP = (path: string) => {
  const rel = relative(monacoVs(), path).replace(/\\/g, '/')
  if (rel === '') return true
  if (rel.startsWith('nls.messages.') || rel.startsWith('basic-languages')) return false
  if (rel.startsWith('language/') && rel !== 'language' && !rel.startsWith('language/json')) return false
  return true
}

const MIME: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf' }

/**
 * Monaco's prebuilt AMD files are copied into the build (dist/monaco/vs) rather than
 * bundled: bundling it is slow and memory-hungry, and a CDN may be blocked on council
 * networks. In dev they are served straight from node_modules.
 */
export const monacoAssets = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'schema-validator-monaco-assets',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith('/monaco/vs/')) return next()
        const file = normalize(join(monacoVs(), url.pathname.slice('/monaco/vs/'.length)))
        if (!file.startsWith(monacoVs()) || !existsSync(file)) return next()
        res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    closeBundle() {
      cpSync(monacoVs(), join(outDir, 'monaco/vs'), { recursive: true, filter: KEEP })
    }
  }
}
