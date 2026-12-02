#!/usr/bin/env bun
/**
 * converter-mhclg - produce an LPA's statutory planning application data files from its own
 * published ODP data.
 *
 * Usage:
 *   bunx @dpr/converter-mhclg export --from <odp-api-root | folder> --out <dir> [options]
 *
 * Options:
 *   --from <url|dir>            ODP API root (e.g. https://lpa.example.gov.uk/api/@next), whose
 *                               /public/applications endpoints are read; or a folder of ODP JSON
 *   --out <dir>                 where to write the files (default ./statutory)
 *   --header "name: value"      request header for the API (repeatable), e.g. an API key
 *   --format csv|json           one file per dataset in this format (default csv)
 *   --documentation-url <tpl>   documentation-url template, {reference} and {organisation} replaced
 *   --check                     exit 1 if any MUST field is missing
 *   --help
 */
import { resolve } from 'node:path'
import { existsSync, statSync } from 'node:fs'
import { buildStatutory } from './export/build'
import { readFolder, writeExport } from './export/files'
import {
  fetchAllApplications,
  httpSource,
  publishedApplicationUrl,
  type HttpSourceOptions
} from './export/source'
import { SPECIFICATION } from './schemas/specification'

export const USAGE = `Usage: converter-mhclg export --from <odp-api-root | folder> [--out ./statutory]
       [--header "name: value"]... [--format csv|json] [--documentation-url <template>] [--check]

  --from               ODP API root, e.g. https://lpa.example.gov.uk/api/@next (reads its
                       /public/applications endpoints), or a folder of ODP application JSON
  --out                output folder (default ./statutory)
  --header             request header for the API, repeatable (e.g. "x-api-key: ...")
  --format             csv (default) or json, one file per dataset
  --documentation-url  documentation-url template, e.g. https://example.gov.uk/planning/{reference}
  --check              exit 1 if any MUST field is missing (see gaps.md)`

export interface ExportArgs {
  from: string
  out: string
  headers: Record<string, string>
  format: 'csv' | 'json'
  documentationUrl?: string
  check: boolean
}

export const parseArgs = (argv: readonly string[]): ExportArgs | string => {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') return USAGE
  if (command !== 'export') return `Unknown command '${command}'.\n\n${USAGE}`
  const args: ExportArgs = {
    from: '',
    out: './statutory',
    headers: {},
    format: 'csv',
    check: false
  }
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i] ?? ''
    const [name, inline] = flag.startsWith('--') && flag.includes('=')
      ? [flag.slice(0, flag.indexOf('=')), flag.slice(flag.indexOf('=') + 1)]
      : [flag, undefined]
    const value = () => {
      const next = inline ?? rest[++i]
      if (next === undefined) throw new Error(`${name} needs a value`)
      return next
    }
    try {
      switch (name) {
        case '--from':
          args.from = value()
          break
        case '--out':
          args.out = value()
          break
        case '--header': {
          const header = value()
          const colon = header.indexOf(':')
          if (colon < 1) return `--header must look like "name: value", got '${header}'`
          args.headers[header.slice(0, colon).trim()] = header.slice(colon + 1).trim()
          break
        }
        case '--format': {
          const format = value()
          if (format !== 'csv' && format !== 'json') return `--format must be csv or json, got '${format}'`
          args.format = format
          break
        }
        case '--documentation-url':
          args.documentationUrl = value()
          break
        case '--check':
          args.check = true
          break
        case '--help':
        case '-h':
          return USAGE
        default:
          return `Unknown option '${flag}'.\n\n${USAGE}`
      }
    } catch (error) {
      return (error as Error).message
    }
  }
  if (!args.from) return `--from is required.\n\n${USAGE}`
  return args
}

export interface RunOptions {
  fetch?: HttpSourceOptions['fetch']
  log?: (line: string) => void
  /** Fixed time for reproducible output (tests) */
  now?: Date
}

/** Runs the CLI. Returns the exit code */
export const run = async (
  argv: readonly string[],
  { fetch, log = console.log, now = new Date() }: RunOptions = {}
): Promise<number> => {
  const args = parseArgs(argv)
  if (typeof args === 'string') {
    log(args)
    return args === USAGE ? 0 : 2
  }

  const isUrl = /^https?:\/\//.test(args.from)
  let applications
  let source: string
  if (isUrl) {
    source = args.from.replace(/\/+$/, '')
    const result = await fetchAllApplications(
      httpSource({ apiRoot: source, headers: args.headers, fetch })
    )
    if (!result.ok) {
      log(
        `Could not read ${source}/public/applications: ${result.status?.code ?? ''} ${result.status?.message ?? 'no response'}`.trim()
      )
      return 1
    }
    applications = result.data
  } else {
    source = resolve(args.from)
    if (!existsSync(source) || !statSync(source).isDirectory()) {
      log(`--from: '${args.from}' is not a URL or a folder`)
      return 2
    }
    const read = readFolder(source)
    if (read.skipped.length) {
      log(`Skipped ${read.skipped.length} file(s) with no ODP application: ${read.skipped.slice(0, 5).join(', ')}${read.skipped.length > 5 ? ', …' : ''}`)
    }
    applications = read.applications
  }

  const result = buildStatutory(applications, {
    ...(isUrl && {
      submittedDataUri: (reference: string) =>
        publishedApplicationUrl(source, reference)
    }),
    ...(args.documentationUrl && { documentationUrl: args.documentationUrl })
  })
  const out = resolve(args.out)
  const files = writeExport(out, result, {
    source,
    format: args.format,
    generatedAt: now.toISOString(),
    generator: '@dpr/converter-mhclg'
  })

  const { must } = result.coverage
  log(`Read ${applications.length} application(s) from ${source}`)
  log(`Specification ${SPECIFICATION.repository}@${SPECIFICATION.commit.slice(0, 7)} (${SPECIFICATION.status})`)
  for (const { dataset, records } of result.counts) {
    log(`  ${`${dataset}.${args.format}`.padEnd(38)} ${records}`)
  }
  log(`MUST fields: ${must.filled} filled, ${must.defaulted} defaulted, ${must.missing} missing of ${must.total}; ${result.gaps.length} gap(s), see gaps.md`)
  log(`Wrote ${files.length} files to ${out}`)

  if (args.check && must.missing > 0) {
    log(`--check: ${must.missing} MUST field value(s) missing`)
    return 1
  }
  return 0
}

if (import.meta.main) {
  process.exit(await run(process.argv.slice(2)))
}
