import type { Target } from '../core/types'
import { PUBLISHED_EXAMPLE as publishedRaw } from './upstream-examples'

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * A typical LPA response, in the shape a real council's API returned it (one
 * householder application from a Uniform back office, November 2026), but
 * ANONYMISED for the public site: the reference, ids, organisation code, URLs,
 * address, UPRN, coordinates and boundary are all made up. Names were already
 * hidden by the council ("[DATA HIDDEN]").
 */
const LPA_RESPONSE = {
  pagination: {
    totalResults: 1,
    resultsPerPage: 1,
    totalAvailableItems: 12,
    totalPages: 12,
    orderBy: '',
    returnedAt: '2026-11-26T15:48:51.136Z',
    UniformFME_apiVersion: '1.0',
    sortBy: 'receivedAt',
    currentPage: 1
  },
  data: [
    {
      applicationType: 'pp.full.householder',
      metadata: {
        schema: 'https://theopensystemslab.github.io/digital-planning-data-schemas/0.7.5/schemas/postSubmissionApplication.json',
        generatedAt: '2026-11-26T15:48:51.130Z',
        organisation: 'LPA',
        id: '0c9e6b1a-4d2f-4f7e-9a51-2b7d3c8e1f00',
        submittedAt: '2026-11-26T15:48:51.130Z'
      },
      data: {
        assessment: {
          expiryDate: '2026-10-29',
          decisionNotice: { url: 'https://planning.example.gov.uk/applications/24-0123-HSE/decision-notice' },
          planningOfficerDecision: 'refused',
          planningOfficerDecisionDate: '2026-11-26'
        },
        application: { reference: '24-0123-HSE', stage: 'assessment', publishedAt: '2026-10-01T00:00:00Z', status: 'determined' },
        caseOfficer: { name: 'Planning Service' },
        localPlanningAuthority: { publicCommentsAcceptedUntilDecision: true },
        submission: { submittedAt: '2026-10-01T00:00:00Z' },
        validation: { isValid: true, receivedAt: '2026-10-01T00:00:00Z', validatedAt: '2026-10-01T00:00:00Z' }
      },
      submission: {
        applicationType: 'pp.full.householder',
        metadata: {
          schema: 'https://theopensystemslab.github.io/digital-planning-data-schemas/0.7.5/schemas/postSubmissionApplication.json',
          service: { fee: { notApplicable: true }, files: { optional: [], required: [], recommended: [] }, url: 'https://planning.example.gov.uk/' },
          organisation: 'LPA',
          id: '0c9e6b1a-4d2f-4f7e-9a51-2b7d3c8e1f00',
          source: 'uniform',
          submittedAt: '2026-10-01T00:00:00Z'
        },
        data: {
          proposal: { projectType: ['alter'], description: 'Single storey rear extension following demolition of the existing garage' },
          application: {
            fee: {
              payable: '548',
              exemption: { resubmission: false, disability: false },
              reduction: { sports: false, parishCouncil: false, alternative: false },
              calculated: '548'
            },
            declaration: { accurate: true, connection: { value: 'none' } }
          },
          property: {
            boundary: {
              area: { squareMetres: 486.15 },
              site: {
                geometry: {
                  coordinates: [
                    [
                      [-0.1201, 51.5001],
                      [-0.1195, 51.5001],
                      [-0.1195, 51.5005],
                      [-0.1201, 51.5005],
                      [-0.1201, 51.5001]
                    ]
                  ],
                  type: 'Polygon'
                },
                type: 'Feature'
              }
            },
            address: {
              uprn: '000000000001',
              town: 'Sampletown',
              latitude: 51.5003,
              x: 530000,
              postcode: 'AA1 1AA',
              y: 180000,
              source: 'Uniform',
              title: '12 Example Road Sampletown AA1 1AA ',
              singleLine: '12 Example Road Sampletown AA1 1AA ',
              longitude: -0.1198
            },
            type: 'residential'
          },
          user: { role: 'applicant' },
          applicant: {
            agent: { name: { last: '[DATA HIDDEN]', first: '[DATA HIDDEN]' } },
            address: { sameAsSiteAddress: false },
            name: { last: '[DATA HIDDEN]', first: '[DATA HIDDEN]' },
            type: 'individual'
          }
        },
        responses: [],
        files: []
      }
    }
  ]
}

/** A realistic set of mistakes, like the JSON LPAs send us */
const broken = () => {
  const app: any = JSON.parse(publishedRaw)
  app.applicationType = 'pp.full.housholder'
  delete app.data.application.reference
  app.data.application.stage = 'assesment'
  app.data.application.decisionType = 'delegated'
  app.data.validation.receivedAt = '18/02/2024'
  app.data.consultation.siteNotice = 'yes'
  app.files[0].nmae = app.files[0].name
  delete app.files[0].name
  app.files[1].url = app.files[1].redactedUrl
  delete app.files[1].redactedUrl
  app.comments.public.comments[0].comment = 'I object to this'
  return { data: app, status: { code: 200, message: 'OK' } }
}

const list = () => {
  const a: any = JSON.parse(publishedRaw)
  const b: any = JSON.parse(publishedRaw)
  b.data.application.reference = 'XYZ-456-ABC'
  delete b.data.application.status
  return { data: [a, b], pagination: { resultsPerPage: 10, currentPage: 1, totalPages: 1, totalResults: 2 } }
}

export interface Example {
  id: string
  label: string
  target: Target
  text: () => string
}

export const EXAMPLES: Example[] = [
  { id: 'broken', label: 'Broken LPA response (public)', target: 'published', text: () => JSON.stringify(broken(), null, 2) },
  { id: 'lpa', label: 'Typical LPA response, anonymised (internal)', target: 'full', text: () => JSON.stringify(LPA_RESPONSE, null, 2) },
  { id: 'list', label: 'List with pagination (public)', target: 'published', text: () => JSON.stringify(list(), null, 2) }
]
// Every upstream example (valid, per schema, type and stage) is listed from ./upstream-examples
