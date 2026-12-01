import { BLOCK, LEVELS } from '../core/blocks'
import { taskLabel } from '../core/tasks'
import { TARGET_LABEL, type DocumentResult, type Fix, type Issue, type Level, type Severity } from '../core/types'

/**
 * Problems grouped into "fix cards": one card per object to fix (a task), with
 * identical problems across the applications of a list response collapsed into one row.
 * Pure (no Monaco, no React) so it can be tested directly.
 */

/** Does this result meet its target? (parses, has an application, no errors or warnings) */
export const documentPasses = (r: DocumentResult): boolean =>
  !r.parseError && r.applications.length > 0 && r.issues.every((i) => i.severity === 'info')

/** "/data/3/submission" → "/data/*\/submission": the same place in every application of a list */
export const pointerPattern = (pointer: string): string => pointer.replace(/^\/data\/\d+(?=\/|$)/, '/data/*')

/** Which application of a list a pointer is in ("/data/3/…" → 3) */
export const applicationIndex = (pointer: string): number | undefined => {
  const m = /^\/data\/(\d+)(?=\/|$)/.exec(pointer)
  return m ? Number(m[1]) : undefined
}

export interface ProblemRow {
  id: string
  message: string
  severity: Severity
  blocksLevel: Level
  why: string
  /** Every occurrence, in document order (the first one is revealed on click) */
  issues: Issue[]
  /** How many applications this appears in (lists only, else 1) */
  applications: number
  /** A suggested edit, from the first occurrence that has one */
  fix?: Fix
}

export interface FixCard {
  id: string
  /** Plain path of the object, relative to the application, e.g. "submission.data.property.address" */
  title: string
  /** The object, in the first application it appears in */
  pointer: string
  envelope: boolean
  /** Lowest level its problems block */
  level: Level
  /** Distinct problems (rows) */
  problems: number
  /** Every occurrence across applications */
  occurrences: number
  /** Only recommendations: does not stop the target */
  infoOnly: boolean
  impact: string
  rows: ProblemRow[]
  /** Every distinct fix offered in this card */
  fixes: Fix[]
  /** "What good looks like": the expected shape of the object, if we know it */
  example?: { caption: string; value: unknown }
}

