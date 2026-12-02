#!/usr/bin/env bun
/**
 * demo-mhclg.ts - One-command demo of the MHCLG statutory data work on this branch
 *
 * Usage:
 *   bun run demo:mhclg [--once] [--odp]
 *
 * - --once: exit after printing the summary (default: keep the servers running until Ctrl+C)
 * - --odp:  first run `bun run setup && bun run all` in playground/odp-mhclg-import, which clones
 *           the ODP schemas repo and builds it with the MHCLG schemas (needs git, Node and pnpm,
 *           and takes a few minutes). Skipped by default: the command is printed instead.
 *
 * The script will:
 * - Start a demo LPA API (the schema-validator's "good" demo API, served by a tiny Bun server).
 * - Start the DPR API (apps/api) with CAMDEN_API_URL pointing at it.
 * - Call the DPR API's statutory endpoints for camden.
 * - Run the LPA export CLI (@dpr/converter-mhclg) against the demo API, writing
 *   ./demo-output/statutory/.
 * - Print datasets, record counts, the start of planning-application.csv, the gaps and the URLs.
 *
 * Requirements:
 * - Run from the root of the monorepo after `bun install`.
 * - Uses free ports and only environment variables (no .env changes).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { handleDemo } from '../packages/schema-validator/src/dev/demo-api'
import { run as runExport } from '../converters/mhclg/src/cli'

const ROOT = resolve(import.meta.dir, '..')
const OUT = join(ROOT, 'demo-output/statutory')
const IMPORT_DIR = join(ROOT, 'playground/odp-mhclg-import')
const CLIENT = 'camden'

const flags = new Set(process.argv.slice(2))
for (const flag of flags) {
  if (!['--once', '--odp'].includes(flag)) {
    console.error(`Unknown option ${flag}. Usage: bun run demo:mhclg [--once] [--odp]`)
    process.exit(2)
  }
}

const bold = (text: string) => `\x1b[1m${text}\x1b[0m`
const dim = (text: string) => `\x1b[2m${text}\x1b[0m`
const heading = (text: string) => console.log(`\n${bold(`== ${text}`)}`)

// --- a. ODP with the MHCLG schemas ------------------------------------------------------------
heading('1. MHCLG specification in the ODP schemas repo')
if (flags.has('--odp')) {
  console.log(dim('$ bun run setup && bun run all   (in playground/odp-mhclg-import)'))
  for (const script of ['setup', 'all']) {
    const result = Bun.spawnSync(['bun', 'run', script], {
      cwd: IMPORT_DIR,
      stdio: ['inherit', 'inherit', 'inherit']
    })
    if (result.exitCode !== 0) {
      console.error(`bun run ${script} failed (exit ${result.exitCode}); carrying on with the demo`)
      break
    }
  }
  const odp = join(IMPORT_DIR, '.work/odp')
  for (const glob of [
    'types/schemas/planningApplication*/index.ts',
    'schemas/planningApplication*.json',
    'examples/planningApplication*/**/*.json'
  ]) {
    const matches = [...new Bun.Glob(glob).scanSync({ cwd: odp })]
    console.log(`  ${glob.padEnd(44)} ${matches.length} file(s)  ${dim(relative(ROOT, odp))}`)
  }
} else {
  console.log(`Skipped (clones ODP and needs pnpm). To build it:
  cd playground/odp-mhclg-import && bun run setup && bun run all
  or: bun run demo:mhclg --odp`)
}
const patch = join(IMPORT_DIR, 'patches/odp-mhclg-import.patch')
if (existsSync(patch)) {
  const files = [...readFileSync(patch, 'utf8').matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1] ?? '')
  const count = (re: RegExp) => files.filter((f) => re.test(f)).length
  console.log(
    `Patch for ODP: ${relative(ROOT, patch)} (${files.length} files: ${count(/^types\/schemas\/planningApplication/)} types, ${count(/^schemas\/planningApplication/)} JSON Schemas, ${count(/^examples\/planningApplication/)} examples)`
  )
}

// --- b. the demo LPA API -----------------------------------------------------------------------
const lpa = Bun.serve({
  port: 0,
  hostname: '0.0.0.0',
  fetch: (request) => handleDemo('good', new URL(request.url))
})
const LPA_ROOT = `http://localhost:${lpa.port}/api/@next`

// --- c. the DPR API ----------------------------------------------------------------------------
const freePort = () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() })
  const { port } = probe
  probe.stop(true)
  return port
}
const API_PORT = freePort()
const API = `http://localhost:${API_PORT}`
const api = Bun.spawn(['bun', 'src/server.ts'], {
  cwd: join(ROOT, 'apps/api'),
  env: {
    ...process.env,
    NODE_ENV: 'production', // static API docs (schema.json): lighter than generating them live
    HOSTNAME: '0.0.0.0',
    PORT: String(API_PORT),
    CAMDEN_API_URL: LPA_ROOT,
    RATE_LIMIT_MAX: '1000'
  },
  stdout: 'pipe',
  stderr: 'pipe'
})

