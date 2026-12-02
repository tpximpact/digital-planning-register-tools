/**
 * The MHCLG planning application data specification, mirrored for the converter.
 *
 * Source: digital-land/planning-application-data-specification
 *   specification/planning-application-data.schema.md and specification/dataset/*.schema.md
 *   at commit fa8f32343a2d9316af0ffb5d566102a49995da2c (upstream main on 2026-11-30).
 *
 * Cross checked against the TypeScript types generated from the same commit by
 * playground/odp-mhclg-import (types/schemas/planningApplicationDataSpecification). Nothing here
 * depends on that folder at runtime.
 *
 * When the specification changes, update SPECIFICATION.commit, the field lists below, the TypeBox
 * schemas in ./statutory.ts and the mapping in ../converters/fieldSources.ts. The tests check that
 * the three agree with each other. See the package README.
 */

export const SPECIFICATION = {
  name: 'planning-application-data',
  title: 'Planning application data',
  repository: 'digital-land/planning-application-data-specification',
  commit: 'fa8f32343a2d9316af0ffb5d566102a49995da2c',
  status: 'working-draft',
  url: 'https://digital-land.github.io/planning-application-specification-viewer/data-model/'
} as const

export type RequirementLevel = 'MUST' | 'SHOULD' | 'MAY' | 'not stated'

export interface SpecField {
  field: string
  requirement: RequirementLevel
  /** The dataset this field references, where it is a link to another record */
  dataset?: DatasetName
  /** A list of values. Held as an array in JSON and joined with `;` in CSV */
  multiple?: boolean
  /** The spec's applies-if condition, in words */
  appliesIf?: string
}

/** The datasets, in the order the specification lists them */
export const DATASET_NAMES = [
  'planning-application',
  'planning-application-data',
  'site',
  'decision-notice',
  'planning-condition',
  'decision-condition',
  'section-106',
  'planning-application-document',
  'planning-permission-timeline'
] as const

export type DatasetName = (typeof DATASET_NAMES)[number]

export const DATASETS: Record<DatasetName, readonly SpecField[]> = {
  'planning-application': [
    { field: 'reference', requirement: 'MUST' },
    { field: 'name', requirement: 'SHOULD' },
    { field: 'description', requirement: 'MUST' },
    { field: 'application-types', requirement: 'MUST', multiple: true },
    { field: 'site', requirement: 'MUST', dataset: 'site' },
    { field: 'received-date', requirement: 'MUST' },
    { field: 'planning-authority', requirement: 'MUST' },
    { field: 'officer-name', requirement: 'not stated' },
    {
      field: 'development-scale',
      requirement: 'SHOULD',
      appliesIf: 'application-types in full, outline-all, outline-some'
    },
    { field: 'planning-performance-agreement', requirement: 'MUST' },
    { field: 'withdrawn-date', requirement: 'SHOULD' },
    {
      field: 'linked-applications',
      requirement: 'MUST',
      dataset: 'planning-application',
      multiple: true
    },
    { field: 'document-url', requirement: 'SHOULD' },
    { field: 'documentation-url', requirement: 'MUST' },
    { field: 'notes', requirement: 'MAY' }
  ],
  'planning-application-data': [
    { field: 'reference', requirement: 'MUST' },
    {
      field: 'planning-application',
      requirement: 'MUST',
      dataset: 'planning-application'
    },
    { field: 'submitted-data-uri', requirement: 'not stated' },
    { field: 'validated-data-uri', requirement: 'not stated' }
  ],
  site: [
    { field: 'reference', requirement: 'MUST' },
    { field: 'name', requirement: 'SHOULD' },
    { field: 'address-text', requirement: 'MUST' },
    { field: 'postcode', requirement: 'SHOULD' },
    { field: 'uprns', requirement: 'SHOULD', multiple: true },
    { field: 'usrns', requirement: 'SHOULD', multiple: true },
    { field: 'geometry', requirement: 'MUST' }
  ],
  'decision-notice': [
    { field: 'reference', requirement: 'MUST' },
    {
      field: 'planning-application',
      requirement: 'MUST',
      dataset: 'planning-application'
    },
    { field: 'decision', requirement: 'MUST' },
    { field: 'decision-date', requirement: 'MUST' },
    { field: 'organisation', requirement: 'MUST' },
    { field: 'decision-maker', requirement: 'MUST' },
    { field: 'planning-officer-recommendation', requirement: 'SHOULD' },
    { field: 'document-url', requirement: 'SHOULD' },
    { field: 'documentation-url', requirement: 'MUST' },
    { field: 'notes', requirement: 'MAY' }
  ],
  'planning-condition': [
    { field: 'reference', requirement: 'MUST' },
    { field: 'name', requirement: 'SHOULD' },
    { field: 'description', requirement: 'MUST' },
    { field: 'reason', requirement: 'MUST' },
    { field: 'organisation', requirement: 'MUST' }
  ],
  'decision-condition': [
    { field: 'reference', requirement: 'MUST' },
    {
      field: 'decision-notice',
      requirement: 'MUST',
      dataset: 'decision-notice'
    },
    {
      field: 'planning-condition',
      requirement: 'MUST',
      dataset: 'planning-condition'
    },
    { field: 'requested-by', requirement: 'not stated' },
    { field: 'discharged-by', requirement: 'MUST', dataset: 'decision-notice' }
  ],
  'section-106': [
    { field: 'reference', requirement: 'MUST' },
    { field: 'name', requirement: 'SHOULD' },
    {
      field: 'decision-notice',
      requirement: 'MUST',
      dataset: 'decision-notice'
    },
    { field: 'document-url', requirement: 'SHOULD' },
    { field: 'documentation-url', requirement: 'MUST' }
  ],
  'planning-application-document': [
    { field: 'reference', requirement: 'MUST' },
    {
      field: 'planning-application',
      requirement: 'MUST',
      dataset: 'planning-application'
    },
    { field: 'document-url', requirement: 'SHOULD' },
    { field: 'documentation-url', requirement: 'MUST' },
    { field: 'name', requirement: 'MUST' },
    {
      field: 'replaces',
      requirement: 'MUST',
      dataset: 'planning-application-document'
    },
    { field: 'public-register-status', requirement: 'MUST' }
  ],
  'planning-permission-timeline': [
    { field: 'reference', requirement: 'MUST' },
    {
      field: 'planning-application',
      requirement: 'MUST',
      dataset: 'planning-application'
    },
    { field: 'permission-process-event', requirement: 'MUST' },
    { field: 'event-date', requirement: 'MUST' },
    { field: 'notes', requirement: 'not stated' }
  ]
}