export interface FixCardsResult {
  cards: FixCard[]
  /** Cards that stop the current target */
  blocking: number
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The application base an issue belongs to (longest matching), or '' */
const baseOf = (bases: string[], pointer: string) =>
  bases.reduce((best, b) => ((pointer === b || pointer.startsWith(b + '/')) && b.length > best.length ? b : best), '')

const fixKey = (f: Fix) => `${f.kind}|${f.at}|${f.key ?? ''}`

const isKeepOption = (label: string) => /keeps your values/i.test(label)

const exampleFor = (pointer: string, fixes: Fix[]): FixCard['example'] => {
  const replace = fixes.find((f) => f.kind === 'replaceValue' && f.at === pointer)
  if (replace) {
    const option = replace.options.find((o) => !isKeepOption(o.label)) ?? replace.options[0]
    if (option) return { caption: option.label.replace(/^Blank\s+/i, '').replace(/\s*\(keeps your values\)/i, ''), value: option.value }
  }
  const inserts = fixes.filter((f) => f.kind === 'insertKey' && f.at === pointer && f.key !== undefined)
  if (inserts.length > 0) {
    const value: Record<string, unknown> = {}
    for (const f of inserts) if (f.key !== undefined && f.options[0]) value[f.key] = f.options[0].value
    return { caption: 'The missing fields', value }
  }
  return undefined
}

const impactOf = (card: Pick<FixCard, 'envelope' | 'level' | 'infoOnly'>, block: Issue['block'], target: DocumentResult['target']) => {
  if (card.infoOnly) return 'Recommended: does not stop this step'
  const name = LEVELS[card.level]?.name ?? ''
  if (card.envelope) return `Stops the response being read as an API response (Level ${card.level} · ${name})`
  if (card.level === 0) return `Stops ${BLOCK[block].label.toLowerCase()} being read at all (Level 0 · ${name})`
  if (card.level === 1) return `Missing what the Planning Register needs (Level 1 · ${name})`
  return `Needed for “${TARGET_LABEL[target]}” (Level 2 · ${name})`
}

/** Group a result's issues into fix cards, ordered by impact: lowest level first, then most problems */
export const buildFixCards = (result: DocumentResult, opts: { showInfo: boolean }): FixCardsResult => {
  const bases = result.applications.map((a) => a.base)
  const appCount = result.applications.length
  const envelope = new Set(result.envelope)
  const order = new Map(result.issues.map((i, n) => [i, n]))
  const shown = [...result.issues, ...result.envelope.filter((i) => !order.has(i))].filter((i) => opts.showInfo || i.severity !== 'info')

  const groups = new Map<string, Issue[]>()
  for (const i of shown) {
    const id = envelope.has(i) ? 'envelope' : `task:${pointerPattern(i.task)}`
    const list = groups.get(id)
    if (list) list.push(i)
    else groups.set(id, [i])
  }

  const firstOf = new Map<string, number>()
  const cards = [...groups.entries()].map(([id, issues]): FixCard => {
    firstOf.set(id, Math.min(...issues.map((i) => order.get(i) ?? -1)))
    const isEnvelope = id === 'envelope'
    const first = issues[0]
    const pointer = isEnvelope ? '' : (first?.task ?? '')
    const base = baseOf(bases, pointer)
    const relative = pointer.slice(base.length)

    const rowMap = new Map<string, Issue[]>()
    for (const i of issues) {
      const key = `${i.message}\u0000${pointerPattern(i.pointer)}`
      const list = rowMap.get(key)
      if (list) list.push(i)
      else rowMap.set(key, [i])
    }
    const rows = [...rowMap.entries()].flatMap(([key, list]): ProblemRow[] => {
      const head = list[0]
      if (!head) return []
      const apps = new Set(list.map((i) => applicationIndex(i.pointer) ?? -1))
      return [{
        id: key,
        message: head.message,
        severity: list.reduce<Severity>((s, i) => (SEVERITY_ORDER[i.severity] < SEVERITY_ORDER[s] ? i.severity : s), 'info'),
        blocksLevel: list.reduce<Level>((m, i) => (i.blocksLevel < m ? i.blocksLevel : m), 2),
        why: head.why,
        issues: list,
        applications: apps.size,
        fix: list.find((i) => i.fix)?.fix
      }]
    })
    rows.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.blocksLevel - b.blocksLevel)

    const counting = issues.filter((i) => i.severity !== 'info')
    const infoOnly = counting.length === 0
    const level = counting.reduce<Level>((m, i) => (i.blocksLevel < m ? i.blocksLevel : m), 2)
    const fixes = [...new Map(rows.flatMap((r) => (r.fix ? [[fixKey(r.fix), r.fix] as const] : []))).values()]
    const card = { envelope: isEnvelope, level, infoOnly }
    const inApps = new Set(issues.map((i) => applicationIndex(i.pointer) ?? -1)).size
    const impact = impactOf(card, first?.block ?? 'application', result.target) + (appCount > 1 && !isEnvelope ? ` · in ${inApps} of ${appCount} applications` : '')
    return {
      id,
      title: isEnvelope ? `The response wrapper (${result.wrapper === 'apiResponsePaginated' ? 'ApiResponse with pagination' : 'ApiResponse'})` : relative ? taskLabel(relative) : 'The application (top level)',
      pointer,
      ...card,
      problems: rows.filter((r) => opts.showInfo || r.severity !== 'info').length,
      occurrences: issues.length,
      impact,
      rows,
      fixes,
      example: exampleFor(pointer, fixes)
    }
  })

  cards.sort((a, b) => Number(a.infoOnly) - Number(b.infoOnly) || a.level - b.level || b.problems - a.problems || b.occurrences - a.occurrences || (firstOf.get(a.id) ?? 0) - (firstOf.get(b.id) ?? 0))
  return { cards, blocking: cards.filter((c) => !c.infoOnly).length }
}

export const cardHeading = (c: Pick<FixCard, 'title' | 'problems'>) => `${c.title} — ${plural(c.problems, 'problem')}`

/** "Missing status (12 of 20 applications)" */
export const rowLabel = (row: Pick<ProblemRow, 'message' | 'applications'>, appCount: number) =>
  appCount > 1 && row.applications > 1 ? `${row.message} (${row.applications} of ${appCount} applications)` : row.message
