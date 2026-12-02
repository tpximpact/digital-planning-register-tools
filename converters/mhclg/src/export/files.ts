import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { OdpApplication } from '../converters/toStatutory'
import { toCsvRows } from '../converters/toCsv'
import { DATASET_NAMES, SPECIFICATION } from '../schemas/specification'
import { gapsMarkdown, type StatutoryExport } from './build'
import { referenceOf } from './source'

/** Node/Bun only: reading ODP JSON from a folder and writing the statutory files. */

const jsonFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : jsonFiles(path)
      return entry.name.endsWith('.json') ? [path] : []
    })

/** A file may hold one application, a list, or an ODP `ApiResponse` wrapping either */
const unwrap = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object' && 'data' in value) {
    const { data } = value as { data: unknown }
    if (Array.isArray(data)) return data
    // an application has `data.application`; an envelope's data is the application itself
    if (data && typeof data === 'object' && !('application' in data)) return [data]
  }
  return [value]
}

export interface FolderRead {
  applications: OdpApplication[]
  /** Files with nothing that looks like an ODP application (no data.application.reference) */
  skipped: string[]
}

/** Every ODP application in the JSON files under a folder, in file name order */
export const readFolder = (dir: string): FolderRead => {
  const applications: OdpApplication[] = []
  const skipped: string[] = []
  for (const file of jsonFiles(dir)) {
    let found = 0
    try {
      for (const item of unwrap(JSON.parse(readFileSync(file, 'utf8')))) {
        if (item && typeof item === 'object' && referenceOf(item as OdpApplication)) {
          applications.push(item as OdpApplication)
          found++
        }
      }
    } catch {
      // not JSON: reported as skipped
    }
    if (!found) skipped.push(relative(dir, file))
  }
  return { applications, skipped }
}

export interface ExportMetadata {
  source: string
  format: 'csv' | 'json'
  generatedAt: string
  generator: string
}

/** Writes one file per dataset, gaps.md, metadata.json and README.txt. Returns the file names */
export const writeExport = (
  out: string,
  result: StatutoryExport,
  meta: ExportMetadata
): string[] => {
  mkdirSync(out, { recursive: true })
  const files: string[] = []
  const write = (name: string, content: string) => {
    writeFileSync(join(out, name), content)
    files.push(name)
  }

  for (const dataset of DATASET_NAMES) {
    const rows = result.datasets[dataset] as readonly Record<string, unknown>[]
    if (meta.format === 'csv') write(`${dataset}.csv`, toCsvRows(rows, dataset))
    else write(`${dataset}.json`, `${JSON.stringify(rows, null, 2)}\n`)
  }
  write('gaps.md', gapsMarkdown(result, meta.source))

  const metadata = {
    title: 'MHCLG planning application data (draft specification)',
    ...meta,
    specification: { ...SPECIFICATION },
    applications: result.records.length,
    datasets: result.counts.map((count) => ({
      ...count,
      file: `${count.dataset}.${meta.format}`
    })),
    coverage: result.coverage,
    gaps: result.gaps.length
  }
  write('metadata.json', `${JSON.stringify(metadata, null, 2)}\n`)

  write(
    'README.txt',
    [
      'MHCLG planning application data (draft specification)',
      '',
      `Source:        ${meta.source}`,
      `Generated at:  ${meta.generatedAt}`,
      `Generator:     ${meta.generator}`,
      `Specification: https://github.com/${SPECIFICATION.repository} @ ${SPECIFICATION.commit} (${SPECIFICATION.status})`,
      `Applications:  ${result.records.length}`,
      '',
      'One file per dataset, field names and column order as in the specification:',
      ...result.counts.map(
        ({ dataset, records }) =>
          `  ${`${dataset}.${meta.format}`.padEnd(38)} ${records} record${records === 1 ? '' : 's'}`
      ),
      '',
      'gaps.md lists the fields that could not be filled from ODP, and why.',
      'The specification is a working draft: confirm the column names and value formats with the',
      'planning data platform before publishing these as a statutory return.',
      ''
    ].join('\n')
  )
  return files
}
