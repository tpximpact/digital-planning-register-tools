import type { DatasetName } from '../schemas/specification'

/**
 * Where each MHCLG field comes from in ODP, or why it cannot come from anywhere.
 *
 * Ported from playground/data-pipeline (src/dpr_pipeline/national.py and docs/national-view.md),
 * then extended for the fields the specification has added since (officer-name, uprns, usrns,
 * public-register-status, planning-application-data, notes, names).
 *
 * `source` describes the ODP path. `noSource` is the reason ODP cannot fill the field at all.
 * Every field in ../schemas/specification.ts must appear here; a test checks that.
 */
export interface FieldSource {
  source?: string
  noSource?: string
}

/** Datasets ODP cannot produce a single record for. Ported from NO_SOURCE_IN_ODP */
export const NO_SOURCE_DATASETS: Partial<Record<DatasetName, string>> = {
  'planning-condition':
    'ODP does not model a condition imposed on a permission. Its `conditions` field holds site constraints, and the application type approval.conditions is a request about a condition, not the condition',
  'decision-condition':
    'ODP has no decision notice record or conditions, so nothing can link a condition to one, and it does not record who requested or discharged a condition',
  'section-106':
    'section 106, s106 and section106 do not appear anywhere in the ODP schema'
}

const LANDING_PAGE =
  'ODP has no concept of a landing page; pass the documentationUrl option (for example the DPR application page) to fill it'

