import type { BlockId, Target } from './types'

/**
 * Level 1 · Key fields.
 *
 * DRAFT. Derived from `DprPlanningApplication` in the DPR repo
 * (src/types/definitions.d.ts), translated into PostSubmission paths. It is the
 * set of fields the Digital Planning Register actually reads.
 *
 * schema-plan.md (decision 2) proposes this list moves into the ODP repo as data,
 * so the DPR and this checker read the same definition. Until then it lives here.
 *
 * Pointers are from the application root. `*` means every item in an array.
 * Where several pointers are listed, any one of them is enough.
 */
export interface ProfileRule {
  block: BlockId
  label: string
  pointers: string[] | Record<Exclude<Target, 'dpr'>, string[]>
  need: 'required' | 'recommended'
  /** Why the DPR needs it, shown to the LPA */
  reason: string
  /** Only check when this is true for the application */
  when?: (application: Record<string, unknown>) => boolean
}

const pastSubmission = (a: Record<string, unknown>) =>
  (a.data as { application?: { stage?: unknown } } | undefined)?.application?.stage !== 'submission'

const isDetermined = (a: Record<string, unknown>) =>
  (a.data as { application?: { status?: unknown } } | undefined)?.application?.status === 'determined'

export const DPR_MINIMUM: ProfileRule[] = [
  // Application
  { block: 'application', label: 'Application type', pointers: ['/applicationType'], need: 'required', reason: 'Decides which rules apply and how the application is labelled' },
  { block: 'application', label: 'Reference', pointers: ['/data/application/reference'], need: 'required', reason: 'Identifies the application in search and links' },
  { block: 'application', label: 'Status', pointers: ['/data/application/status'], need: 'required', reason: 'Shown on every application page' },
  { block: 'application', label: 'Stage', pointers: ['/data/application/stage'], need: 'required', reason: 'Drives the progress timeline' },
  { block: 'application', label: 'Comments accepted until decision', pointers: ['/data/localPlanningAuthority/publicCommentsAcceptedUntilDecision'], need: 'required', reason: 'Decides whether people can still comment' },
  { block: 'application', label: 'Date received', pointers: ['/data/validation/receivedAt'], need: 'required', reason: 'Shown as the received date and used for sorting', when: pastSubmission },
  { block: 'application', label: 'Date valid', pointers: ['/data/validation/validatedAt'], need: 'recommended', reason: 'Shown as the valid-from date' },
  { block: 'application', label: 'Date published', pointers: ['/data/application/publishedAt'], need: 'recommended', reason: 'Used to sort the newest applications first' },
  { block: 'application', label: 'Consultation start', pointers: ['/data/consultation/startDate'], need: 'recommended', reason: 'Shown when the consultation is open' },
  { block: 'application', label: 'Consultation end', pointers: ['/data/consultation/endDate'], need: 'recommended', reason: 'Tells people the last day to comment' },
  { block: 'application', label: 'Expiry date', pointers: ['/data/assessment/expiryDate'], need: 'recommended', reason: 'Shown as the target decision date' },
  { block: 'application', label: 'Decision', pointers: ['/data/assessment/planningOfficerDecision', '/data/assessment/committeeDecision'], need: 'recommended', reason: 'Shown once the application is determined', when: isDetermined },
  { block: 'application', label: 'Case officer', pointers: ['/data/caseOfficer/name'], need: 'recommended', reason: 'Shown as the contact for the application' },
  // Submission (the DPR only reads a handful of fields from it)
  { block: 'submission', label: 'Site address', pointers: ['/submission/data/property/address'], need: 'required', reason: 'Every application is listed and searched by address' },
  { block: 'submission', label: 'Proposal description', pointers: ['/submission/data/proposal/description'], need: 'required', reason: 'The main description people read' },
  { block: 'submission', label: 'Site boundary', pointers: ['/submission/data/property/boundary'], need: 'recommended', reason: 'Draws the site on the map' },
  { block: 'submission', label: 'Applicant', pointers: ['/submission/data/applicant'], need: 'recommended', reason: 'Shows the applicant or agent, where published' },
  // Documents
  { block: 'documents', label: 'Document name', pointers: ['/files/*/name'], need: 'required', reason: 'Shown in the documents list' },
  { block: 'documents', label: 'Document link', pointers: { published: ['/files/*/redactedUrl'], full: ['/files/*/url'] }, need: 'required', reason: 'Lets people open the document' },
  { block: 'documents', label: 'Document type', pointers: ['/files/*/type'], need: 'recommended', reason: 'Used to group and filter documents' },
  // Public comments
  { block: 'publicComments', label: 'Comment text', pointers: { published: ['/comments/public/comments/*/commentRedacted'], full: ['/comments/public/comments/*/comment'] }, need: 'required', reason: 'The comment itself' },
  { block: 'publicComments', label: 'Comment date', pointers: ['/comments/public/comments/*/metadata/publishedAt', '/comments/public/comments/*/metadata/submittedAt'], need: 'required', reason: 'Shown with each comment' },
  { block: 'publicComments', label: 'Sentiment', pointers: ['/comments/public/comments/*/sentiment'], need: 'recommended', reason: 'Shown as support, neutral or objection' },
  // Specialist comments
  { block: 'specialistComments', label: 'Specialist name', pointers: ['/comments/specialist/comments/*/name'], need: 'required', reason: 'Shows who was consulted' },
  { block: 'specialistComments', label: 'Specialist comment', pointers: { published: ['/comments/specialist/comments/*/comments/*/commentRedacted'], full: ['/comments/specialist/comments/*/comments/*/comment'] }, need: 'required', reason: 'The comment itself' },
  { block: 'specialistComments', label: 'Specialist sentiment', pointers: ['/comments/specialist/comments/*/comments/*/sentiment'], need: 'recommended', reason: 'Shown as approved, objected or amendments needed' }
]

export const rulePointers = (rule: ProfileRule, target: Target): string[] =>
  Array.isArray(rule.pointers) ? rule.pointers : rule.pointers[target === 'dpr' ? 'published' : target]
