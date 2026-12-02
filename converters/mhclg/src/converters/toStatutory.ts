import type { PostSubmissionApplication } from '@dpr/odp-schemas/types/schemas/postSubmissionApplication/index.ts'
import type { PostSubmissionPublishedApplication } from '@dpr/odp-schemas/types/schemas/postSubmissionPublishedApplication/index.ts'
import {
  DATASET_NAMES,
  DATASETS,
  SPECIFICATION,
  type DatasetName,
  type DecisionCode,
  type DecisionMakerCode,
  type PermissionProcessEventCode,
  type PublicRegisterStatusCode,
  type RequirementLevel
} from '../schemas/specification'
import type {
  Coverage,
  DecisionNoticeRecord,
  Gap,
  GapKind,
  PlanningApplicationDocumentRecord,
  PlanningApplicationRecord,
  PlanningPermissionTimelineRecord,
  SiteRecord,
  StatutoryDatasets,
  StatutoryRecord
} from '../schemas/statutory'
import { toMhclgApplicationTypes } from '../mappings/applicationTypes'
import { FIELD_SOURCES, NO_SOURCE_DATASETS } from './fieldSources'
import { toWkt } from './geometry'

/**
 * ODP application (PostSubmission or PostSubmissionPublished) -> MHCLG planning application data.
 *
 * Ported from playground/data-pipeline/src/dpr_pipeline/national.py. Three things happen:
 *   1. One nested ODP record is split into records across the specification's datasets.
 *   2. References ODP does not have are built from the application reference
 *      ({reference}:site, {reference}:decision ...) so they are stable and readable.
 *   3. Dates held as named fields become typed events in planning-permission-timeline.
 *
 * Nothing is invented: a field ODP cannot fill is left out and reported in `gaps`.
 */

export interface ToStatutoryOptions {
  /**
   * Template for documentation-url (planning-application, decision-notice and documents).
   * `{reference}` and `{organisation}` are replaced, e.g.
   * `https://planningregister.org/{organisation}/{reference}`. Without it the field is a gap.
   */
  documentationUrl?: string
  /** planning-application-data submitted-data-uri. A planning-application-data record is only produced when this or validatedDataUri is given */
  submittedDataUri?: string
  /** planning-application-data validated-data-uri */
  validatedDataUri?: string
}

export type OdpApplication =
  | PostSubmissionApplication
  | PostSubmissionPublishedApplication

// A structural view of the ODP fields the converter reads. Read defensively: `submission` is
// typed unknown upstream and handlers do not always send every block.
interface OdpFile {
  id?: number | string
  name?: string
  type?: unknown[]
  url?: string
  redactedUrl?: string
  metadata?: { publishedAt?: string }
}
interface OdpLike {
  applicationType?: string
  data?: {
    application?: {
      reference?: string
      status?: string
      withdrawnAt?: string
      publishedAt?: string
    }
    submission?: { submittedAt?: string }
    validation?: { receivedAt?: string; validatedAt?: string; isValid?: boolean }
    consultation?: { startDate?: string; endDate?: string }
    assessment?: {
      planningOfficerDecision?: string
      planningOfficerDecisionDate?: string
      planningOfficerRecommendation?: string
      committeeDecision?: string
      committeeDecisionDate?: string
      decisionNotice?: { url?: string }
    }
    caseOfficer?: { name?: string }
  }
  comments?: {
    specialist?: { comments?: { firstConsultedAt?: string }[] }
  }
  files?: OdpFile[]
  submission?: {
    data?: {
      application?: {
        planningApp?: { reference?: string }
        preApp?: { reference?: string }
      }
      property?: {
        address?: {
          singleLine?: string
          title?: string
          postcode?: string
          uprn?: string | number
          usrn?: string | number
        }
        boundary?: { site?: unknown }
      }
      proposal?: { description?: string }
    }
  }
  metadata?: { organisation?: string; id?: string }
}

