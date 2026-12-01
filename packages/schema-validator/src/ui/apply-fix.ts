import { applyEdits, modify, type JSONPath } from 'jsonc-parser'
import type { Fix } from '../core/types'

/** JSON pointer → jsonc-parser path ("/files/0/name" → ['files', 0, 'name']) */
export const pointerToPath = (pointer: string): JSONPath =>
  pointer === ''
    ? []
    : pointer
        .slice(1)
        .split('/')
        .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
        .map((s) => (/^\d+$/.test(s) ? Number(s) : s))

const escapeSegment = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1')

/** Where the fixed value ends up, so the editor can select it afterwards */
export const fixTarget = (fix: Fix): string => (fix.kind === 'insertKey' && fix.key !== undefined ? `${fix.at}/${escapeSegment(fix.key)}` : fix.at)

/**
 * Apply one option of a quick fix to the document text. Pure, so it can be tested
 * without Monaco; the editor applies the result as a single undoable edit.
 */
export const applyFix = (text: string, fix: Fix, optionIndex = 0): string => {
  const option = fix.options[optionIndex]
  if (!option) return text
  const path = fix.kind === 'insertKey' && fix.key !== undefined ? [...pointerToPath(fix.at), fix.key] : pointerToPath(fix.at)
  const edits = modify(text, path, option.value, { formattingOptions: { insertSpaces: true, tabSize: 2 } })
  return applyEdits(text, edits)
}

/** Button / lightbulb text: "Blank ProposedAddress" → "Insert blank ProposedAddress" */
export const fixLabel = (fix: Pick<Fix, 'kind' | 'key'>, label: string): string => {
  if (/^(insert|replace|add)\b/i.test(label)) return label
  const rest = label.replace(/^Blank\b/, 'blank')
  return fix.kind === 'insertKey' ? `Insert ${rest}${fix.key ? ` as "${fix.key}"` : ''}` : `Replace with ${rest}`
}
