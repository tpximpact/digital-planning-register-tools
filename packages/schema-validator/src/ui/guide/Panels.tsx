import { useState, type ReactNode } from 'react'
import type { Check, EndpointReport, RequestRecord } from '../../core/endpoints/check'
import { ENDPOINT, type EndpointId } from '../../core/endpoints/manifest'
import { FixCards } from '../components/FixCards'
import { copyText } from './copy'
import { StepExample, type ExampleContext } from './StepExamples'
import {
  FEATURE_ICON,
  FEATURE_TEXT,
  STATUS_ICON,
  STATUS_TEXT,
  summaryMarkdown,
  type FeatureId,
  type FeatureResult,
  type GuideResult,
  type Part,
  type Status
} from './model'

/** What a step or part can do with a response */
export interface ResponseActions {
  /** Show the response read-only, with its problems marked */
  onView: (requestId: string) => void
  /** Send the response to the Validate JSON tab */
  onOpenJson: (requestId: string) => void
}

const CHECK_ICON = { pass: '✓', warn: '◐', fail: '✕', skip: '○' }
const CHECK_TEXT = { pass: 'Passed', warn: 'Warning', fail: 'Failed', skip: 'Not tested' }

const domId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-')

export const StatusTag = ({ status, waitingOn }: { status: Status; waitingOn?: number }) => (
  <span className={`gd-tag gd-${status}`}>
    <span aria-hidden="true">{STATUS_ICON[status]} </span>
    {status === 'waiting' && waitingOn ? `Waiting on step ${waitingOn}` : STATUS_TEXT[status]}
  </span>
)

const CheckList = ({ checks, actions }: { checks: Check[]; actions: ResponseActions }) => (
  <ul className="checks">
    {checks.map((c) => (
      <li key={c.id} className={c.state}>
        <span className="sev" aria-label={CHECK_TEXT[c.state]}>
          {CHECK_ICON[c.state]}
        </span>
        <span className="body">
          <span className="msg">
            {c.label} {c.proposed && <span className="tag">proposed rule</span>}
          </span>
          <span className="why">{ENDPOINT[c.endpoint as EndpointId]?.label ?? c.endpoint}</span>
          {c.detail && <span className="why pre">{c.detail}</span>}
        </span>
        {c.requestId && (
          <button type="button" className="link" onClick={() => actions.onView(c.requestId ?? '')}>
            View response
          </button>
        )}
      </li>
    ))}
  </ul>
)

const responseLabel = (rec: RequestRecord) => {
  const spec = ENDPOINT[rec.endpoint as EndpointId]
  return spec ? `${spec.kind === 'list' ? 'List' : 'Single'} · ${spec.label}` : rec.endpoint
}

/** Data: the problems in each response, as fix cards */
const DataResponses = ({ responses, actions }: { responses: RequestRecord[]; actions: ResponseActions }) => (
  <div className="gd-responses">
    {responses.map((rec) => (
      <div key={rec.id} className="gd-response">
        <div className="gd-response-head">
          <h4>{responseLabel(rec)}</h4>
          <code className="small">{rec.url}</code>
          <button type="button" className="link" onClick={() => actions.onView(rec.id)}>
            View response
          </button>
          {rec.document && (
            <button type="button" className="link" onClick={() => actions.onOpenJson(rec.id)}>
              Open in Validate JSON
            </button>
          )}
        </div>
        {rec.document && <FixCards result={rec.document} showInfo={false} onPick={() => actions.onView(rec.id)} />}
      </div>
    ))}
  </div>
)

const PartBody = ({ part, running, actions }: { part: Part; running: boolean; actions: ResponseActions }) => {
  const [peek, setPeek] = useState(false)
  if (part.note) return <p className="muted">{part.note}</p>
  if (part.status === 'waiting' && !peek) {
    return (
      <p className="gd-waiting">
        Waiting on step {part.waitingOn}. Fix that first: these results may change once it works.{' '}
        {part.checks.length > 0 && (
          <button type="button" className="link" onClick={() => setPeek(true)}>
            Show these results anyway
          </button>
        )}
      </p>
    )
  }
  if (part.checks.length === 0) return <p className="muted">{running ? 'Checking…' : 'Not checked yet.'}</p>
  const dataResponses = part.id === 'data' ? part.responses.filter((r) => r.document) : []
  return (
    <>
      <CheckList checks={part.checks} actions={actions} />
      {dataResponses.length > 0 && <DataResponses responses={dataResponses} actions={actions} />}
    </>
  )
}

