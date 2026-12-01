import publishedRaw from 'digital-planning-data-schemas/examples/postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json?raw'
import fullRaw from 'digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json?raw'
import type { Target } from '../core/types'

/**
 * The upstream examples (digital-planning-data-schemas/examples), in one place for the Guide's
 * "See an example" blocks and the Validate JSON tab's "Load an example".
 *
 * Two are bundled with the page (the Guide shows them straight away); every other one is loaded
 * when picked, so the page stays small. The list must match the installed package: a test checks it.
 */

/** The examples the Guide shows: one application, as each schema has it */
export const PUBLISHED_EXAMPLE = publishedRaw
export const FULL_EXAMPLE = fullRaw

export const EXAMPLES_ON_GITHUB = 'https://github.com/theopensystemslab/digital-planning-data-schemas/tree/main/examples'

/** File (under examples/) → its text */
const FILES: [string, () => Promise<string>][] = [
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-01-submission.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-01-submission.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-02-validation-01-invalid.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-02-validation-01-invalid.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-00-assessment-in-progress.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-00-assessment-in-progress.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-01-council-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-01-council-determined.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-02-assessment-in-committee.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-02-assessment-in-committee.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-03-committee-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-04-assessment-03-committee-determined.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-00-appeal-lodged.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-00-appeal-lodged.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-01-appeal-validated.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-01-appeal-validated.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-02-appeal-started.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-02-appeal-started.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-03-appeal-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-05-appeal-03-appeal-determined.json?raw')).default],
  ['postSubmissionApplication/lawfulDevelopmentCertificate/proposed-06-assessment-withdrawn.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/lawfulDevelopmentCertificate/proposed-06-assessment-withdrawn.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-01-submission.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-01-submission.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-02-validation-01-invalid.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-02-validation-01-invalid.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-03-consultation.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-03-consultation.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-00-assessment-in-progress.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-00-assessment-in-progress.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-01-council-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-01-council-determined.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-02-assessment-in-committee.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-02-assessment-in-committee.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json', () => Promise.resolve(fullRaw)],
  ['postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-00-appeal-lodged.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-00-appeal-lodged.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-01-appeal-validated.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-01-appeal-validated.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-02-appeal-started.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-02-appeal-started.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-03-appeal-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-05-appeal-03-appeal-determined.json?raw')).default],
  ['postSubmissionApplication/planningPermission/fullHouseholder-06-assessment-withdrawn.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/planningPermission/fullHouseholder-06-assessment-withdrawn.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-01-submission.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-01-submission.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-02-validation-01-invalid.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-02-validation-01-invalid.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-03-consultation.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-03-consultation.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-04-assessment-00-assessment-in-progress.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-04-assessment-00-assessment-in-progress.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-04-assessment-01-council-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-04-assessment-01-council-determined.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-04-assessment-02-assessment-in-committee.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-04-assessment-02-assessment-in-committee.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-04-assessment-03-committee-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-04-assessment-03-committee-determined.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-05-appeal-00-appeal-lodged.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-05-appeal-00-appeal-lodged.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-05-appeal-01-appeal-validated.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-05-appeal-01-appeal-validated.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-05-appeal-02-appeal-started.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-05-appeal-02-appeal-started.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-05-appeal-03-appeal-determined.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-05-appeal-03-appeal-determined.json?raw')).default],
  ['postSubmissionApplication/priorApproval/largerExtension-06-assessment-withdrawn.json', async () => (await import('digital-planning-data-schemas/examples/postSubmissionApplication/priorApproval/largerExtension-06-assessment-withdrawn.json?raw')).default],
  ['postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json', () => Promise.resolve(publishedRaw)],
]

export type ExampleSchema = 'published' | 'full'

export interface UpstreamExample {
  /** Path under examples/, e.g. postSubmissionApplication/planningPermission/fullHouseholder-01-submission.json */
  file: string
  /** published = PostSubmissionPublishedApplication (public API); full = PostSubmissionApplication (internal API) */
  schema: ExampleSchema
  /** Application type, from the folder: "Planning permission" */
  type: string
  /** From the file name: "Full householder · 04 assessment · committee determined" */
  name: string
  load: () => Promise<string>
}

