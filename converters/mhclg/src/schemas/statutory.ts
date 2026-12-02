import { Type } from '@sinclair/typebox'
import type { Static, TLiteral, TUnion } from '@sinclair/typebox'
import {
  APPLICATION_TYPES,
  DATASET_NAMES,
  DECISION_MAKERS,
  DECISIONS,
  DEVELOPMENT_SCALES,
  PERMISSION_PROCESS_EVENTS,
  PLANNING_PERFORMANCE_AGREEMENT_CLASSIFICATIONS,
  PUBLIC_REGISTER_STATUSES,
  SPECIFICATION
} from './specification'

/**
 * TypeBox schemas for the converter output, so the API can document and validate it.
 *
 * Each record mirrors one dataset of the MHCLG planning application data specification (see
 * ./specification.ts for the source commit). Fields the converter always produces (references
 * and the links between records) are required. Every other field is optional, because ODP
 * cannot always fill it: a field that is absent is listed in `gaps` with the reason, rather than
 * being sent as null or an invented value.
 */

const literals = <T extends readonly string[]>(
  values: T,
  options?: Parameters<typeof Type.Union>[1]
): TUnion<TLiteral<T[number]>[]> =>
  Type.Union(
    values.map((value) => Type.Literal(value as T[number])),
    options
  )

const text = (description: string) => Type.String({ description })
const date = (description: string) =>
  Type.String({ description, format: 'date', examples: ['2024-02-18'] })
const url = (description: string) => Type.String({ description })
const ref = (dataset: string) =>
  Type.String({ description: `The reference of the related ${dataset}` })

export const PlanningApplicationSchema = Type.Object(
  {
    reference: text('The reference for the planning application'),
    name: Type.Optional(text('A plain-language label for the application')),
    description: Type.Optional(
      text('The description of the proposed development')
    ),
    'application-types': Type.Array(
      literals(APPLICATION_TYPES, { description: 'MHCLG application type' }),
      { description: 'One or more codelist values describing the application type' }
    ),
    site: ref('site'),
    'received-date': Type.Optional(
      date('The date the planning authority received the application')
    ),
    'planning-authority': Type.Optional(
      Type.String({
        description:
          'Identifier of the planning authority, from the organisation dataset',
        examples: ['local-authority:LBH']
      })
    ),
    'officer-name': Type.Optional(
      text('Name of the planning officer responsible for the application')
    ),
    'development-scale': Type.Optional(literals(DEVELOPMENT_SCALES)),
    'planning-performance-agreement': literals(
      PLANNING_PERFORMANCE_AGREEMENT_CLASSIFICATIONS
    ),
    'withdrawn-date': Type.Optional(
      date('The date the planning application was withdrawn')
    ),
    'linked-applications': Type.Array(Type.String(), {
      description:
        'References to earlier applications this application directly links to'
    }),
    'document-url': Type.Optional(url('A URL to the completed application form')),
    'documentation-url': Type.Optional(
      url('The URL where supporting documents for the application can be accessed')
    ),
    notes: Type.Optional(text('Notes about the planning application'))
  },
  { title: 'planning-application' }
)
export type PlanningApplicationRecord = Static<typeof PlanningApplicationSchema>

export const PlanningApplicationDataSchema = Type.Object(
  {
    reference: text('Unique identifier for the planning application data record'),
    'planning-application': ref('planning-application'),
    'submitted-data-uri': Type.Optional(
      url('The structured application data as first received')
    ),
    'validated-data-uri': Type.Optional(
      url('The structured application data accepted through validation')
    )
  },
  { title: 'planning-application-data' }
)
export type PlanningApplicationDataRecord = Static<
  typeof PlanningApplicationDataSchema
>

export const SiteSchema = Type.Object(
  {
    reference: text('The reference for the site'),
    name: Type.Optional(text('Plain-language name for the site')),
    'address-text': Type.Optional(text('Plain-language address of the site')),
    postcode: Type.Optional(text('Postcode for the site')),
    uprns: Type.Optional(Type.Array(Type.String())),
    usrns: Type.Optional(Type.Array(Type.String())),
    geometry: Type.Optional(
      Type.String({
        description: 'The boundary for the site, as Well-Known Text (WKT)',
        examples: ['POLYGON ((-0.1 51.4, -0.2 51.4, -0.2 51.5, -0.1 51.4))']
      })
    )
  },
  { title: 'site' }
)
export type SiteRecord = Static<typeof SiteSchema>

export const DecisionNoticeSchema = Type.Object(
  {
    reference: text('The reference for the decision notice'),
    'planning-application': ref('planning-application'),
    decision: literals(DECISIONS),
    'decision-date': Type.Optional(date('The date the decision notice was issued')),
    organisation: Type.Optional(
      Type.String({ examples: ['local-authority:LBH'] })
    ),
    'decision-maker': Type.Optional(literals(DECISION_MAKERS)),
    'planning-officer-recommendation': Type.Optional(literals(DECISIONS)),
    'document-url': Type.Optional(url('The URL to the published decision notice')),
    'documentation-url': Type.Optional(
      url('The URL of the page where the decision notice can be found')
    ),
    notes: Type.Optional(text('Notes about the decision notice'))
  },
  { title: 'decision-notice' }
)
export type DecisionNoticeRecord = Static<typeof DecisionNoticeSchema>

