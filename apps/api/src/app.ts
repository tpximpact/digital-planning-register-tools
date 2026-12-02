import { Elysia, t } from 'elysia'
import { cors } from '@elysiajs/cors'
import { config } from './config'
import { standardResponses } from './libs/standard-responses'
import { handleErrors } from './libs/handle-errors'

import {
  fetchAllApplications as fetchAllBopsApplications,
  fetchApplication as fetchBopsApplication,
  fetchAllApplicationDocuments as fetchAllBopsApplicationDocuments,
  fetchAllApplicationPublicComments as fetchAllBopsApplicationPublicComments,
  fetchAllApplicationSpecialistComments as fetchAllBopsApplicationSpecialistComments,
  fetchApplicationSpecialistComment as fetchBopsApplicationSpecialistComment
} from '@dpr/handler-bops'
import { showRoutes } from './libs/show-routes'
import { SchemaModel } from './schema'
import { api } from './modules/api'
import { requireClientHeaders } from './libs/client-headers'
import { docs } from './modules/open-api'
import { dispatch, envelope, proxy, unhandled } from './libs/handle-requests'
import {
  buildPublished,
  convertPublished,
  csvResponse,
  datasetNotFound,
  fetchAllPublishedApplications,
  fetchPublishedApplication,
  parseDataset,
  STATUTORY_NOTE,
  STATUTORY_TITLE,
  statutoryIndex,
  toCsvRows
} from './libs/statutory'
import { OkResponseObject } from './libs/standard-responses/standard-response-objects'

/**
 * @file Types for authentication middleware
 */
export interface ApiOptions {
  enabled: boolean
  debug: boolean
  prefix?: string
  generateDocs?: boolean
}

const defaultOptions: ApiOptions = {
  enabled: true,
  debug: config.debug || false,
  prefix: ''
}

