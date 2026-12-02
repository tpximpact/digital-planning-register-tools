import { DATASET_NAMES } from '../schemas/specification'
import type { StatutoryDatasets, StatutoryRecord } from '../schemas/statutory'

/**
 * Joins converted applications into one table per dataset, which is how the specification's
 * data is published (a download per dataset, records across all applications).
 * A reference that repeats (the same application listed twice) keeps its first record.
 */
export const mergeStatutory = (
  records: readonly StatutoryRecord[]
): StatutoryDatasets => {
  const merged = Object.fromEntries(
    DATASET_NAMES.map((dataset) => [dataset, []])
  ) as unknown as Record<string, { reference: string }[]>
  for (const dataset of DATASET_NAMES) {
    const seen = new Set<string>()
    for (const record of records) {
      for (const item of record.datasets[dataset]) {
        if (seen.has(item.reference)) continue
        seen.add(item.reference)
        merged[dataset]?.push(item)
      }
    }
  }
  return merged as unknown as StatutoryDatasets
}

/** Record counts per dataset */
export const countRecords = (datasets: StatutoryDatasets) =>
  DATASET_NAMES.map((dataset) => ({
    dataset,
    records: datasets[dataset].length
  }))
