import { findNodeAtLocation, parseTree, type Node } from 'jsonc-parser'
import { pointerSegments } from './pointer'
import type { Issue } from './types'

export interface Span {
  offset: number
  length: number
}

const segmentsFor = (pointer: string) =>
  pointerSegments(pointer).map((s) => (/^\d+$/.test(s) ? Number(s) : s))

/**
 * Where to draw an issue in the source text.
 *  - wrong value: the value
 *  - field not allowed: the field name
 *  - missing field: the name of the object it should be in (or its opening brace)
 */
export const locateIssue = (tree: Node | undefined, issue: Pick<Issue, 'pointer' | 'anchor' | 'key' | 'keyword'>): Span => {
  if (!tree) return { offset: 0, length: 1 }
  const exact = findNodeAtLocation(tree, segmentsFor(issue.pointer))
  if (exact) {
    if (issue.keyword === 'additionalProperties' && exact.parent?.type === 'property') {
      const key = exact.parent.children?.[0]
      if (key) return { offset: key.offset, length: key.length }
    }
    return { offset: exact.offset, length: Math.max(1, exact.length) }
  }
  const anchor = findNodeAtLocation(tree, segmentsFor(issue.anchor)) ?? tree
  // Prefer the property name that owns the anchor object ("application": {)
  if (anchor.parent?.type === 'property') {
    const key = anchor.parent.children?.[0]
    if (key) return { offset: key.offset, length: key.length }
  }
  return { offset: anchor.offset, length: 1 }
}

export const parseForLocations = (text: string) => parseTree(text)

/** 1-based line/column for an offset (used by the CLI) */
export const lineCol = (text: string, offset: number) => {
  let line = 1
  let last = -1
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++
      last = i
    }
  }
  return { line, column: offset - last }
}