interface StepRowProps {
  id: string
  label: string
  part: Part
  open: boolean
  onToggle: () => void
  children: ReactNode
}

/** One accordion row: a button with aria-expanded, and the body it controls */
export const StepRow = ({ id, label, part, open, onToggle, children }: StepRowProps) => {
  const bodyId = `gd-body-${domId(id)}`
  return (
    <li className={`gd-step gd-${part.status} gd-c-${part.id}${open ? ' open' : ''}`}>
      <h3>
        <button type="button" className="gd-step-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="gd-num" aria-hidden="true">
            {part.n}
          </span>
          <span className="gd-step-text">
            <span className="gd-step-title">{label}</span>
            <span className="gd-step-q">{part.question}</span>
          </span>
          <StatusTag status={part.status} waitingOn={part.waitingOn} />
          <span className="chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
      </h3>
      <div id={bodyId} className="gd-step-body" hidden={!open}>
        {children}
      </div>
    </li>
  )
}

const usePartToggles = (defaultOpen: (p: Part) => boolean) => {
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  return {
    isOpen: (p: Part) => toggled[p.id] ?? defaultOpen(p),
    toggle: (p: Part) => setToggled((t) => ({ ...t, [p.id]: !(t[p.id] ?? defaultOpen(p)) }))
  }
}

interface MinimumPanelProps {
  result: GuideResult
  report: EndpointReport | null
  running: boolean
  actions: ResponseActions
  /** Show "See an example" in each step */
  examples?: ExampleContext
}

/** The DPR minimum: 4 steps in order, progress, and what to do next */
export const MinimumPanel = ({ result, report, running, actions, examples }: MinimumPanelProps) => {
  const { minimum } = result
  // Open the step to work on: the first failing one, else the first that is not done
  const focus = minimum.steps.find((s) => s.status === 'fail') ?? minimum.steps.find((s) => s.status !== 'pass' && s.status !== 'waiting')
  const toggles = usePartToggles((p) => Boolean(report?.finishedAt) && p.id === focus?.id)
  const [copied, setCopied] = useState<string | null>(null)
  const [markdown, setMarkdown] = useState<string | null>(null)
  const finished = report?.finishedAt ? new Date(report.finishedAt) : null

  const copy = () => {
    if (!report) return
    const md = summaryMarkdown(report, result)
    void copyText(md).then((ok) => {
      setMarkdown(ok ? null : md)
      setCopied(ok ? 'Summary copied as Markdown.' : 'Copying is blocked here; select the text below and copy it.')
    })
  }

  return (
    <section className="gd-panel gd-minimum" aria-labelledby="gd-minimum-h">
      <div className="gd-panel-head">
        <h2 id="gd-minimum-h">{minimum.title}</h2>
        <span className="gd-progress-text">
          <strong>
            {minimum.passed} of {minimum.steps.length}
          </strong>{' '}
          steps
        </span>
        <progress className="gd-bar" max={minimum.steps.length} value={minimum.passed} aria-label={`${minimum.title}: ${minimum.passed} of ${minimum.steps.length} steps passed`} />
      </div>
      <p className="muted">
        {minimum.target === 'dpr'
          ? 'What the Digital Planning Register needs from your API.'
          : `What the ${minimum.title.toLowerCase()} asks of your ${minimum.target === 'full' ? 'internal' : 'public'} API.`}{' '}
        Work through the steps in order.
      </p>

      {minimum.compliant && finished && (
        <div className="gd-badge" role="status">
          <strong>{`${minimum.title} compliant ✓`}</strong>
          <span>
            {report?.baseUrl} · checked {finished.toLocaleString()}
          </span>
        </div>
      )}

      <p className={`gd-next${minimum.compliant ? ' done' : ''}`} role="status" aria-live="polite">
        {running && !report?.finishedAt ? 'Checking your API…' : minimum.next}
      </p>

      <ol className="gd-steps">
        {minimum.steps.map((s) => (
          <StepRow key={s.id} id={`min-${s.id}`} label={`Step ${s.n} · ${s.title}`} part={s} open={toggles.isOpen(s)} onToggle={() => toggles.toggle(s)}>
            <PartBody part={s} running={running} actions={actions} />
            {examples && <StepExample part={s.id} ctx={examples} />}
          </StepRow>
        ))}
      </ol>

      {report?.finishedAt && (
        <div className="gd-actions">
          <button type="button" onClick={copy}>
            Copy summary
          </button>
          <span role="status" className="muted small">
            {copied}
          </span>
        </div>
      )}
      {markdown !== null && <textarea className="cl-markdown" readOnly value={markdown} aria-label="Summary as Markdown" rows={10} />}
    </section>
  )
}

