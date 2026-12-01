import { BLOCKS } from './blocks'
import { pointerSegments } from './pointer'
import type { BlockId, Issue, Level } from './types'

/** The issues that belong to one object: something to fix in one go */
export interface Task {
  /** The object pointer */
  pointer: string
  /** Dotted path, e.g. "submission.data.property.address" ('(root)' for '') */
  label: string
  block: BlockId
  /** Lowest blocksLevel among its non-info issues (or 2) */
  level: Level
  /** In document order */
  issues: Issue[]
}

const BLOCK_ORDER = new Map(BLOCKS.map((b, i) => [b.id, i]))

export const taskLabel = (pointer: string) => pointerSegments(pointer).join('.') || '(root)'

/**
 * Group issues into tasks; order: lowest level first, then block order (BLOCKS),
 * then pointer. Info-only tasks last.
 */
export const groupTasks = (issues: Issue[]): Task[] => {
  const byPointer = new Map<string, Issue[]>()
  for (const i of issues) {
    const list = byPointer.get(i.task)
    if (list) list.push(i)
    else byPointer.set(i.task, [i])
  }
  const tasks = [...byPointer.entries()].map(([pointer, list]) => {
    const counting = list.filter((i) => i.severity !== 'info')
    const level = counting.reduce<Level>((m, i) => (i.blocksLevel < m ? i.blocksLevel : m), 2)
    const block = (counting[0] ?? list[0])?.block ?? 'application'
    return { task: { pointer, label: taskLabel(pointer), block, level, issues: list }, infoOnly: counting.length === 0 }
  })
  tasks.sort(
    (a, b) =>
      Number(a.infoOnly) - Number(b.infoOnly) ||
      a.task.level - b.task.level ||
      (BLOCK_ORDER.get(a.task.block) ?? 0) - (BLOCK_ORDER.get(b.task.block) ?? 0) ||
      (a.task.pointer < b.task.pointer ? -1 : a.task.pointer > b.task.pointer ? 1 : 0)
  )
  return tasks.map((t) => t.task)
}
