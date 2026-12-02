import {
  toStatutory,
  type OdpApplication,
  type ToStatutoryOptions
} from '../converters/toStatutory'
import { countRecords, mergeStatutory } from '../converters/mergeStatutory'
import { SPECIFICATION, type DatasetName } from '../schemas/specification'
import type {
  Coverage,
  Gap,
  StatutoryDatasets,
  StatutoryRecord
} from '../schemas/statutory'
import { referenceOf } from './source'

/**
 * Many published applications -> the statutory datasets, with the gaps and MUST coverage across
 * all of them. Shared by the DPR API and the LPA export CLI.
 */

export interface BuildOptions {
  /** submitted-data-uri for an application, usually the URL of its published ODP record */
  submittedDataUri?: (reference: string) => string | undefined
  /** documentation-url template, see ToStatutoryOptions */
  documentationUrl?: string
}

export interface StatutoryExport {
  records: StatutoryRecord[]
  datasets: StatutoryDatasets
  counts: { dataset: DatasetName; records: number }[]
  gaps: Gap[]
  coverage: Coverage
}

export const convertApplication = (
  application: OdpApplication,
  { submittedDataUri, documentationUrl }: BuildOptions = {}
): StatutoryRecord => {
  const reference = referenceOf(application)
  const uri = reference ? submittedDataUri?.(reference) : undefined
  const options: ToStatutoryOptions = {
    ...(uri && { submittedDataUri: uri }),
    ...(documentationUrl && { documentationUrl })
  }
  return toStatutory(application, options)
}

/**
 * Gaps across many records: one entry per dataset, field and kind, counts added up. A whole
 * dataset with no source is reported once.
 */
export const combineGaps = (records: readonly StatutoryRecord[]): Gap[] => {
  const combined = new Map<string, Gap>()
  for (const record of records) {
    for (const gap of record.gaps) {
      const key = `${gap.dataset}|${gap.field ?? ''}|${gap.kind}`
      const existing = combined.get(key)
      if (!existing) combined.set(key, { ...gap })
      else if (gap.field) existing.count += gap.count
    }
  }
  return [...combined.values()]
}

export const combineCoverage = (
  records: readonly StatutoryRecord[]
): Coverage => {
  const must = { total: 0, filled: 0, defaulted: 0, missing: 0 }
  for (const { coverage } of records) {
    must.total += coverage.must.total
    must.filled += coverage.must.filled
    must.defaulted += coverage.must.defaulted
    must.missing += coverage.must.missing
  }
  return { must }
}

export const buildStatutory = (
  applications: readonly OdpApplication[],
  options: BuildOptions = {}
): StatutoryExport => {
  const records = applications.map((application) =>
    convertApplication(application, options)
  )
  const datasets = mergeStatutory(records)
  return {
    records,
    datasets,
    counts: countRecords(datasets),
    gaps: combineGaps(records),
    coverage: combineCoverage(records)
  }
}

const REQUIREMENT_ORDER = ['MUST', 'SHOULD', 'MAY', 'not stated']

/** The gaps as a Markdown report (gaps.md) */
export const gapsMarkdown = (
  { gaps, coverage, records }: Pick<StatutoryExport, 'gaps' | 'coverage' | 'records'>,
  source?: string
): string => {
  const sorted = [...gaps].sort(
    (a, b) =>
      REQUIREMENT_ORDER.indexOf(a.requirement) -
        REQUIREMENT_ORDER.indexOf(b.requirement) ||
      a.dataset.localeCompare(b.dataset) ||
      (a.field ?? '').localeCompare(b.field ?? '')
  )
  const { must } = coverage
  const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ')
  return [
    '# Gaps: what could not be filled from ODP',
    '',
    `Specification: ${SPECIFICATION.repository}@${SPECIFICATION.commit.slice(0, 7)} (${SPECIFICATION.status})`,
    ...(source ? [`Source: ${source}`] : []),
    `Applications: ${records.length}`,
    '',
    `MUST fields: ${must.total} in the records produced, ${must.filled} filled, ${must.defaulted} defaulted, ${must.missing} missing.`,
    '',
    'Kinds: `no-source` ODP has nowhere to hold it; `missing` ODP can hold it but the application does not;',
    '`unmapped` the ODP value has no MHCLG code; `default` filled with the codelist value for unknown / not assessed.',
    '',
    '| Requirement | Dataset | Field | Kind | Records | Reason |',
    '| --- | --- | --- | --- | --- | --- |',
    ...sorted.map(
      (gap) =>
        `| ${gap.requirement} | ${gap.dataset} | ${gap.field ?? '(whole dataset)'} | ${gap.kind} | ${gap.field ? gap.count : '-'} | ${cell(gap.reason)} |`
    ),
    ''
  ].join('\n')
}
