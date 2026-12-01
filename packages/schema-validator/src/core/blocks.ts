import type { BlockId, Level } from './types'

export interface BlockDef {
  id: BlockId
  label: string
  /** Pointers (from the application root) that belong to this block */
  prefixes: string[]
  /** What it is, in plain words */
  summary: string
  /** Is the block required by the schema? */
  required: boolean
  /** Basic JSON type the block must have to be "well-formed" (Level 0) */
  shape: { pointer: string; type: 'object' | 'array' }
}

/**
 * The five blocks an application is made of (schema-notes.md, point 6).
 * Documents and comments are separate blocks — they are not "the application".
 */
export const BLOCKS: BlockDef[] = [
  {
    id: 'application',
    label: 'Application',
    prefixes: ['/applicationType', '/data', '/metadata'],
    summary: 'Reference, type, status, stage, key dates, case officer',
    required: true,
    shape: { pointer: '/data', type: 'object' }
  },
  {
    id: 'submission',
    label: 'Submission',
    prefixes: ['/submission'],
    summary: 'What was applied for: site, proposal, applicant',
    required: true,
    shape: { pointer: '/submission', type: 'object' }
  },
  {
    id: 'documents',
    label: 'Documents',
    prefixes: ['/files'],
    summary: 'The list of documents (not the files themselves)',
    required: false,
    shape: { pointer: '/files', type: 'array' }
  },
  {
    id: 'publicComments',
    label: 'Public comments',
    prefixes: ['/comments/public'],
    summary: 'Comments from the public, redacted for publishing',
    required: false,
    shape: { pointer: '/comments/public', type: 'object' }
  },
  {
    id: 'specialistComments',
    label: 'Specialist comments',
    prefixes: ['/comments/specialist'],
    summary: 'Comments from consultees and specialists',
    required: false,
    shape: { pointer: '/comments/specialist', type: 'object' }
  }
]

export const BLOCK = Object.fromEntries(BLOCKS.map((b) => [b.id, b])) as Record<BlockId, BlockDef>

/** Which block a pointer (relative to the application) belongs to */
export const blockOf = (pointer: string): BlockId => {
  for (const b of BLOCKS) {
    if (b.prefixes.some((p) => pointer === p || pointer.startsWith(p + '/'))) return b.id
  }
  return 'application'
}

export interface LevelDef {
  level: Level
  name: string
  question: string
}

/** The compliance dial (schema-plan.md §1.2). Level 2 is whichever schema is the target. */
export const LEVELS: LevelDef[] = [
  { level: 0, name: 'Well-formed', question: 'Is it the right basic shape, and can we tell what kind of application it is?' },
  { level: 1, name: 'Key fields', question: 'Does it have the fields the Digital Planning Register needs, with valid values?' },
  { level: 2, name: 'Full standard', question: 'Does it meet the whole ODP schema?' }
]
