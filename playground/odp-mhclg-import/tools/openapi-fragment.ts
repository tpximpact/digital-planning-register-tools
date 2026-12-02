/**
 * Write overlay/openapi-statutory.json: the statutory endpoints of the DPR API
 * (MHCLG planning application data, draft specification) as an OpenAPI
 * fragment for ODP's openapi.json and openapi.yaml.
 *
 *   bun run openapi-fragment [path/to/schema.json]
 *
 * The input is the DPR API's generated spec (apps/api: `bun run
 * generate:openapi` writes apps/api/schema.json). Only the three statutory
 * paths and the components they use are kept, rewritten in the style of ODP's
 * existing contract: full `#/components/schemas/` references, no `empty200`
 * alternative, no DPR-only `x-handler` header and no DPR converter names.
 * Each dataset's record schema becomes its own component, named after its
 * type in types/schemas/planningApplicationDataSpecification, and is shared by
 * the dataset and per-application responses. `apply` merges the result.
 */
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { FRAGMENT, ROOT } from './lib'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any

const input = resolve(
  process.argv[2] ?? join(ROOT, '..', '..', 'apps', 'api', 'schema.json')
)
const api: Json = await Bun.file(input).json()

const TITLE = 'MHCLG planning application data (draft specification)'
const SPEC_URL =
  'https://github.com/digital-land/planning-application-data-specification'
const PATHS = [
  '/api/@next/public/statutory',
  '/api/@next/public/statutory/{dataset}',
  '/api/@next/public/applications/{applicationId}/statutory'
]
const COMPONENTS = [
  'public.statutory.index.response',
  'public.statutory.dataset.params',
  'public.statutory.dataset.query',
  'public.statutory.dataset.response',
  'public.applications.statutory.response'
]
/** Dataset name to its record type in planningApplicationDataSpecification */
const RECORDS: Record<string, string> = {
  'planning-application': 'PlanningApplicationRecord',
  'planning-application-data': 'PlanningApplicationDataRecord',
  site: 'SiteRecord',
  'decision-notice': 'DecisionNoticeRecord',
  'planning-condition': 'PlanningConditionRecord',
  'decision-condition': 'DecisionConditionRecord',
  'section-106': 'Section106Record',
  'planning-application-document': 'PlanningApplicationDocumentRecord',
  'planning-permission-timeline': 'PlanningPermissionTimelineRecord'
}
const recordComponent = (dataset: string) =>
  `planningApplicationDataSpecification.${RECORDS[dataset]}`
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const clone = (value: Json): Json => JSON.parse(JSON.stringify(value))

/** DPR's descriptions name its converter; ODP's contract states the rule instead */
const PROVENANCE =
  / Converted from ODP by @dpr\/converter-mhclg against [^ ]+\. /
const SOURCE =
  ' Built from published (PostSubmissionPublishedApplication) data only. '
const describe = (text: string) => text.replace(PROVENANCE, SOURCE)

const components: Record<string, Json> = {}
const records = new Map<string, Json>()

/** Replace each inline dataset record with a reference to its component */
const shareRecord = (array: Json, dataset: string) => {
  const item = array.items
  if (item?.title !== dataset || !RECORDS[dataset]) {
    throw new Error(`Unexpected record schema for ${dataset}`)
  }
  const name = recordComponent(dataset)
  const record = {
    ...item,
    description: [
      `A record of the \`${dataset}\` dataset in the ${TITLE}.`,
      `Matches \`${RECORDS[dataset]}\` in types/schemas/planningApplicationDataSpecification`,
      `(schemas/planningApplicationDataSpecification.json#/definitions/${RECORDS[dataset]}).`,
      'Field names are kebab-case, as in the specification.',
      'Only the required fields here are always present: other fields the specification marks MUST are left out',
      'when published ODP data has no value for them, and are listed in the `gaps` of',
      '/api/@next/public/applications/{applicationId}/statutory.'
    ].join(' '),
    $id: `#/components/schemas/${name}`
  }
  const seen = records.get(name)
  if (seen && JSON.stringify(seen) !== JSON.stringify(record)) {
    throw new Error(`${dataset} records differ between responses`)
  }
  records.set(name, record)
  array.items = ref(name)
}

for (const name of COMPONENTS) {
  const schema = clone(api.components.schemas[name])
  if (!schema) throw new Error(`${input} has no component ${name}`)
  components[name] = schema
}

const dataset = components['public.statutory.dataset.response'].properties.data
for (const array of dataset.anyOf) shareRecord(array, array.items.title)
dataset.description = `${dataset.description}. Each item is a record of the requested dataset`

const preview = components['public.applications.statutory.response'].properties
  .data.properties.datasets.properties
for (const [name, array] of Object.entries(preview)) shareRecord(array, name)

const format = components['public.statutory.dataset.query'].properties.format
Object.assign(format, {
  description:
    'json (default) or csv. A .csv or .json suffix on the dataset does the same',
  default: 'json'
})

const operation = (path: string) => {
  const get = clone(api.paths[path]?.get)
  if (!get) throw new Error(`${input} has no GET ${path}`)
  get.description = describe(get.description)
  get.externalDocs = {
    description: `${TITLE}: the specification repository`,
    url: SPEC_URL
  }
  get.parameters = get.parameters
    .filter((p: Json) => p.name !== 'x-handler')
    .map((p: Json) => {
      if (p.in === 'query' && p.name === 'format') {
        return { ...p, schema: clone(format) }
      }
      if (p.in !== 'header' || !('example' in p.schema)) return p
      // ODP's other headers use `examples`, after the constraints
      const { example, ...schema } = p.schema
      return { ...p, schema: { ...schema, examples: [example] } }
    })
  for (const response of Object.values(get.responses) as Json[]) {
    const json = response.content?.['application/json']
    const options: Json[] | undefined = json?.schema?.anyOf
    if (options) {
      const [own] = options.filter((o) => o.$ref !== 'empty200')
      json.schema = ref(own.$ref)
      response.description = components[own.$ref].description
    }
  }
  return get
}

const paths: Record<string, Json> = {}
for (const path of PATHS) paths[path] = { get: operation(path) }

const single = paths['/api/@next/public/statutory/{dataset}'].get
single.responses['200'].content['text/csv'] = {
  schema: {
    description:
      'With format=csv or a .csv suffix: a header row of the specification field names, in specification order, then one row per record. List values are joined with ;. Sent as an attachment named after the dataset',
    type: 'string'
  }
}
single.responses['404'].description = 'Not Found: the dataset is not one of the specification datasets'
paths['/api/@next/public/applications/{applicationId}/statutory'].get.responses[
  '404'
].description = 'Not Found: no published application with this id'

const fragment = {
  $comment: `${TITLE}. Generated by tools/openapi-fragment.ts from the DPR API spec; merged into openapi.json and openapi.yaml by tools/openapi-merge.ts`,
  paths,
  components: {
    schemas: { ...components, ...Object.fromEntries([...records].sort()) }
  }
}

writeFileSync(FRAGMENT, `${JSON.stringify(fragment, null, 2)}\n`)
console.log(
  `Wrote ${FRAGMENT}: ${PATHS.length} paths, ${Object.keys(fragment.components.schemas).length} components`
)
