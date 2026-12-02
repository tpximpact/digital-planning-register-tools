import { DATASETS, type DatasetName } from '../schemas/specification'
import type { StatutoryRecord } from '../schemas/statutory'

/**
 * One dataset as CSV, the way the specification's datasets are published (one file per dataset,
 * one column per field in specification order, list values joined with `;`).
 */

const escape = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value

const cell = (value: unknown): string => {
  if (value === undefined || value === null) return ''
  if (Array.isArray(value)) return escape(value.map(String).join(';'))
  return escape(String(value))
}

export const toCsvRows = (
  records: readonly Record<string, unknown>[],
  dataset: DatasetName
): string => {
  const fields = DATASETS[dataset].map(({ field }) => field)
  const lines = [
    fields.join(','),
    ...records.map((record) => fields.map((field) => cell(record[field])).join(','))
  ]
  return `${lines.join('\r\n')}\r\n`
}

/** The CSV for one dataset of one or more converted applications */
export const toCsv = (
  statutory: StatutoryRecord | readonly StatutoryRecord[],
  dataset: DatasetName
): string => {
  const list = Array.isArray(statutory)
    ? (statutory as readonly StatutoryRecord[])
    : [statutory as StatutoryRecord]
  return toCsvRows(
    list.flatMap(
      (item) => item.datasets[dataset] as readonly Record<string, unknown>[]
    ),
    dataset
  )
}
