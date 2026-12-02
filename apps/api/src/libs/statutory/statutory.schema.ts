import { Type } from '@sinclair/typebox'
import { ApiResponseNoPaginationSchema } from '@dpr/odp-schemas/types/schemas/postSubmissionApplication/implementation/ApiResponse.ts'
import {
  DATASET_NAMES,
  DatasetNameSchema,
  StatutoryDatasetsSchema,
  StatutoryRecordSchema
} from '@dpr/converter-mhclg'

const description =
  'MHCLG planning application data (draft specification). The specification is a working draft; conformance with the planning data platform collection format should be confirmed.'

export const StatutoryIndexSchema = Type.Object(
  {
    title: Type.String(),
    specification: Type.Object({
      name: Type.String(),
      title: Type.String(),
      repository: Type.String(),
      commit: Type.String(),
      status: Type.String({ examples: ['working-draft'] }),
      url: Type.String()
    }),
    note: Type.String(),
    applications: Type.Number({
      description: 'Published applications the datasets were built from'
    }),
    datasets: Type.Array(
      Type.Object({
        dataset: DatasetNameSchema,
        records: Type.Number(),
        json: Type.String(),
        csv: Type.String()
      })
    )
  },
  { title: 'StatutoryIndex', description }
)

export const StatutoryDatasetParamsSchema = Type.Object({
  dataset: Type.String({
    description: `One of ${DATASET_NAMES.join(', ')}. A .csv or .json suffix sets the format`,
    examples: ['planning-application', 'site.csv']
  })
})

export const StatutoryDatasetQuerySchema = Type.Object({
  format: Type.Optional(
    Type.Union([Type.Literal('json'), Type.Literal('csv')], {
      default: 'json',
      description:
        'json (default) or csv: one column per field, in specification order, list values joined with ;'
    })
  )
})

export const StatutoryDatasetRecordsSchema = Type.Union(
  DATASET_NAMES.map((dataset) => StatutoryDatasetsSchema.properties[dataset]),
  {
    description:
      'The records of one dataset, across all published applications. Field names as the specification spells them'
  }
)

export const statutoryModels = {
  'public.statutory.index.response': ApiResponseNoPaginationSchema(
    StatutoryIndexSchema
  ),
  'public.statutory.dataset.params': StatutoryDatasetParamsSchema,
  'public.statutory.dataset.query': StatutoryDatasetQuerySchema,
  'public.statutory.dataset.response': ApiResponseNoPaginationSchema(
    StatutoryDatasetRecordsSchema
  ),
  'public.applications.statutory.response': ApiResponseNoPaginationSchema(
    StatutoryRecordSchema
  )
}
