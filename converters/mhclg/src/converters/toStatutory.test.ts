import { describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { Value } from '@sinclair/typebox/value'
import '@dpr/odp-schemas/types/shared/formats'
import { toStatutory, type OdpApplication } from './toStatutory'
import { mergeStatutory } from './mergeStatutory'
import { DATASET_NAMES, DATASETS } from '../schemas/specification'
import {
  StatutoryDatasetsSchema,
  StatutoryRecordSchema,
  type StatutoryRecord
} from '../schemas/statutory'

const examplesDir = path.join(
  path.dirname(
    Bun.resolveSync(
      'digital-planning-data-schemas/examples/postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json',
      import.meta.dir
    )
  ),
  '../..'
)

const load = (relative: string): OdpApplication =>
  JSON.parse(readFileSync(path.join(examplesDir, relative), 'utf8'))

/** Every upstream PostSubmission and PostSubmissionPublished JSON example */
const allExamples = [
  'postSubmissionApplication',
  'postSubmissionPublishedApplication'
].flatMap((schema) =>
  readdirSync(path.join(examplesDir, schema), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'data')
    .flatMap((entry) =>
      readdirSync(path.join(examplesDir, schema, entry.name))
        .filter((file) => file.endsWith('.json'))
        .map((file) => `${schema}/${entry.name}/${file}`)
    )
)

const PUBLISHED =
  'postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'
const COUNCIL_DETERMINED =
  'postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-01-council-determined.json'
const COMMITTEE_DETERMINED =
  'postSubmissionApplication/priorApproval/largerExtension-04-assessment-03-committee-determined.json'
const WITHDRAWN =
  'postSubmissionApplication/lawfulDevelopmentCertificate/proposed-06-assessment-withdrawn.json'
const SUBMISSION =
  'postSubmissionApplication/planningPermission/fullHouseholder-01-submission.json'

const hasGap = (result: StatutoryRecord, dataset: string, field?: string) =>
  result.gaps.some(
    (gap) =>
      gap.dataset === dataset && (field === undefined || gap.field === field)
  )

describe('toStatutory', () => {
  it('finds the upstream examples', () => {
    expect(allExamples.length).toBeGreaterThan(30)
    expect(allExamples).toContain(PUBLISHED)
  })

  describe.each(allExamples)('%s', (example) => {
    const result = toStatutory(load(example))

    it('matches the output schema', () => {
      expect(Value.Check(StatutoryRecordSchema, result)).toBe(true)
    })

    it('fills every MUST field or reports it as a gap', () => {
      for (const dataset of DATASET_NAMES) {
        for (const record of result.datasets[dataset] as Record<
          string,
          unknown
        >[]) {
          for (const { field, requirement } of DATASETS[dataset]) {
            if (requirement !== 'MUST') continue
            const value = record[field]
            const filled =
              value !== undefined &&
              (!Array.isArray(value) ||
                value.length > 0 ||
                field === 'linked-applications')
            if (!filled) {
              expect({
                dataset,
                field,
                gap: hasGap(result, dataset, field)
              }).toEqual({ dataset, field, gap: true })
            }
          }
        }
      }
    })

    it('reports the datasets ODP has no source for', () => {
      for (const dataset of [
        'planning-condition',
        'decision-condition',
        'section-106'
      ] as const) {
        expect(result.datasets[dataset]).toEqual([])
        expect(hasGap(result, dataset)).toBe(true)
      }
    })

    it('links records by reference', () => {
      const references = Object.fromEntries(
        DATASET_NAMES.map((dataset) => [
          dataset,
          new Set(result.datasets[dataset].map((record) => record.reference))
        ])
      )
      for (const dataset of DATASET_NAMES) {
        for (const record of result.datasets[dataset] as Record<
          string,
          unknown
        >[]) {
          for (const { field, dataset: target } of DATASETS[dataset]) {
            // linked-applications point at other applications, not in this record
            if (!target || field === 'linked-applications') continue
            const value = record[field]
            if (value === undefined) continue
            expect(references[target]?.has(String(value))).toBe(true)
          }
        }
      }
    })

    it('counts MUST coverage consistently', () => {
      const { total, filled, defaulted, missing } = result.coverage.must
      expect(filled + defaulted + missing).toBe(total)
      expect(filled).toBeGreaterThan(0)
    })
  })

  it('converts a published application', () => {
    const result = toStatutory(load(PUBLISHED))
    const [application] = result.datasets['planning-application']
    expect(application).toMatchObject({
      reference: 'ABC-123-XYZ',
      'application-types': ['hh'],
      site: 'ABC-123-XYZ:site',
      'received-date': '2024-02-18',
      'planning-authority': 'local-authority:LBH',
      'officer-name': 'Casey Officer',
      'planning-performance-agreement': 'unknown',
      'linked-applications': []
    })
    expect(application).not.toHaveProperty('development-scale')
    expect(result.datasets.site[0]?.geometry).toStartWith('POLYGON ((')
    expect(result.datasets.site[0]).toMatchObject({
      postcode: 'SW9 9RZ',
      uprns: ['100021892955'],
      usrns: ['21901294']
    })
    expect(
      result.datasets['planning-application-document'].every(
        (document) => document['public-register-status'] === 'publish'
      )
    ).toBe(true)
    // the officer has recommended, but nobody has decided yet
    expect(result.datasets['decision-notice']).toEqual([])
    expect(result).toMatchSnapshot()
  })

  it('converts a decision made by a planning officer', () => {
    const result = toStatutory(load(COUNCIL_DETERMINED))
    expect(result.datasets['decision-notice']).toHaveLength(1)
    expect(result.datasets['decision-notice'][0]).toMatchObject({
      reference: 'ABC-123-XYZ:decision',
      'planning-application': 'ABC-123-XYZ',
      decision: 'grant',
      'decision-date': '2024-03-21',
      'decision-maker': 'planning-officer',
      'document-url': 'https://planningregister.org'
    })
    expect(result).toMatchSnapshot()
  })

  it('converts a decision made by committee, with the officer recommendation', () => {
    const result = toStatutory(load(COMMITTEE_DETERMINED))
    expect(result.datasets['decision-notice'][0]).toMatchObject({
      decision: 'grant',
      'decision-date': '2024-04-01',
      'decision-maker': 'committee',
      'planning-officer-recommendation': 'refuse'
    })
    expect(
      result.datasets['planning-application'][0]?.['application-types']
    ).toEqual(['pa-extension'])
    expect(result).toMatchSnapshot()
  })

  it('converts a withdrawn application', () => {
    const result = toStatutory(load(WITHDRAWN))
    expect(result.datasets['planning-application'][0]).toMatchObject({
      'application-types': ['ldc-prospective-use'],
      'withdrawn-date': '2024-02-20'
    })
    expect(result).toMatchSnapshot()
  })

  it('converts an application that has only been submitted', () => {
    const result = toStatutory(load(SUBMISSION))
    expect(result.datasets['planning-application'][0]).not.toHaveProperty(
      'received-date'
    )
    expect(
      result.gaps.find((gap) => gap.field === 'received-date')
    ).toMatchObject({ kind: 'missing', requirement: 'MUST' })
    expect(
      result.datasets['planning-permission-timeline'].map(
        (event) => event['permission-process-event']
      )
    ).toEqual(['application-submitted'])
    expect(result.coverage.must.missing).toBeGreaterThan(0)
    expect(result).toMatchSnapshot()
  })

  it('marks private files that were never published as not assessed', () => {
    const base = load(SUBMISSION) as unknown as {
      files: { metadata: Record<string, unknown> }[]
    }
    const files = base.files.map((file) => ({
      ...file,
      metadata: { ...file.metadata, publishedAt: undefined }
    }))
    const result = toStatutory({ ...base, files } as unknown as OdpApplication)
    expect(
      result.datasets['planning-application-document'][0]?.[
        'public-register-status'
      ]
    ).toBe('not-assessed')
    expect(
      result.gaps.find((gap) => gap.field === 'public-register-status')
    ).toMatchObject({ kind: 'default', count: files.length })
  })

  it('does not report withdrawn-date or development-scale where they do not apply', () => {
    const result = toStatutory(load(PUBLISHED))
    expect(hasGap(result, 'planning-application', 'withdrawn-date')).toBe(false)
    expect(hasGap(result, 'planning-application', 'development-scale')).toBe(
      false
    )
  })

  it('fills documentation-url and planning-application-data from options', () => {
    const result = toStatutory(load(PUBLISHED), {
      documentationUrl: 'https://register.example/{organisation}/{reference}',
      submittedDataUri: 'https://api.example/applications/ABC-123-XYZ'
    })
    expect(
      result.datasets['planning-application'][0]?.['documentation-url']
    ).toBe('https://register.example/LBH/ABC-123-XYZ')
    expect(
      result.datasets['planning-application-document'][0]?.['documentation-url']
    ).toBe('https://register.example/LBH/ABC-123-XYZ')
    expect(result.datasets['planning-application-data']).toEqual([
      {
        reference: 'ABC-123-XYZ:data',
        'planning-application': 'ABC-123-XYZ',
        'submitted-data-uri': 'https://api.example/applications/ABC-123-XYZ'
      }
    ])
    expect(hasGap(result, 'planning-application', 'documentation-url')).toBe(
      false
    )
  })

  it('reports an application type with no MHCLG code', () => {
    const application = {
      ...load(PUBLISHED),
      applicationType: 'environmentalImpact.screening'
    } as OdpApplication
    const result = toStatutory(application)
    expect(
      result.datasets['planning-application'][0]?.['application-types']
    ).toEqual([])
    expect(
      result.gaps.find((gap) => gap.field === 'application-types')
    ).toMatchObject({ kind: 'unmapped', requirement: 'MUST' })
  })

  it('sets development-scale from the ODP type', () => {
    const application = {
      ...load(PUBLISHED),
      applicationType: 'pp.full.major'
    } as OdpApplication
    const [record] = toStatutory(application).datasets['planning-application']
    expect(record?.['application-types']).toEqual(['full'])
    expect(record?.['development-scale']).toBe('major')
  })

  it('uses the application form for document-url and copes without a submission', () => {
    const base = load(PUBLISHED) as unknown as Record<string, unknown>
    const files = (base.files as Record<string, unknown>[]).map((file, i) =>
      i === 1 ? { ...file, type: ['applicationForm'] } : file
    )
    const result = toStatutory({
      ...base,
      files,
      submission: undefined
    } as unknown as OdpApplication)
    expect(
      result.datasets['planning-application'][0]?.['document-url']
    ).toBe((files[1] as { redactedUrl: string }).redactedUrl)
    expect(hasGap(result, 'planning-application', 'description')).toBe(true)
    expect(hasGap(result, 'site', 'address-text')).toBe(true)
    expect(hasGap(result, 'site', 'geometry')).toBe(true)
  })
})

describe('mergeStatutory', () => {
  it('joins the records of several applications, one table per dataset', () => {
    const a = toStatutory(load(PUBLISHED))
    const b = toStatutory({
      ...load(COUNCIL_DETERMINED),
      data: {
        ...(load(COUNCIL_DETERMINED) as unknown as { data: object }).data,
        application: {
          ...(
            load(COUNCIL_DETERMINED) as unknown as {
              data: { application: object }
            }
          ).data.application,
          reference: 'DEF-456'
        }
      }
    } as unknown as OdpApplication)
    const merged = mergeStatutory([a, b])
    expect(Value.Check(StatutoryDatasetsSchema, merged)).toBe(true)
    expect(
      merged['planning-application'].map((record) => record.reference)
    ).toEqual(['ABC-123-XYZ', 'DEF-456'])
    expect(merged.site).toHaveLength(2)
    expect(merged['decision-notice']).toHaveLength(1)
  })

  it('keeps the first record when a reference repeats', () => {
    const a = toStatutory(load(PUBLISHED))
    const merged = mergeStatutory([a, a])
    expect(merged['planning-application']).toHaveLength(1)
  })
})
