import { escapePointer } from './schema-set'

// ---------------------------------------------------------------------------
// JSON pointer helpers
// ---------------------------------------------------------------------------

export const pointerSegments = (pointer: string): string[] =>
  pointer === '' ? [] : pointer.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))

export const toPointer = (segments: string[]) => segments.map((s) => '/' + escapePointer(s)).join('')

export const parentPointer = (pointer: string) => toPointer(pointerSegments(pointer).slice(0, -1))

export const getAt = (value: unknown, pointer: string): { found: boolean; value?: unknown } => {
  let cur: unknown = value
  for (const seg of pointerSegments(pointer)) {
    if (cur && typeof cur === 'object' && seg in (cur as object)) {
      cur = (cur as Record<string, unknown>)[seg]
    } else {
      return { found: false }
    }
  }
  return { found: true, value: cur }
}

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** Keywords that judge a value itself, so the problem belongs to the object around it */
const VALUE_KEYWORDS = new Set(['type', 'const', 'enum', 'oneOfValues', 'format', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum'])

/**
 * The object an issue belongs to (its "task"):
 *  - a missing key: the object it is missing from
 *  - a key that is not allowed: the object it is in
 *  - a wrong value: the nearest object around it, unless the value is itself an object judged as a whole
 */
export const taskOf = (
  value: unknown,
  issue: { pointer: string; anchor: string; keyword: string; key?: string }
): string => {
  if (issue.keyword === 'required' || issue.keyword === 'profile') return issue.anchor
  let pointer = issue.keyword === 'additionalProperties' ? parentPointer(issue.pointer) : issue.pointer
  if (issue.keyword !== 'additionalProperties') {
    const here = getAt(value, pointer)
    if (here.found && isPlainObject(here.value) && !VALUE_KEYWORDS.has(issue.keyword)) return pointer
    pointer = parentPointer(pointer)
  }
  // Walk up to the nearest object that exists (skipping lists)
  for (;;) {
    const at = getAt(value, pointer)
    if ((at.found && isPlainObject(at.value)) || pointer === '') return pointer
    pointer = parentPointer(pointer)
  }
}
