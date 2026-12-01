/**
 * Shared types for the conformance checker.
 *
 * The model (see schema-plan.md §1.2):
 *  - blocks   – what an application is made of (Application, Submission, Documents, …)
 *  - levels   – the compliance "dial" (0 Well-formed → 1 Key fields → 2 Full standard)
 *  - contract – how an API is specified (endpoints, wrappers, data)
 */

/**
 * Which upstream schema the data should meet. `dpr` is PostSubmissionPublished with a
 * reduced submission (applicant, property address/boundary, proposal): the bare
 * minimum for the Digital Planning Register.
 */
export type Target = 'published' | 'full' | 'dpr'

/** Plain names, in the order an LPA works through them */
export const TARGET_LABEL: Record<Target, string> = {
  dpr: 'Ready for the Planning Register',
  published: 'Full public standard',
  full: 'Full internal standard'
}

/** The schema behind each target (small print next to the plain name) */
export const TARGET_SCHEMA: Record<Target, string> = {
  dpr: 'DPR minimum · PostSubmissionPublished with a reduced submission',
  published: 'Public API · PostSubmissionPublished',
  full: 'Internal API · PostSubmission'
}

/** How the JSON is wrapped. `auto` guesses from the shape. */
export type Wrapper = 'auto' | 'none' | 'apiResponse' | 'apiResponsePaginated'

export type BlockId =
  | 'application'
  | 'submission'
  | 'documents'
  | 'publicComments'
  | 'specialistComments'

export type Level = 0 | 1 | 2

/** pass = meets the level, fail = does not, absent = block not supplied, na = not checked */
export type CellState = 'pass' | 'fail' | 'absent' | 'na'

export type Severity = 'error' | 'warning' | 'info'

/** One problem in the data, already in plain English */
export interface Issue {
  /** JSON pointer to the thing that is wrong (for a missing field: where it should be) */
  pointer: string
  /** JSON pointer to the closest thing that exists, used to place the marker */
  anchor: string
  /** The field name, when the issue is about one key (missing / not allowed) */
  key?: string
  block: BlockId
  /** The lowest level this issue stops the block reaching */
  blocksLevel: Level
  severity: Severity
  message: string
  /** Why: the rule that produced it, e.g. "Level 1 · Key fields" or "PostSubmissionPublished › data.application" */
  why: string
  keyword: string
  /** A suggested edit that resolves this issue (attached to one issue per object) */
  fix?: Fix
  /** Pointer of the object this issue belongs to: the "task" it is part of (same base as pointer) */
  task: string
}

export interface FixOption {
  /** e.g. "Blank ProposedAddress", "Blank GeoJSON Feature", "Blank address (keeps your values)" */
  label: string
  /** JSON value to put in place */
  value: unknown
}

export interface Fix {
  /** insertKey: add `key` into the object at `at`; replaceValue: replace the value at `at` */
  kind: 'insertKey' | 'replaceValue'
  /** JSON pointer relative to the whole document (same base as Issue.pointer) */
  at: string
  key?: string
  options: FixOption[]
}

export interface BlockResult {
  block: BlockId
  present: boolean
  /** State at each level, index = level */
  levels: [CellState, CellState, CellState]
  /** Highest level met, or null if not even level 0 (or absent) */
  achieved: Level | null
  issues: Issue[]
}

/** Result for one application record */
export interface ApplicationResult {
  /** Pointer to the record within the document, '' or '/data' or '/data/3' */
  base: string
  reference?: string
  applicationType?: string
  /** Set when applicationType was unknown and we checked against the closest one */
  assumedType?: string
  blocks: BlockResult[]
  /** Lowest achieved level across the blocks that are present */
  achieved: Level | null
}

export interface DocumentResult {
  target: Target
  wrapper: Exclude<Wrapper, 'auto'>
  /** JSON syntax error, if any (then nothing else is checked) */
  parseError?: { message: string; offset: number; length: number }
  /** Problems with the envelope (ApiResponse / pagination) */
  envelope: Issue[]
  applications: ApplicationResult[]
  /** Every issue, with pointers relative to the whole document */
  issues: Issue[]
}
