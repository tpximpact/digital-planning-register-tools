import { describe, expect, it } from 'bun:test'
import { toCsv, toCsvRows } from './toCsv'
import { DATASET_NAMES, DATASETS } from '../schemas/specification'
import {
  StatutoryDatasetsSchema,
  type StatutoryRecord
} from '../schemas/statutory'
import { FIELD_SOURCES } from './fieldSources'

describe('toCsvRows', () => {
  it('writes the spec columns in order, joins lists and escapes text', () => {
    const csv = toCsvRows(
      [
        {
          reference: 'A-1',
          description: 'Extension, "rear"',
          'application-types': ['hh', 'lbc'],
          'linked-applications': [],
          site: 'A-1:site'
        }
      ],
      'planning-application'
    )
    const [header, row] = csv.split('\r\n')
    expect(header).toBe(
      'reference,name,description,application-types,site,received-date,planning-authority,officer-name,development-scale,planning-performance-agreement,withdrawn-date,linked-applications,document-url,documentation-url,notes'
    )
    expect(row).toBe('A-1,,"Extension, ""rear""",hh;lbc,A-1:site,,,,,,,,,,')
  })

  it('writes a header for an empty dataset', () => {
    expect(toCsvRows([], 'section-106')).toBe(
      'reference,name,decision-notice,document-url,documentation-url\r\n'
    )
  })

  it('accepts one or many converted applications', () => {
    const record = {
      datasets: { site: [{ reference: 'A:site', postcode: 'SW9 9RZ' }] }
    } as unknown as StatutoryRecord
    expect(toCsv([record, record], 'site').split('\r\n')).toHaveLength(4)
    expect(toCsv(record, 'site')).toContain('A:site,,,SW9 9RZ')
  })
})

describe('specification mirror', () => {
  it('has the same fields in the spec list, the schemas and the field sources', () => {
    for (const dataset of DATASET_NAMES) {
      const fields = DATASETS[dataset].map(({ field }) => field).sort()
      const schema = StatutoryDatasetsSchema.properties[dataset].items
      expect(Object.keys(schema.properties).sort()).toEqual(fields)
      expect(Object.keys(FIELD_SOURCES[dataset]).sort()).toEqual(fields)
    }
  })
})