const FeatureParts = ({ feature, running, actions }: { feature: FeatureResult; running: boolean; actions: ResponseActions }) => {
  const focus = feature.parts.find((p) => !p.note && (p.status === 'fail' || p.status === 'partial'))
  const toggles = usePartToggles((p) => p.id === focus?.id)
  return (
    <ol className="gd-steps">
      {feature.parts.map((p) => (
        <StepRow key={p.id} id={`${feature.id}-${p.id}`} label={`${p.n} · ${p.title}`} part={p} open={toggles.isOpen(p)} onToggle={() => toggles.toggle(p)}>
          <PartBody part={p} running={running} actions={actions} />
        </StepRow>
      ))}
    </ol>
  )
}

interface FeaturesPanelProps {
  features: FeatureResult[]
  running: boolean
  /** Run the separate check of the other API: internal, or public when aiming for the internal standard (omit when there is no base URL yet) */
  onCheckInternal?: () => void
  internalRunning: boolean
  /** Response actions for a feature (the internal API has its own run) */
  actions: (feature: FeatureId) => ResponseActions
  /** Open this feature at first (tests) */
  initialOpen?: FeatureId | null
}

/** Optional features: a grid of cards; each opens into the same 4 parts as the minimum */
export const FeaturesPanel = ({ features, running, onCheckInternal, internalRunning, actions, initialOpen = null }: FeaturesPanelProps) => {
  const [openId, setOpenId] = useState<FeatureId | null>(initialOpen)
  const open = features.find((f) => f.id === openId)
  return (
    <section className="gd-panel gd-features" aria-labelledby="gd-features-h">
      <div className="gd-panel-head">
        <h2 id="gd-features-h">Features</h2>
      </div>
      <p className="muted">Optional. Offer them when you can; each has the same parts as the minimum: endpoints, filters, wrapper and data.</p>
      <ul className="gd-grid">
        {features.map((f) => (
          <li key={f.id} className={`gd-card gd-f-${f.status}${openId === f.id ? ' open' : ''}`}>
            <h3>
              <button
                type="button"
                className="gd-card-head"
                aria-expanded={openId === f.id}
                aria-controls="gd-feature-detail"
                onClick={() => setOpenId(openId === f.id ? null : f.id)}
              >
                <span className="gd-icon" aria-hidden="true">
                  {FEATURE_ICON[f.status]}
                </span>
                <span className="gd-card-title">{f.title}</span>
                <span className={`gd-tag gd-f-${f.status}`}>{FEATURE_TEXT[f.status]}</span>
              </button>
            </h3>
            <p className="small">{f.summary}</p>
            <p className="small gd-headline">{f.headline}</p>
            {(f.id === 'internal' || f.id === 'publicApi') && (
              <button type="button" onClick={onCheckInternal} disabled={!onCheckInternal || internalRunning}>
                {internalRunning ? `Checking ${f.id === 'internal' ? 'internal' : 'public'} API…` : `Check ${f.id === 'internal' ? 'internal' : 'public'} API`}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div id="gd-feature-detail" className="gd-feature-detail" hidden={!open}>
        {open && (
          <>
            <div className="gd-detail-head">
              <h3>{open.title}</h3>
              <span className={`gd-tag gd-f-${open.status}`}>{FEATURE_TEXT[open.status]}</span>
            </div>
            <p className="muted">{open.summary}</p>
            <FeatureParts key={open.id} feature={open} running={open.id === 'internal' || open.id === 'publicApi' ? internalRunning : running} actions={actions(open.id)} />
          </>
        )}
      </div>
    </section>
  )
}