export const FIELD_SOURCES: Record<DatasetName, Record<string, FieldSource>> = {
  'planning-application': {
    reference: { source: 'data.application.reference' },
    name: { noSource: 'ODP has no plain-language label for an application' },
    description: { source: 'submission.data.proposal.description' },
    'application-types': {
      source:
        'applicationType, through the mapping in src/mappings (from playground/data-pipeline/mappers/application_types/mapping.csv)'
    },
    site: { source: 'generated: {reference}:site' },
    'received-date': { source: 'data.validation.receivedAt (date part)' },
    'planning-authority': {
      source: 'metadata.organisation, as local-authority:{organisation}'
    },
    'officer-name': { source: 'data.caseOfficer.name' },
    'development-scale': {
      source:
        'the major or minor segment of applicationType (pp.full.major, pp.outline.minor.all ...). Only for full and outline types'
    },
    'planning-performance-agreement': {
      noSource:
        'ODP does not record whether an application is subject to a Planning Performance Agreement; set to the codelist value unknown'
    },
    'withdrawn-date': { source: 'data.application.withdrawnAt (date part)' },
    'linked-applications': {
      source:
        'submission.data.application.planningApp.reference and preApp.reference; an empty list when there are none'
    },
    'document-url': {
      source: 'the file whose type includes applicationForm (redactedUrl, else url)'
    },
    'documentation-url': { noSource: LANDING_PAGE },
    notes: { noSource: 'ODP has no free-text notes on an application' }
  },
  'planning-application-data': {
    reference: { source: 'generated: {reference}:data' },
    'planning-application': { source: 'data.application.reference' },
    'submitted-data-uri': {
      source:
        'the submittedDataUri option (the API passes the URL of the ODP application this was converted from)'
    },
    'validated-data-uri': {
      noSource:
        'ODP does not publish a separate validated copy of the submission; pass the validatedDataUri option if one exists'
    }
  },
  site: {
    reference: { source: 'generated: {reference}:site' },
    name: { noSource: 'ODP has no plain-language site name' },
    'address-text': {
      source: 'submission.data.property.address.singleLine (else title)'
    },
    postcode: {
      source:
        'submission.data.property.address.postcode, else read from the end of the address text'
    },
    uprns: { source: 'submission.data.property.address.uprn' },
    usrns: { source: 'submission.data.property.address.usrn' },
    geometry: {
      source: 'submission.data.property.boundary.site (GeoJSON), as WKT'
    }
  },
  'decision-notice': {
    reference: { source: 'generated: {reference}:decision' },
    'planning-application': { source: 'data.application.reference' },
    decision: {
      source:
        'data.assessment.committeeDecision, else planningOfficerDecision (granted -> grant, refused -> refuse)'
    },
    'decision-date': {
      source:
        'data.assessment.committeeDecisionDate, else planningOfficerDecisionDate'
    },
    organisation: {
      source: 'metadata.organisation, as local-authority:{organisation}'
    },
    'decision-maker': {
      source:
        'committee when committeeDecision is set, else planning-officer when planningOfficerDecision is set'
    },
    'planning-officer-recommendation': {
      source: 'data.assessment.planningOfficerRecommendation'
    },
    'document-url': { source: 'data.assessment.decisionNotice.url' },
    'documentation-url': { noSource: LANDING_PAGE },
    notes: { noSource: 'ODP has no free-text notes on a decision' }
  },
  'planning-condition': {
    reference: { noSource: NO_SOURCE_DATASETS['planning-condition'] },
    name: { noSource: NO_SOURCE_DATASETS['planning-condition'] },
    description: { noSource: NO_SOURCE_DATASETS['planning-condition'] },
    reason: { noSource: NO_SOURCE_DATASETS['planning-condition'] },
    organisation: { noSource: NO_SOURCE_DATASETS['planning-condition'] }
  },
  'decision-condition': {
    reference: { noSource: NO_SOURCE_DATASETS['decision-condition'] },
    'decision-notice': { noSource: NO_SOURCE_DATASETS['decision-condition'] },
    'planning-condition': { noSource: NO_SOURCE_DATASETS['decision-condition'] },
    'requested-by': { noSource: NO_SOURCE_DATASETS['decision-condition'] },
    'discharged-by': { noSource: NO_SOURCE_DATASETS['decision-condition'] }
  },
  'section-106': {
    reference: { noSource: NO_SOURCE_DATASETS['section-106'] },
    name: { noSource: NO_SOURCE_DATASETS['section-106'] },
    'decision-notice': { noSource: NO_SOURCE_DATASETS['section-106'] },
    'document-url': { noSource: NO_SOURCE_DATASETS['section-106'] },
    'documentation-url': { noSource: NO_SOURCE_DATASETS['section-106'] }
  },
  'planning-application-document': {
    reference: { source: 'generated: {reference}:document:{files[].id}' },
    'planning-application': { source: 'data.application.reference' },
    'document-url': { source: 'files[].redactedUrl, else files[].url' },
    'documentation-url': { noSource: LANDING_PAGE },
    name: { source: 'files[].name' },
    replaces: {
      noSource:
        'ODP carries a version number but does not name the document replaced'
    },
    'public-register-status': {
      source:
        'publish for published (redacted) files or files with metadata.publishedAt; otherwise not-assessed'
    }
  },
  'planning-permission-timeline': {
    reference: { source: 'generated: {reference}:event:{event}' },
    'planning-application': { source: 'data.application.reference' },
    'permission-process-event': {
      source: 'one record per dated event, see TIMELINE_SOURCES'
    },
    'event-date': { source: 'the date of the ODP field for that event' },
    notes: { noSource: 'ODP has no notes against a dated event' }
  }
}

/** The events ODP can date, and where from. Ported from _timeline in national.py */
export const TIMELINE_SOURCES = {
  'application-submitted': 'data.submission.submittedAt',
  'valid-from': 'data.validation.validatedAt, when data.validation.isValid',
  'validation-completed': 'data.validation.validatedAt',
  'application-published': 'data.application.publishedAt',
  'consultation-start': 'data.consultation.startDate',
  'consultation-end': 'data.consultation.endDate',
  'consultees-contacted':
    'the earliest comments.specialist.comments[].firstConsultedAt'
} as const

/** Events in the national vocabulary no ODP record can date. Ported from UNDATEABLE_EVENTS */
export const UNDATEABLE_EVENTS = {
  'publicity-start': 'not held by ODP',
  'additional-information-requested': 'not held by ODP',
  'additional-information-received': 'not held by ODP',
  'call-in-direction-issued': 'not held by ODP',
  'resolution-to-grant':
    'ODP records the committee decision, not the resolution behind it',
  'resolution-to-refuse':
    'ODP records the committee decision, not the resolution behind it',
  'time-extension-agreed': 'not held by ODP',
  'committee-date':
    'ODP holds the date sent to committee (committeeSentDate), which is not the meeting date',
  'invalid-from': 'ODP holds a validity flag with no date against it'
} as const