// Codelists used by the converter (specification/codelist, same commit)

export const DECISIONS = ['grant', 'refuse'] as const
export type DecisionCode = (typeof DECISIONS)[number]

export const DECISION_MAKERS = [
  'planning-officer',
  'committee',
  'secretary-of-state',
  'planning-inspector',
  'mayor'
] as const
export type DecisionMakerCode = (typeof DECISION_MAKERS)[number]

export const PERMISSION_PROCESS_EVENTS = [
  'application-submitted',
  'invalid-from',
  'valid-from',
  'validation-completed',
  'application-published',
  'publicity-start',
  'additional-information-requested',
  'additional-information-received',
  'consultation-start',
  'consultation-end',
  'consultees-contacted',
  'call-in-direction-issued',
  'committee-date',
  'resolution-to-grant',
  'resolution-to-refuse',
  'time-extension-agreed'
] as const
export type PermissionProcessEventCode =
  (typeof PERMISSION_PROCESS_EVENTS)[number]

export const PLANNING_PERFORMANCE_AGREEMENT_CLASSIFICATIONS = [
  'subject-to-ppa',
  'not-subject-to-ppa',
  'unknown'
] as const
export type PlanningPerformanceAgreementClassificationCode =
  (typeof PLANNING_PERFORMANCE_AGREEMENT_CLASSIFICATIONS)[number]

export const PUBLIC_REGISTER_STATUSES = [
  'publish',
  'withhold',
  'not-assessed'
] as const
export type PublicRegisterStatusCode = (typeof PUBLIC_REGISTER_STATUSES)[number]

export const DEVELOPMENT_SCALES = ['major', 'minor'] as const
export type DevelopmentScaleCode = (typeof DEVELOPMENT_SCALES)[number]

/** specification/codelist/application-type, 74 codes */
export const APPLICATION_TYPES = [
  'hh',
  'full',
  'outline',
  'reserved-matters',
  'demolition-con-area',
  'lbc',
  'advertising',
  'ldc',
  'prior-approval',
  's73',
  'approval-condition',
  'consent-under-tpo',
  'non-material-amendment',
  'pip',
  'extraction-oil-gas',
  'hedgerow-removal',
  'notice-trees-in-con-area',
  'waste-dev',
  'land-drainage-consent',
  'footpath-diversion',
  'cert-alt-appropriate-dev',
  'overhead-lines',
  'nsips',
  'mod-construction-hours',
  'extend-duration-permission',
  'mineral-extraction',
  'mod-discharge-s106',
  'twao',
  'romp',
  'psi-app',
  'reg-3',
  'reg-4',
  'mineral-app',
  'haz-substance-consent',
  'technical-details-consent',
  'change-of-use',
  'outline-all',
  'outline-some',
  'ldc-existing-use',
  'ldc-prospective-use',
  'ldc-proposed-work-lb',
  'cho-agri-to-dwh',
  'cho-agri-to-flexcom',
  'cho-agri-to-school',
  'cho-amusements-to-dwh',
  'cho-comm-to-school',
  'cho-commercial-to-dwh',
  'cho-commercial-to-mixed',
  'cho-sui-to-dwh',
  'pa-accom-defence',
  'pa-build-agri-forest',
  'pa-col-fac-shop',
  'pa-demo-building',
  'pa-demo-replace-dwh',
  'pa-ecomms-network',
  'pa-excavate-agri',
  'pa-extension',
  'pa-fish-struct',
  'pa-flats-de-blocks',
  'pa-flats-de-comm',
  'pa-flats-de-dwh',
  'pa-flats-terr-comm',
  'pa-flats-terr-dwh',
  'pa-movable-structure',
  'pa-road-agri-forest',
  'pa-roof-solar-nondom',
  'pa-sa-solar-dom',
  'pa-sa-solar-nondom',
  'pa-solar-eq-dom',
  'pa-solar-nondom-park',
  'pa-storey',
  'pa-tmp-school-vacant-comm',
  'pa-tmp-use-comm-film',
  'pa-uni-building'
] as const
export type ApplicationTypeCode = (typeof APPLICATION_TYPES)[number]