let stopping = false
const stop = (code = 0) => {
  if (stopping) return
  stopping = true
  api.kill()
  lpa.stop(true)
  process.exit(code)
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const waitForApi = async () => {
  for (let i = 0; i < 100; i++) {
    if (api.exitCode !== null) break
    const ok = await fetch(`${API}/health`).then((r) => r.ok, () => false)
    if (ok) return
    await Bun.sleep(200)
  }
  console.error(`The DPR API did not start on ${API}:`)
  console.error(await new Response(api.stderr).text())
  stop(1)
}
await waitForApi()

// --- d. statutory endpoints and the export CLI ------------------------------------------------
const headers = { 'x-client': CLIENT, 'x-service': 'demo-mhclg', 'x-handler': 'external' }
const get = async (path: string) => {
  const response = await fetch(`${API}${path}`, { headers })
  if (!response.ok) throw new Error(`GET ${path}: ${response.status} ${await response.text()}`)
  return response
}

heading(`2. DPR API statutory endpoints (client ${CLIENT} -> demo LPA API)`)
try {
  const index = (await (await get('/api/@next/public/statutory')).json()) as {
    data: {
      applications: number
      specification: { repository: string; commit: string; status: string }
      datasets: { dataset: string; records: number; csv: string }[]
    }
  }
  const { data } = index
  console.log(`GET /api/@next/public/statutory: ${data.applications} published applications, specification ${data.specification.repository}@${data.specification.commit.slice(0, 7)} (${data.specification.status})`)
  for (const { dataset, records } of data.datasets) {
    console.log(`  ${dataset.padEnd(32)} ${String(records).padStart(3)}`)
  }
  const apiCsv = await (await get('/api/@next/public/statutory/planning-application?format=csv')).text()
  console.log(`GET /api/@next/public/statutory/planning-application?format=csv: ${apiCsv.trim().split('\r\n').length - 1} rows`)
  const preview = (await (await get('/api/@next/public/applications/DEMO-24-0001/statutory')).json()) as {
    data: { coverage: { must: { total: number; filled: number; defaulted: number; missing: number } }; gaps: unknown[] }
  }
  const { must } = preview.data.coverage
  console.log(`GET /api/@next/public/applications/DEMO-24-0001/statutory: MUST ${must.filled}/${must.total} filled, ${must.defaulted} defaulted, ${must.missing} missing; ${preview.data.gaps.length} gaps`)

  // --- the LPA export CLI ---
  heading('3. LPA export CLI against the demo LPA API')
  console.log(dim(`$ bunx @dpr/converter-mhclg export --from ${LPA_ROOT} --out ${relative(ROOT, OUT)}`))
  const code = await runExport(['export', '--from', LPA_ROOT, '--out', OUT], {
    log: (line) => console.log(`  ${line}`)
  })
  if (code !== 0) throw new Error(`export exited ${code}`)

  const cliCsv = readFileSync(join(OUT, 'planning-application.csv'), 'utf8')
  console.log(`\n${bold('planning-application.csv')} (first lines):`)
  for (const line of cliCsv.split('\r\n').slice(0, 3)) {
    console.log(`  ${line.length > 160 ? `${line.slice(0, 157)}...` : line}`)
  }
  console.log(`Same as the API's CSV: ${cliCsv === apiCsv ? 'yes' : 'no'}`)

  console.log(`\n${bold('Gaps')} (MUST and SHOULD; full list in ${relative(ROOT, join(OUT, 'gaps.md'))}):`)
  const rows = readFileSync(join(OUT, 'gaps.md'), 'utf8')
    .split('\n')
    .filter((line) => /^\| (MUST|SHOULD) \|/.test(line))
  for (const line of rows) {
    const [requirement, dataset, field, kind, records] = line.split(' | ').map((cell) => cell.replace(/^\| /, ''))
    console.log(`  ${(requirement ?? '').padEnd(6)} ${`${dataset}.${field}`.padEnd(56)} ${(kind ?? '').padEnd(9)} ${records}`)
  }
} catch (error) {
  console.error(String(error))
  stop(1)
}

// --- e. where to look --------------------------------------------------------------------------
heading('4. Open')
console.log(`  DPR API docs          ${API}/docs   (Swagger: ${API}/swagger)`)
console.log(`  Statutory index       curl -H 'x-client: ${CLIENT}' -H 'x-service: demo' ${API}/api/@next/public/statutory`)
console.log(`  One dataset as CSV    curl -H 'x-client: ${CLIENT}' -H 'x-service: demo' '${API}/api/@next/public/statutory/site?format=csv'`)
console.log(`  Demo LPA API          ${LPA_ROOT}/public/applications`)
console.log(`  Validator (checks the demo LPA API):`)
console.log(`    bun workspace @dpr/schema-validator bun run check-endpoint http://localhost:${lpa.port} --dpr`)
console.log(`    or bun workspace @dpr/schema-validator bun run dev, then http://localhost:3002 with base URL http://localhost:${lpa.port}`)
console.log(`  Files                 ${relative(ROOT, OUT)}/`)

if (flags.has('--once')) stop(0)
console.log(dim('\nServers running. Ctrl+C to stop.'))