const SCHEMA_FOLDER: Record<string, ExampleSchema> = {
  postSubmissionPublishedApplication: 'published',
  postSubmissionApplication: 'full'
}

/** "fullHouseholder" → "Full householder" */
export const words = (camel: string) => {
  const s = camel.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * A friendly name from a file name:
 *   fullHouseholder-04-assessment-03-committee-determined → "Full householder · 04 assessment · committee determined"
 *   proposed-02-validation-01-invalid → "Proposed · 02 validation · invalid"
 */
export const friendlyName = (file: string) => {
  const base = (file.split('/').pop() ?? file).replace(/\.json$/, '')
  const [first = '', ...rest] = base.split('-')
  const groups: string[][] = []
  for (const t of rest) {
    if (/^\d+$/.test(t)) groups.push(groups.length === 0 ? [t] : [])
    else if (groups.length === 0) groups.push([t])
    else groups[groups.length - 1]?.push(t)
  }
  return [words(first), ...groups.filter((g) => g.length > 0).map((g) => g.join(' '))].join(' · ')
}

export const UPSTREAM_EXAMPLES: UpstreamExample[] = FILES.map(([file, load]) => {
  const [folder = '', type = ''] = file.split('/')
  return { file, schema: SCHEMA_FOLDER[folder] ?? 'full', type: words(type), name: friendlyName(file), load }
})

/** For a select: one group per schema and application type */
export const exampleGroups = (): { label: string; examples: UpstreamExample[] }[] => {
  const groups = new Map<string, UpstreamExample[]>()
  for (const ex of [...UPSTREAM_EXAMPLES].sort((a, b) => (a.schema === b.schema ? 0 : a.schema === 'published' ? -1 : 1))) {
    const label = `${ex.schema === 'published' ? 'Public' : 'Internal'} · ${ex.type}`
    groups.set(label, [...(groups.get(label) ?? []), ex])
  }
  return [...groups].map(([label, examples]) => ({ label, examples }))
}

/** What the schema of an example is checked as */
export const exampleTarget = (ex: UpstreamExample): Target => ex.schema

/* ---------- what the Guide shows ---------- */

type Json = Record<string, unknown>

const obj = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})

/**
 * The published example with its submission reduced to what the DPR minimum needs:
 * the applicant, the property's address and boundary, and the proposal.
 */
export const dprReduced = (published: unknown = JSON.parse(publishedRaw)): Json => {
  const app = structuredClone(obj(published))
  const data = obj(obj(app.submission).data)
  const property = obj(data.property)
  app.submission = {
    data: {
      applicant: data.applicant,
      property: { address: property.address, boundary: property.boundary },
      proposal: data.proposal
    }
  }
  return app
}

/** The example application for what the LPA is aiming for */
export const exampleApplication = (target: Target): Json =>
  target === 'dpr' ? dprReduced() : (JSON.parse(target === 'full' ? fullRaw : publishedRaw) as Json)

/** An application with everything but its type and data.application shortened to "…" */
export const shortened = (app: unknown): Json => {
  const a = obj(app)
  const data = obj(a.data)
  return {
    ...Object.fromEntries(Object.keys(a).map((k) => [k, '…'])),
    applicationType: a.applicationType,
    data: { ...Object.fromEntries(Object.keys(data).map((k) => [k, '…'])), application: data.application }
  }
}

/** ApiResponse with pagination: what the list endpoint returns */
export const listEnvelope = (app: unknown): Json => {
  const a = shortened(app)
  const b = structuredClone(a)
  const application = obj(obj(b.data).application)
  if (typeof application.reference === 'string') application.reference = application.reference.replace(/\d+/, (n) => String(Number(n) + 1).padStart(n.length, '0'))
  return {
    data: [a, b, '…'],
    pagination: { resultsPerPage: 10, currentPage: 1, totalPages: 3, totalResults: 25, totalAvailableItems: 25 },
    status: { code: 200, message: 'OK' }
  }
}

/** ApiResponseNoPagination: what the single endpoint returns */
export const singleEnvelope = (app: unknown): Json => ({ data: shortened(app), status: { code: 200, message: 'OK' } })
