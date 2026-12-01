import { useEffect, useMemo, useRef, useState } from 'react'
import slimDoc from '../../../vendor/openapi.slim.json'
import vendored from '../../../vendor/openapi.source.json'
import parts from '../../generated/checklist-parts.json'
import wrappers from '../../generated/wrappers.json'
import { progress, tickState, type Checked, type ChecklistItem, type ChecklistParts, type KeyValueStorage } from '../checklist/model'
import { EndpointDetails } from '../endpoints/EndpointDetails'
import { docInfo, listEndpoints, type Json } from '../endpoints/openapi'
import { copyText } from '../guide/copy'
import type { GuideSnapshot } from '../guide/model'
import {
  autoTicks,
  buildReference,
  effective,
  itemsOf,
  loadOverrides,
  referenceMarkdown,
  saveOverrides,
  sectionsOf,
  storageKey,
  toggleOverride,
  type Overrides,
  type RefGroup,
  type RefSection
} from './model'

export interface Source {
  repo: string
  file: string
  sha: string
  date: string
}

export interface ReferenceProps {
  /** The OpenAPI document (defaults to the vendored slim copy) */
  doc?: Json
  source?: Source
  checklistParts?: ChecklistParts
  /** The last Guide run: ticks what it showed works */
  snapshot?: GuideSnapshot | null
  /** Where manual ticks are kept (defaults to localStorage; null to keep nothing) */
  storage?: KeyValueStorage | null
}

const defaultStorage = (): KeyValueStorage | null => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

/** Open every <details> on the page (for printing) */
const openAll = () => {
  for (const d of document.querySelectorAll<HTMLDetailsElement>('.reference details')) d.open = true
}

const domId = (id: string) => `rf-${id.replace(/[^A-Za-z0-9_-]+/g, '-')}`

interface TickProps {
  item: ChecklistItem
  checked: Checked
  auto: Checked
  onToggle: (item: ChecklistItem) => void
}

const Tick = ({ item, checked, auto, onToggle }: TickProps) => {
  const state = tickState(item, checked)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'mixed'
  }, [state])
  const id = domId(item.id)
  const fromGuide = item.children.length === 0 && auto.has(item.id) && checked.has(item.id)
  return (
    <div className={`cl-row cl-${state}`}>
      <input ref={ref} id={id} type="checkbox" checked={state === 'checked'} onChange={() => onToggle(item)} />
      <label htmlFor={id}>
        {item.code ? <code className="cl-label">{item.label}</code> : <strong className="cl-label">{item.label}</strong>}
        {item.title && <span className="cl-title"> {item.title}</span>}
        {item.required !== undefined && <span className={`cl-req ${item.required ? 'yes' : 'no'}`}>{item.required ? 'required' : 'optional'}</span>}
        {fromGuide && <span className="rf-auto">checked by the Guide</span>}
        {item.note && <span className="cl-note">{item.note}</span>}
      </label>
    </div>
  )
}

