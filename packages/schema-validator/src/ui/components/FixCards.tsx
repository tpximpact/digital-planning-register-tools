import { useState } from 'react'
import { TARGET_LABEL, type DocumentResult, type Fix, type Issue } from '../../core/types'
import { fixLabel } from '../apply-fix'
import { applicationIndex, buildFixCards, cardHeading, rowLabel, type FixCard, type ProblemRow } from '../fix-cards'

interface Props {
  result: DocumentResult
  showInfo: boolean
  onPick?: (issue: Issue) => void
  /** Apply one option of a fix to the document (omit for read-only views) */
  onApply?: (fix: Fix, optionIndex: number) => void
}

const ICON = { error: '✕', warning: '!', info: 'i' }

/** Most other occurrences listed under a collapsed row */
const MAX_JUMPS = 12

const FixButtons = ({ fix, onApply }: { fix: Fix; onApply: (fix: Fix, optionIndex: number) => void }) => (
  <span className="fix-buttons">
    {fix.options.map((o, n) => (
      <button key={o.label} type="button" className="fix" onClick={() => onApply(fix, n)}>
        {fixLabel(fix, o.label)}
      </button>
    ))}
  </span>
)

const Row = ({ row, appCount, onPick, onApply }: { row: ProblemRow; appCount: number; onPick?: Props['onPick']; onApply?: Props['onApply'] }) => {
  const [head, ...others] = row.issues
  return (
    <li>
      <button type="button" className={`issue ${row.severity}`} onClick={() => head && onPick?.(head)}>
        <span className="sev" aria-label={row.severity}>
          {ICON[row.severity]}
        </span>
        <span className="body">
          <span className="msg">{rowLabel(row, appCount)}</span>
          <span className="why">{row.why}</span>
          <code className="path">{head?.pointer || '/'}</code>
        </span>
      </button>
      {row.fix && onApply && <FixButtons fix={row.fix} onApply={onApply} />}
      {others.length > 0 && (
        <details className="jumps">
          <summary>{`${others.length} more ${others.length === 1 ? 'place' : 'places'}`}</summary>
          <ul>
            {others.slice(0, MAX_JUMPS).map((i) => (
              <li key={i.pointer}>
                <button type="button" className="link" onClick={() => onPick?.(i)}>
                  {applicationIndex(i.pointer) !== undefined ? `Application ${(applicationIndex(i.pointer) ?? 0) + 1}` : i.pointer}
                </button>
              </li>
            ))}
            {others.length > MAX_JUMPS && <li className="muted">… and {others.length - MAX_JUMPS} more</li>}
          </ul>
        </details>
      )}
    </li>
  )
}

const Card = ({ card, open, onToggle, appCount, onPick, onApply }: { card: FixCard; open: boolean; onToggle: () => void; appCount: number; onPick?: Props['onPick']; onApply?: Props['onApply'] }) => {
  const bodyId = `fixcard-${card.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
  return (
    <section className={`fix-card${card.infoOnly ? ' info-only' : ` l${card.level}`}`}>
      <h3>
        <button type="button" className="fix-card-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <span className="fix-card-title">{cardHeading(card)}</span>
          {card.infoOnly ? <span className="tag">Recommended</span> : <span className={`tag l${card.level}`}>Level {card.level}</span>}
        </button>
      </h3>
      <p className="impact">{card.impact}</p>
      <div id={bodyId} className="fix-card-body" hidden={!open}>
          <ul className="issues">
            {card.rows.map((r) => (
              <Row key={r.id} row={r} appCount={appCount} onPick={onPick} onApply={onApply} />
            ))}
          </ul>
          {card.example && (
            <div className="good">
              <h4>
                What good looks like <span className="muted small">· {card.example.caption}</span>
              </h4>
              <pre>{JSON.stringify(card.example.value, null, 2)}</pre>
            </div>
          )}
      </div>
    </section>
  )
}

/** Problems grouped by the object to fix, most important first */
export const FixCards = ({ result, showInfo, onPick, onApply }: Props) => {
  const { cards, blocking } = buildFixCards(result, { showInfo })
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  if (cards.length === 0) return <p className="empty">No problems found.</p>
  const appCount = result.applications.length
  return (
    <div className="fix-cards">
      {blocking > 0 && (
        <p className="fix-summary">
          <strong>
            {`Fix ${blocking === 1 ? 'this' : `these ${blocking}`} first to reach “${TARGET_LABEL[result.target]}”`}
          </strong>
          <span className="muted small"> · most important first. Click a problem to jump to it.</span>
        </p>
      )}
      {cards.map((c, n) => {
        const open = toggled[c.id] ?? n === 0
        return (
          <Card
            key={c.id}
            card={c}
            open={open}
            onToggle={() => setToggled((t) => ({ ...t, [c.id]: !open }))}
            appCount={appCount}
            onPick={onPick}
            onApply={onApply}
          />
        )
      })}
    </div>
  )
}