const POSTCODE = /([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*$/i

/** A reference the specification needs and ODP does not have */
const ref = (reference: string, ...parts: string[]) =>
  [reference, ...parts].join(':')

/** The date part of an ODP date or timestamp */
const toDate = (value: string | undefined) =>
  value ? value.slice(0, 10) || undefined : undefined

const toDecision = (value: string | undefined): DecisionCode | undefined =>
  value === 'granted' ? 'grant' : value === 'refused' ? 'refuse' : undefined

const toOrganisation = (code: string | undefined) =>
  code ? (code.includes(':') ? code : `local-authority:${code}`) : undefined

const fileUrl = (file: OdpFile) => file.redactedUrl ?? file.url

const fileTypes = (file: OdpFile) =>
  (file.type ?? []).map((type) =>
    type && typeof type === 'object' && 'value' in type
      ? (type as { value: unknown }).value
      : type
  )

/** Removes undefined values so absent fields are absent, not null */
const compact = <T extends object>(record: T): T =>
  Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined)
  ) as T

/** Collects gaps, one entry per dataset, field and kind, with a count of records */
class GapCollector {
  private gaps = new Map<string, Gap>()
  /** dataset|record|field already explained, so the generic pass does not count it twice */
  readonly explained = new Set<string>()

  add(
    dataset: DatasetName,
    field: string | undefined,
    kind: GapKind,
    reason: string,
    recordReference?: string
  ) {
    const key = `${dataset}|${field ?? ''}|${kind}`
    const existing = this.gaps.get(key)
    if (existing) {
      existing.count++
    } else {
      this.gaps.set(key, {
        dataset,
        ...(field && { field }),
        requirement: requirementOf(dataset, field),
        kind,
        reason,
        count: 1
      })
    }
    if (field && recordReference) {
      this.explained.add(`${dataset}|${recordReference}|${field}`)
    }
  }

  list(): Gap[] {
    return [...this.gaps.values()]
  }
}

const requirementOf = (
  dataset: DatasetName,
  field: string | undefined
): RequirementLevel =>
  field
    ? (DATASETS[dataset].find((f) => f.field === field)?.requirement ??
      'not stated')
    : 'MUST'

/** Fields where an empty list is a real answer rather than a missing value */
const EMPTY_LIST_ALLOWED = new Set(['linked-applications'])

const isFilled = (field: string, value: unknown) =>
  value !== undefined &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0 && !EMPTY_LIST_ALLOWED.has(field))