export const PlanningConditionSchema = Type.Object(
  {
    reference: text('The reference for the planning condition'),
    name: Type.Optional(Type.String()),
    description: Type.Optional(Type.String()),
    reason: Type.Optional(Type.String()),
    organisation: Type.Optional(Type.String())
  },
  { title: 'planning-condition' }
)
export type PlanningConditionRecord = Static<typeof PlanningConditionSchema>

export const DecisionConditionSchema = Type.Object(
  {
    reference: text('The reference for the decision condition'),
    'decision-notice': ref('decision-notice'),
    'planning-condition': ref('planning-condition'),
    'requested-by': Type.Optional(Type.String()),
    'discharged-by': Type.Optional(ref('decision-notice'))
  },
  { title: 'decision-condition' }
)
export type DecisionConditionRecord = Static<typeof DecisionConditionSchema>

export const Section106Schema = Type.Object(
  {
    reference: text('The reference for the section 106 agreement'),
    name: Type.Optional(Type.String()),
    'decision-notice': ref('decision-notice'),
    'document-url': Type.Optional(Type.String()),
    'documentation-url': Type.Optional(Type.String())
  },
  { title: 'section-106' }
)
export type Section106Record = Static<typeof Section106Schema>

export const PlanningApplicationDocumentSchema = Type.Object(
  {
    reference: text('Unique identifier for the document record'),
    'planning-application': ref('planning-application'),
    'document-url': Type.Optional(url('The URL to the document file')),
    'documentation-url': Type.Optional(
      url('The URL of the page where the document can be found')
    ),
    name: Type.Optional(text('Title or label used to identify the document')),
    replaces: Type.Optional(ref('planning-application-document')),
    'public-register-status': literals(PUBLIC_REGISTER_STATUSES)
  },
  { title: 'planning-application-document' }
)
export type PlanningApplicationDocumentRecord = Static<
  typeof PlanningApplicationDocumentSchema
>

export const PlanningPermissionTimelineSchema = Type.Object(
  {
    reference: text('Unique identifier for the timeline entry'),
    'planning-application': ref('planning-application'),
    'permission-process-event': literals(PERMISSION_PROCESS_EVENTS),
    'event-date': date('The date the event occurred'),
    notes: Type.Optional(Type.String())
  },
  { title: 'planning-permission-timeline' }
)
export type PlanningPermissionTimelineRecord = Static<
  typeof PlanningPermissionTimelineSchema
>

export const StatutoryDatasetsSchema = Type.Object(
  {
    'planning-application': Type.Array(PlanningApplicationSchema),
    'planning-application-data': Type.Array(PlanningApplicationDataSchema),
    site: Type.Array(SiteSchema),
    'decision-notice': Type.Array(DecisionNoticeSchema),
    'planning-condition': Type.Array(PlanningConditionSchema),
    'decision-condition': Type.Array(DecisionConditionSchema),
    'section-106': Type.Array(Section106Schema),
    'planning-application-document': Type.Array(PlanningApplicationDocumentSchema),
    'planning-permission-timeline': Type.Array(PlanningPermissionTimelineSchema)
  },
  {
    description:
      'One array per dataset of the MHCLG planning application data specification. Records are linked by reference'
  }
)
export type StatutoryDatasets = Static<typeof StatutoryDatasetsSchema>

export const DatasetNameSchema = literals(DATASET_NAMES, {
  description: 'A dataset of the MHCLG planning application data specification'
})

export const GAP_KINDS = ['no-source', 'missing', 'unmapped', 'default'] as const
export type GapKind = (typeof GAP_KINDS)[number]

export const GapSchema = Type.Object(
  {
    dataset: DatasetNameSchema,
    field: Type.Optional(
      Type.String({ description: 'Absent when the whole dataset is affected' })
    ),
    requirement: literals(['MUST', 'SHOULD', 'MAY', 'not stated'] as const),
    kind: literals(GAP_KINDS, {
      description:
        'no-source: ODP has nowhere to hold it. missing: ODP can hold it but this application does not. unmapped: the ODP value has no MHCLG code. default: filled with the codelist value for unknown or not assessed'
    }),
    reason: Type.String(),
    count: Type.Number({
      description: 'How many records are affected (1 for a whole dataset)'
    })
  },
  { title: 'gap' }
)
export type Gap = Static<typeof GapSchema>

export const CoverageSchema = Type.Object(
  {
    must: Type.Object({
      total: Type.Number({
        description: 'MUST fields across the records produced'
      }),
      filled: Type.Number({ description: 'filled from ODP data' }),
      defaulted: Type.Number({
        description: 'filled with an unknown or not-assessed codelist value'
      }),
      missing: Type.Number({ description: 'left empty, see gaps' })
    })
  },
  {
    description:
      'Counts of the MUST fields in the records produced. Datasets ODP cannot produce at all are reported in gaps instead'
  }
)
export type Coverage = Static<typeof CoverageSchema>

export const StatutoryRecordSchema = Type.Object(
  {
    specification: Type.Object({
      name: Type.Literal(SPECIFICATION.name),
      repository: Type.String(),
      commit: Type.String()
    }),
    datasets: StatutoryDatasetsSchema,
    gaps: Type.Array(GapSchema),
    coverage: CoverageSchema
  },
  {
    title: 'StatutoryRecord',
    description:
      'One application in the MHCLG planning application data specification (statutory data), with the gaps the conversion from ODP could not fill'
  }
)
export type StatutoryRecord = Static<typeof StatutoryRecordSchema>