const app = (userOptions?: ApiOptions) => {
  const options: ApiOptions = {
    ...defaultOptions,
    ...userOptions
  }

  if (options.debug) {
    console.info(`[@dpr/api] options: ${JSON.stringify(options)}`)
  }

  const isProduction = config.environment === 'production' || false

  return (
    new Elysia({
      name: '@dpr/api',
      serve: {
        // no built-in option, but you can skip per route
      },
      normalize: false // disables some internal processing
    })
      .derive(() => ({
        _memBefore: process.memoryUsage().heapUsed
      }))
      .onAfterHandle(({ request, _memBefore }) => {
        if (options.debug) {
          const delta = Math.round(
            (process.memoryUsage().heapUsed - _memBefore) / 1024
          )
          const url = new URL(request.url)
          console.log(
            `[memory] ${request.method} ${url.pathname} +${delta}KB heap`
          )
        }
      })
      .use(cors({ origin: true }))
      .use(showRoutes(options.debug))
      .use(docs(isProduction, options.debug))
      .use(standardResponses)
      .use(SchemaModel)
      .use(handleErrors(options))
      .get('/health', () => {
        return {
          status: 'ok'
        }
      })
      // .group('/api/@next', (app) => {
      //   return app
      //     .use(applications)
      //     .use(documents)
      //     .use(publicComments)
      //     .use(specialistComments)
      // })
      // .group('/api/handlers/bops', (app) => {
      //   return app.use(
      //     handlerBops({
      //       debug: options.debug,
      //       enabled: true
      //     })
      //   )
      // })
      // .use(api)
      .use(requireClientHeaders)
      .group(
        '/api/@next',
        {
          // handler: true,
          detail: {
            tags: ['Private']
          }
        },
        (app) =>
          app
            .use(api)
            .get(
              `/applications`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                query: 'applications.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('applications.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  tags: ['Private'],
                  summary: 'Get applications',
                  description:
                    'Retrieves an unredacted list of all applications, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'applications.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('applications.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get application',
                  description:
                    'Retrieves a single unredacted application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/documents`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'documents.all.params',
                query: 'documents.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('documents.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get documents',
                  description:
                    'Retrieves a list of all unredacted documents for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/documents/:documentId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'documents.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('documents.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get document',
                  description:
                    'Retrieves a single unredacted application document information, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/publicComments`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'publicComments.all.params',
                query: 'publicComments.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('publicComments.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get public comments',
                  description:
                    'Retrieves a list of all public comments for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/publicComments/:publicCommentId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'publicComments.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('publicComments.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get public comment',
                  description:
                    'Retrieves a single application public comment, currently uses x-client header to filter by client'
                }
              }
            )
            .post(
              `/applications/:applicationId/publicComments`,
              ({ handler, client, request, body }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request, body)
                }),
              {
                params: 'publicComments.submit.params',
                body: 'publicComments.submit.body',
                ...(options.generateDocs && {
                  response: {
                    200: 'empty200'
                  }
                }),
                detail: {
                  security: [], // Remove this to make endpoint public
                  summary: 'Send public comment',
                  description:
                    'Creates a new public comment for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/specialistComments`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'specialists.all.params',
                query: 'specialists.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('specialists.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get specialist comments',
                  description:
                    'Retrieves a list of all specialists and their comments for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/specialistComments/:specialistId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'specialists.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('specialists.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get specialist',
                  description:
                    "Retrieves a single specialist's comments, currently uses x-client header to filter by client"
                }
              }
            )
      )
      .group(
        '/api/@next/public',
        {
          // handler: true,
          detail: {
            tags: ['Public']
          }
        },
        (app) =>
          app
            .get(
              `/applications`,
              ({ handler, client, query, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() => fetchAllBopsApplications(client, query))
                }),
              {
                query: 'public.applications.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.applications.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published applications',
                  description:
                    'Retrieves a redacted list of all applications, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId`,
              ({ handler, client, params, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() =>
                    fetchBopsApplication(client, params.applicationId)
                  )
                }),
              {
                params: 'public.applications.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.applications.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published application',
                  description:
                    'Retrieves a single redacted application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/statutory`,
              async ({ handler, client, params, request, set }) => {
                const result = await fetchPublishedApplication(
                  { handler, client, request },
                  params.applicationId
                )
                if (!result.ok) {
                  set.status = result.status.code
                  return { data: null, status: result.status }
                }
                return {
                  data: convertPublished(request, result.data),
                  status: OkResponseObject
                }
              },
              {
                params: 'public.applications.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.applications.statutory.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: `Preview published application as ${STATUTORY_TITLE}`,
                  description: `Converts a single published (redacted) application into every dataset of the ${STATUTORY_TITLE}, with a \`gaps\` report of the fields ODP could not fill and the MUST field coverage. A preview: use /public/statutory/{dataset} for the downloads. Returns 404 when the application does not exist. ${STATUTORY_NOTE}`
                }
              }
            )
            .get(
              `/applications/:applicationId/documents`,
              ({ handler, client, query, params, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() =>
                    fetchAllBopsApplicationDocuments(
                      client,
                      params.applicationId,
                      query
                    )
                  )
                }),
              {
                params: 'public.documents.all.params',
                query: 'public.documents.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.documents.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published documents',
                  description:
                    'Retrieves a list of all redacted documents for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/documents/:documentId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'public.documents.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.documents.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published document',
                  description:
                    'Retrieves a single redacted application document information, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/publicComments`,
              ({ handler, client, query, params, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() =>
                    fetchAllBopsApplicationPublicComments(
                      client,
                      params.applicationId,
                      query
                    )
                  )
                }),
              {
                params: 'public.publicComments.all.params',
                query: 'public.publicComments.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.publicComments.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published public comments',
                  description:
                    'Retrieves a list of all published public comments for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .post(
              `/applications/:applicationId/publicComments`,
              ({ handler, client, request, body }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request, body)
                }),
              {
                params: 'publicComments.submit.params',
                body: 'publicComments.submit.body',
                ...(options.generateDocs && {
                  response: {
                    200: 'empty200'
                  }
                }),
                detail: {
                  tags: ['Public'],
                  summary: 'Send public comment',
                  description:
                    'Creates a new public comment for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/publicComments/:publicCommentId`,
              ({ handler, client, request }) =>
                dispatch(handler, {
                  ...unhandled,
                  external: () => proxy(client, request)
                }),
              {
                params: 'public.publicComments.single.params',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.publicComments.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: 'Get published public comment',
                  description:
                    'Retrieves a single published application public comment, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/specialistComments`,
              ({ handler, client, query, params, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() =>
                    fetchAllBopsApplicationSpecialistComments(
                      client,
                      params.applicationId,
                      query
                    )
                  )
                }),
              {
                params: 'public.specialists.all.params',
                query: 'public.specialists.all.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.specialists.all.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  tags: ['Public'],
                  summary: 'Get published specialist comments',
                  description:
                    'Retrieves a list of all published specialists and their comments for a specific application, currently uses x-client header to filter by client'
                }
              }
            )
            .get(
              `/applications/:applicationId/specialistComments/:specialistId`,
              ({ handler, client, query, params, request }) =>
                dispatch(handler, {
                  external: () => proxy(client, request),
                  bops: envelope(() =>
                    fetchBopsApplicationSpecialistComment(
                      client,
                      params.applicationId,
                      params.specialistId,
                      query
                    )
                  )
                }),
              {
                params: 'public.specialists.single.params',
                query: 'public.specialists.single.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.specialists.single.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  tags: ['Public'],
                  summary: 'Get published specialist',
                  description:
                    "Retrieves a single published specialist's comments, currently uses x-client header to filter by client"
                }
              }
            )
            .get(
              `/statutory`,
              async ({ handler, client, request, set }) => {
                const result = await fetchAllPublishedApplications({
                  handler,
                  client,
                  request
                })
                if (!result.ok) {
                  set.status = result.status.code
                  return { data: null, status: result.status }
                }
                return statutoryIndex(
                  request,
                  buildPublished(request, result.data)
                )
              },
              {
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.statutory.index.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: `List ${STATUTORY_TITLE} datasets`,
                  description: `Lists the datasets of the ${STATUTORY_TITLE} with the number of records built from all of the client's published applications, and links to their JSON and CSV downloads. ${STATUTORY_NOTE}`
                }
              }
            )
            .get(
              `/statutory/:dataset`,
              async ({ handler, client, params, query, request, set }) => {
                const { dataset, format } = parseDataset(
                  params.dataset,
                  query.format
                )
                if (!dataset) {
                  set.status = 404
                  return datasetNotFound(params.dataset)
                }
                const result = await fetchAllPublishedApplications({
                  handler,
                  client,
                  request
                })
                if (!result.ok) {
                  set.status = result.status.code
                  return { data: null, status: result.status }
                }
                const records = buildPublished(request, result.data)
                  .datasets[dataset]
                if (format === 'csv') {
                  return csvResponse(
                    toCsvRows(records, dataset),
                    `${dataset}.csv`
                  )
                }
                return { data: records, status: OkResponseObject }
              },
              {
                params: 'public.statutory.dataset.params',
                query: 'public.statutory.dataset.query',
                ...(options.generateDocs && {
                  response: {
                    200: t.Union([
                      t.Ref('public.statutory.dataset.response'),
                      t.Ref('empty200')
                    ])
                  }
                }),
                detail: {
                  summary: `Download a ${STATUTORY_TITLE} dataset`,
                  description: `One dataset of the ${STATUTORY_TITLE} (planning-application, planning-application-data, site, decision-notice, planning-condition, decision-condition, section-106, planning-application-document or planning-permission-timeline) with the records of all of the client's published applications. Field names are spelled as in the specification. \`?format=csv\` (or a .csv suffix) returns text/csv with one column per field in specification order and list values joined with ;. planning-condition, decision-condition and section-106 are always empty because ODP has no source for them. Unknown datasets return 404. ${STATUTORY_NOTE}`
                }
              }
            )
      )
  )
}

export { app }
export type App = typeof app