export const toStatutory = (
  application: OdpApplication,
  opts: ToStatutoryOptions = {}
): StatutoryRecord => {
  const record = application as unknown as OdpLike
  const data = record.data ?? {}
  const appData = data.application ?? {}
  const validation = data.validation ?? {}
  const consultation = data.consultation ?? {}
  const assessment = data.assessment ?? {}
  const submitted = record.submission?.data ?? {}
  const property = submitted.property ?? {}
  const address = property.address ?? {}

  const reference = appData.reference ?? record.metadata?.id ?? ''
  const organisationCode = record.metadata?.organisation
  const organisation = toOrganisation(organisationCode)

  const gaps = new GapCollector()
  /** dataset|record|field filled with a codelist value for unknown or not assessed */
  const defaulted = new Set<string>()
  const markDefault = (
    dataset: DatasetName,
    recordReference: string,
    field: string,
    reason: string
  ) => {
    defaulted.add(`${dataset}|${recordReference}|${field}`)
    gaps.add(dataset, field, 'default', reason, recordReference)
  }

  const documentationUrl = opts.documentationUrl
    ? opts.documentationUrl
        .replaceAll('{reference}', encodeURIComponent(reference))
        .replaceAll('{organisation}', encodeURIComponent(organisationCode ?? ''))
    : undefined

  const datasets: StatutoryDatasets = {
    'planning-application': [],
    'planning-application-data': [],
    site: [],
    'decision-notice': [],
    'planning-condition': [],
    'decision-condition': [],
    'section-106': [],
    'planning-application-document': [],
    'planning-permission-timeline': []
  }

  // --- site, which ODP does not model as a thing with its own identity -----------------------
  const siteReference = ref(reference, 'site')
  const addressText = address.singleLine ?? address.title
  const postcode =
    address.postcode ?? addressText?.match(POSTCODE)?.[1]?.toUpperCase()
  const site: SiteRecord = compact({
    reference: siteReference,
    'address-text': addressText,
    postcode,
    uprns: address.uprn !== undefined ? [String(address.uprn)] : undefined,
    usrns: address.usrn !== undefined ? [String(address.usrn)] : undefined,
    geometry: toWkt(property.boundary?.site)
  })
  datasets.site.push(site)

  // --- the application itself ----------------------------------------------------------------
  const applicationTypes = toMhclgApplicationTypes(record.applicationType)
  if (applicationTypes.types.length === 0) {
    gaps.add(
      'planning-application',
      'application-types',
      'unmapped',
      applicationTypes.reason ?? 'no MHCLG application type',
      reference
    )
  }
  const linked = [
    submitted.application?.planningApp?.reference,
    submitted.application?.preApp?.reference
  ].filter((value): value is string => Boolean(value))
  const applicationForm = (record.files ?? []).find((file) =>
    fileTypes(file).includes('applicationForm')
  )

  const planningApplication: PlanningApplicationRecord = compact({
    reference,
    description: submitted.proposal?.description,
    'application-types': applicationTypes.types,
    site: siteReference,
    'received-date': toDate(validation.receivedAt),
    'planning-authority': organisation,
    'officer-name': data.caseOfficer?.name,
    'development-scale': applicationTypes.developmentScale,
    'planning-performance-agreement': 'unknown' as const,
    'withdrawn-date': toDate(appData.withdrawnAt),
    'linked-applications': linked,
    'document-url': applicationForm ? fileUrl(applicationForm) : undefined,
    'documentation-url': documentationUrl
  })
  markDefault(
    'planning-application',
    reference,
    'planning-performance-agreement',
    'ODP does not record Planning Performance Agreements; set to unknown'
  )
  datasets['planning-application'].push(planningApplication)

  // --- planning application data: a pointer to the structured ODP data -----------------------
  if (opts.submittedDataUri || opts.validatedDataUri) {
    datasets['planning-application-data'].push(
      compact({
        reference: ref(reference, 'data'),
        'planning-application': reference,
        'submitted-data-uri': opts.submittedDataUri,
        'validated-data-uri': opts.validatedDataUri
      })
    )
  }

  // --- the decision, which the specification holds as its own record -------------------------
  const decision = toDecision(
    assessment.committeeDecision ?? assessment.planningOfficerDecision
  )
  if (decision) {
    const decisionMaker: DecisionMakerCode | undefined =
      assessment.committeeDecision
        ? 'committee'
        : assessment.planningOfficerDecision
          ? 'planning-officer'
          : undefined
    const decisionNotice: DecisionNoticeRecord = compact({
      reference: ref(reference, 'decision'),
      'planning-application': reference,
      decision,
      'decision-date': toDate(
        assessment.committeeDecision
          ? assessment.committeeDecisionDate
          : assessment.planningOfficerDecisionDate
      ),
      organisation,
      'decision-maker': decisionMaker,
      'planning-officer-recommendation': toDecision(
        assessment.planningOfficerRecommendation
      ),
      'document-url': assessment.decisionNotice?.url,
      'documentation-url': documentationUrl
    })
    datasets['decision-notice'].push(decisionNotice)
  }

  // --- the datasets ODP has no source for at all ---------------------------------------------
  for (const [dataset, reason] of Object.entries(NO_SOURCE_DATASETS)) {
    gaps.add(dataset as DatasetName, undefined, 'no-source', reason)
  }

  // --- documents -------------------------------------------------------------------------------
  for (const file of record.files ?? []) {
    const documentReference = ref(reference, 'document', String(file.id ?? ''))
    // A file without `url` is the redacted (published) form, so it is on the register already
    const published = file.url === undefined || Boolean(file.metadata?.publishedAt)
    const status: PublicRegisterStatusCode = published ? 'publish' : 'not-assessed'
    const document: PlanningApplicationDocumentRecord = compact({
      reference: documentReference,
      'planning-application': reference,
      'document-url': fileUrl(file),
      'documentation-url': documentationUrl,
      name: file.name,
      'public-register-status': status
    })
    if (!published) {
      markDefault(
        'planning-application-document',
        documentReference,
        'public-register-status',
        'the file has not been published, so it has not been assessed for the register'
      )
    }
    datasets['planning-application-document'].push(document)
  }

  // --- the timeline, which is the real difference in shape -----------------------------------
  const consulted = (record.comments?.specialist?.comments ?? [])
    .map((comment) => comment.firstConsultedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
  const events: [PermissionProcessEventCode, string | undefined][] = [
    ['application-submitted', toDate(data.submission?.submittedAt)],
    [
      'valid-from',
      validation.isValid ? toDate(validation.validatedAt) : undefined
    ],
    ['validation-completed', toDate(validation.validatedAt)],
    ['application-published', toDate(appData.publishedAt)],
    ['consultation-start', toDate(consultation.startDate)],
    ['consultation-end', toDate(consultation.endDate)],
    ['consultees-contacted', toDate(consulted[0])]
  ]
  for (const [event, date] of events) {
    if (!date) continue
    const timeline: PlanningPermissionTimelineRecord = {
      reference: ref(reference, 'event', event),
      'planning-application': reference,
      'permission-process-event': event,
      'event-date': date
    }
    datasets['planning-permission-timeline'].push(timeline)
  }

  // --- every field left empty, with the reason, and the MUST coverage ------------------------
  // Fields that do not apply to this application are neither gaps nor counted
  const notApplicable = new Set<string>()
  if (
    !applicationTypes.types.some((type) =>
      ['full', 'outline-all', 'outline-some'].includes(type)
    )
  ) {
    // the spec's applies-if: application-types in full, outline-all, outline-some
    notApplicable.add('planning-application|development-scale')
  }
  if (!appData.withdrawnAt && appData.status !== 'withdrawn') {
    notApplicable.add('planning-application|withdrawn-date')
  }
  const coverage: Coverage = {
    must: { total: 0, filled: 0, defaulted: 0, missing: 0 }
  }
  for (const dataset of DATASET_NAMES) {
    for (const item of datasets[dataset] as Record<string, unknown>[]) {
      const itemReference = String(item.reference)
      for (const { field, requirement } of DATASETS[dataset]) {
        if (notApplicable.has(`${dataset}|${field}`)) continue
        const key = `${dataset}|${itemReference}|${field}`
        const filled = isFilled(field, item[field])
        if (requirement === 'MUST') {
          coverage.must.total++
          if (!filled) coverage.must.missing++
          else if (defaulted.has(key)) coverage.must.defaulted++
          else coverage.must.filled++
        }
        if (filled || gaps.explained.has(key)) continue
        const source = FIELD_SOURCES[dataset][field]
        if (source?.noSource) {
          gaps.add(dataset, field, 'no-source', source.noSource, itemReference)
        } else {
          gaps.add(
            dataset,
            field,
            'missing',
            `not present on this application (ODP source: ${source?.source ?? 'unknown'})`,
            itemReference
          )
        }
      }
    }
  }

  return {
    specification: {
      name: SPECIFICATION.name,
      repository: SPECIFICATION.repository,
      commit: SPECIFICATION.commit
    },
    datasets,
    gaps: gaps.list(),
    coverage
  }
}
