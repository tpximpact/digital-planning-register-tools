#!/usr/bin/env bun
/**
 * Command line version of the checker. Same rules as the site.
 *
 *   bun run validate <file-or-url> [--internal | --dpr] [--wrapper auto|none|apiResponse|apiResponsePaginated] [--json]
 *   bun run check-endpoint <base-url> [--internal | --dpr] [--header "x-api-key: …"] [--application-id REF]
 *                                     [--delay 1000] [--out report.json] [--prefix /api/@next] [--public-segment /public]
 *
 * --prefix and --public-segment are for APIs that do not use the standard (highly recommended) paths
 * /api/@next and /api/@next/public, e.g. --prefix /planning/api --public-segment "" .
 * --dpr checks against the DPR minimum (PostSubmissionPublished with a reduced submission).
 * check-endpoint also accepts demo:good and demo:broken to try the built-in demo APIs.
 * The report written by --out can be opened in the site ("Open report…").
 * Exit code is 1 when anything fails, so it can run in CI.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { BLOCKS, LEVELS } from './core/blocks'
import { cellState, checkEndpoints, localValidators, type EndpointReport } from './core/endpoints/check'
import { loadSchemasFromDisk } from './core/loaders/bun'
import { lineCol, locateIssue, parseForLocations } from './core/locate'
import { SchemaSet } from './core/schema-set'
import type { CellState, DocumentResult, Target, Wrapper } from './core/types'
import { validateDocument } from './core/validate'
import { demoFetch } from './dev/demo-api'

const color = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code: number) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s)
const green = c(32)
const red = c(31)
const yellow = c(33)
const dim = c(2)
const bold = c(1)

const CELL: Record<CellState | 'warn' | 'skip', string> = {
  pass: green('■ pass   '),
  fail: red('■ fail   '),
  warn: yellow('◧ partly '),
  absent: dim('· absent '),
  na: dim('·        '),
  skip: dim('– skip   ')
}

const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - s.length))

const header = () => pad('', 22) + BLOCKS.map((b) => pad(b.label, 21)).join('')

const printDocument = (text: string, result: DocumentResult, source: string) => {
  if (result.parseError) {
    const at = lineCol(text, result.parseError.offset)
    console.log(red(`${source}:${at.line}:${at.column}  Not valid JSON: ${result.parseError.message}`))
    return
  }
  const tree = parseForLocations(text)
  for (const app of result.applications) {
    console.log(bold(`\n${app.reference ?? app.base ?? 'application'} · ${app.applicationType ?? 'unknown type'}`))
    console.log(dim(header()))
    for (const l of [...LEVELS].reverse()) {
      const row = BLOCKS.map((b) => pad(CELL[app.blocks.find((x) => x.block === b.id)?.levels[l.level] ?? 'na'], 21 + (color ? 9 : 0)))
      console.log(pad(`${l.level} ${l.name}`, 22) + row.join(''))
    }
    console.log(bold(`Reached: ${app.achieved === null ? red('below Level 0') : `Level ${app.achieved} · ${LEVELS[app.achieved]?.name ?? ''}`}`))
  }
  if (result.envelope.length) console.log(red(`\nWrapper: ${result.envelope.length} problem(s)`))
  const issues = result.issues.filter((i) => i.severity !== 'info').sort((a, b) => a.blocksLevel - b.blocksLevel)
  if (issues.length) console.log('')
  for (const i of issues) {
    const at = lineCol(text, locateIssue(tree, i).offset)
    const sev = i.severity === 'error' ? red('error  ') : yellow('warning')
    console.log(`${source}:${at.line}:${at.column}  ${sev} L${i.blocksLevel}  ${i.message}  ${dim(i.why)}`)
  }
}

const printReport = (r: EndpointReport) => {
  console.log(bold(`\n${r.baseUrl} · ${r.audience === 'public' ? 'Public API' : 'Internal API'}${r.target === 'dpr' ? ' · DPR minimum' : ''} · ${r.requests.length} requests`))
  if (r.fatal) console.log(red(r.fatal))
  console.log(dim(header()))
  const rows = [
    ['endpoint', 'A1 Endpoints'],
    ['behaviour', 'A1 Behaviour'],
    ['wrapper', 'A2 Wrapper']
  ] as const
  for (const [row, label] of rows) {
    const cells = BLOCKS.map((b) => {
      if (b.id === 'submission') return pad(dim('via Application'), 21 + (color ? 8 : 0))
      return pad(CELL[cellState(r.checks.filter((x) => x.row === row && x.block === b.id))], 21 + (color ? 9 : 0))
    })
    console.log(pad(label, 22) + cells.join(''))
  }
  console.log(
    pad('A3/A4 Data', 22) +
      BLOCKS.map((b) => {
        const d = r.data[b.id]
        const text = d.samples === 0 ? dim('·') : d.achieved === 2 ? green('Level 2') : d.achieved === 1 ? yellow('Level 1') : red(d.achieved === 0 ? 'Level 0' : 'below L0')
        return pad(text, 21 + (color ? 9 : 0))
      }).join('')
  )
  const problems = r.checks.filter((x) => x.state === 'fail' || x.state === 'warn')
  if (problems.length) console.log('')
  for (const p of problems) {
    console.log(`${p.state === 'fail' ? red('✕') : yellow('◐')} [${p.endpoint}] ${p.label}${p.proposed ? dim(' (proposed rule)') : ''}`)
    if (p.detail) console.log(dim(p.detail.split('\n').slice(0, 6).map((l) => `    ${l}`).join('\n')))
  }
}

const main = async () => {
  const [command, ...rest] = process.argv.slice(2)
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      internal: { type: 'boolean', default: false },
      dpr: { type: 'boolean', default: false },
      wrapper: { type: 'string', default: 'auto' },
      json: { type: 'boolean', default: false },
      header: { type: 'string', multiple: true, default: [] },
      'application-id': { type: 'string' },
      delay: { type: 'string', default: '0' },
      out: { type: 'string' },
      prefix: { type: 'string' },
      'public-segment': { type: 'string' }
    }
  })
  const input = positionals[0]
  if (!command || !input || !['validate', 'check-endpoint'].includes(command)) {
    console.log('Usage:\n  bun run validate <file-or-url> [--internal | --dpr] [--wrapper …] [--json]\n  bun run check-endpoint <base-url|demo:good|demo:broken> [--internal | --dpr] [--header "k: v"] [--prefix /api/@next] [--public-segment /public] [--out report.json]')
    process.exit(2)
  }
  const set = new SchemaSet(await loadSchemasFromDisk())
  if (values.internal && values.dpr) {
    console.log('Use either --internal or --dpr, not both')
    process.exit(2)
  }
  const target: Target = values.internal ? 'full' : values.dpr ? 'dpr' : 'published'

  if (command === 'validate') {
    const text = /^https?:\/\//.test(input) ? await (await fetch(input)).text() : await readFile(input, 'utf8')
    const result = validateDocument(set, text, { target, wrapper: values.wrapper as Wrapper })
    if (values.json) console.log(JSON.stringify(result, null, 2))
    else printDocument(text, result, input)
    process.exit(result.parseError || result.applications.some((a) => a.achieved !== 2) || result.envelope.length ? 1 : 0)
  }

  const demo = input.match(/^demo:(good|broken)$/)
  const baseUrl = demo ? `http://demo.local/__demo/${demo[1]}` : input
  const headers = Object.fromEntries(
    (values.header as string[]).map((h) => [h.slice(0, h.indexOf(':')).trim(), h.slice(h.indexOf(':') + 1).trim()])
  )
  const report = await checkEndpoints({
    baseUrl,
    audience: values.internal ? 'private' : 'public',
    publicTarget: values.dpr ? 'dpr' : 'published',
    ...(values.prefix !== undefined || values['public-segment'] !== undefined
      ? { paths: { prefix: values.prefix, publicSegment: values['public-segment'] } }
      : {}),
    headers,
    applicationId: values['application-id'],
    delayMs: Number(values.delay) || 0,
    validators: localValidators(set),
    fetch: demo ? (u) => demoFetch(u) : undefined
  })
  if (values.out) {
    await writeFile(values.out, JSON.stringify(report, null, 2))
    console.log(dim(`Report written to ${values.out}`))
  }
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else printReport(report)
  process.exit(report.fatal || report.checks.some((x) => x.state === 'fail') ? 1 : 0)
}

await main()