const Item = ({ item, ...rest }: TickProps & { open: boolean }) => {
  const p = progress(item.children, rest.checked)
  return (
    <li className="cl-item">
      <Tick item={item} {...rest} />
      {item.op && (
        <div className="rf-op">
          <EndpointDetails op={item.op} open={false} />
        </div>
      )}
      {item.children.length > 0 && (
        <details className="cl-children" open={rest.open}>
          <summary>
            {item.children.length} {item.children.length === 1 ? 'part' : 'parts'}{' '}
            <span className="muted">
              ({p.done} of {p.total} done)
            </span>
          </summary>
          <ul className="cl-list">
            {item.children.map((c) => (
              <Item key={c.id} item={c} {...rest} open={false} />
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

/** The colour a group is drawn in: the same concept colours as the Guide's parts */
const concept = (id: string) =>
  /wrapper/.test(id) ? 'wrapper' : /endpoints/.test(id) ? 'endpoints' : /filters|search/.test(id) ? 'filters' : /data/.test(id) ? 'data' : 'other'

const Group = ({ group, sub, ...rest }: Omit<TickProps, 'item'> & { group: RefGroup; sub: boolean }) => (
  <div className={`rf-group rf-c-${concept(group.id)}`}>
    {sub ? <h4>{group.title}</h4> : <h3>{group.title}</h3>}
    {group.intro && <p className="muted">{group.intro}</p>}
    {group.definition && (
      <details className="cl-definition">
        <summary>Definition</summary>
        <pre>
          <code>{group.definition}</code>
        </pre>
      </details>
    )}
    {group.items.length > 0 ? (
      <ul className="cl-list cl-top">
        {group.items.map((i) => (
          <Item key={i.id} item={i} {...rest} open={false} />
        ))}
      </ul>
    ) : (
      <p className="muted small">Nothing listed in openapi.json.</p>
    )}
  </div>
)

const Section = ({ section, level, ...rest }: Omit<TickProps, 'item'> & { section: RefSection; level: 2 | 3 }) => {
  const p = progress(itemsOf(section), rest.checked)
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <section className={`rf-section rf-level${level}`} aria-labelledby={`rf-h-${section.id}`}>
      <details open={section.id === 'minimum'}>
        <summary>
          <H id={`rf-h-${section.id}`}>{section.title}</H>{' '}
          <span className={`cl-progress ${p.done === p.total ? 'done' : ''}`}>
            {p.done} of {p.total}
          </span>
          <progress className="cl-bar" max={p.total} value={p.done} aria-label={`${section.title}: ${p.done} of ${p.total} done`} />
        </summary>
        <p className="muted">{section.intro}</p>
        {section.groups.map((g) => (
          <Group key={g.id} group={g} sub={level === 3} {...rest} />
        ))}
      </details>
    </section>
  )
}

/** The Reference tab: the standard laid out like the Guide, as a tick-list */
export const Reference = ({ doc = slimDoc, source = vendored, checklistParts = parts as ChecklistParts, snapshot = null, storage = defaultStorage() }: ReferenceProps) => {
  const version = checklistParts['x-upstream-version'] ?? 'unknown'
  const key = storageKey(version)
  const ref = useMemo(() => buildReference(listEndpoints(doc), checklistParts, wrappers), [doc, checklistParts])
  const auto = useMemo(() => autoTicks(ref, snapshot), [ref, snapshot])
  const [overrides, setOverrides] = useState<Overrides>(() => (storage ? loadOverrides(storage, key) : {}))
  const checked = useMemo(() => effective(ref, auto, overrides), [ref, auto, overrides])
  const [copied, setCopied] = useState<string | null>(null)
  const [markdown, setMarkdown] = useState<string | null>(null)
  const info = docInfo(doc)

  useEffect(() => {
    if (storage) saveOverrides(storage, key, overrides)
  }, [storage, key, overrides])
  useEffect(() => {
    window.addEventListener('beforeprint', openAll)
    return () => window.removeEventListener('beforeprint', openAll)
  }, [])

  const total = progress(sectionsOf(ref).flatMap(itemsOf), checked)
  const onToggle = (item: ChecklistItem) => setOverrides((o) => toggleOverride(item, checked, o))
  const rest = { checked, auto, onToggle }

  const copy = () => {
    const md = referenceMarkdown(ref, checked, { version, snap: snapshot })
    void copyText(md).then((ok) => {
      setMarkdown(ok ? null : md)
      setCopied(ok ? 'Copied as Markdown.' : 'Copying is blocked here; select the text below and copy it.')
    })
  }

  const reset = () => {
    if (window.confirm('Undo every tick you changed by hand? Ticks from the last Guide run stay.')) {
      setOverrides({})
      setCopied(null)
      setMarkdown(null)
    }
  }

  return (
    <div className="reference">
      <div className="cl-head">
        <div className="cl-intro">
          <p>
            Everything in the standard, in the same order as the Guide: the <strong>DPR minimum</strong> first, then the optional <strong>features</strong>. From{' '}
            <a href={`https://github.com/${source.repo}/blob/${source.sha}/${source.file}`} target="_blank" rel="noreferrer">
              digital-planning-data-schemas openapi.json
            </a>{' '}
            (version <code>{info.version}</code>, commit <code>{source.sha.slice(0, 7)}</code>) and schemas <code>{version}</code>.
          </p>
          <p className="cl-total">
            <strong>
              {total.done} of {total.total}
            </strong>{' '}
            ticked
          </p>
        </div>
        <p className="muted small">
          {snapshot
            ? `Ticks come from your last check in the Guide (${snapshot.baseUrl}, ${new Date(snapshot.at).toLocaleString()}). You can change any tick by hand; your changes are saved in this browser.`
            : 'Run a check in the Guide to tick what already works. You can also tick items by hand; they are saved in this browser.'}
        </p>
        <div className="cl-buttons">
          <button type="button" onClick={copy}>
            Copy as Markdown
          </button>
          <button
            type="button"
            onClick={() => {
              openAll()
              window.print()
            }}
          >
            Print
          </button>
          <button type="button" className="warning" onClick={reset}>
            Undo my changes
          </button>
          <span role="status" className="muted small">
            {copied}
          </span>
        </div>
        {markdown !== null && <textarea className="cl-markdown" readOnly value={markdown} aria-label="Checklist as Markdown" rows={10} />}
      </div>

      <Section section={ref.minimum} level={2} {...rest} />

      <section className="rf-features" aria-labelledby="rf-h-features">
        <h2 id="rf-h-features">Features</h2>
        <p className="muted">Optional. Each one has the same parts: endpoints, filters, wrapper and data.</p>
        {ref.features.map((s) => (
          <Section key={s.id} section={s} level={3} {...rest} />
        ))}
      </section>

      {ref.other.length > 0 && (
        <section className="rf-section" aria-labelledby="rf-h-other">
          <details>
            <summary>
              <h2 id="rf-h-other">Other routes in the file</h2> <span className="muted small">({ref.other.length} endpoints)</span>
            </summary>
            <p className="muted">These are implementation-specific (for example a back-office handler), not part of the ODP API contract. Nothing to tick.</p>
            {ref.other.map((op) => (
              <EndpointDetails key={`${op.method} ${op.path}`} op={op} open={false} />
            ))}
          </details>
        </section>
      )}
    </div>
  )
}
