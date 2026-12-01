import { useMemo, useState } from 'react'
import type { PathOptions } from '../../core/endpoints/manifest'
import { endpointUrl } from '../../core/endpoints/paths'
import type { Target } from '../../core/types'
import { EXAMPLES_ON_GITHUB, exampleApplication, listEnvelope, singleEnvelope } from '../upstream-examples'
import { copyText } from './copy'
import { targetChoice, type PartId } from './model'

/** What the examples need to know about the LPA's choices */
export interface ExampleContext {
  target: Target
  baseUrl: string
  paths?: PathOptions
  /** Send an example to the Validate JSON tab */
  onOpenInJson?: (text: string, target: Target) => void
}

const EXAMPLE_BASE = 'https://planning.example.gov.uk'

const referenceOf = (app: Record<string, unknown>) => {
  const data = app.data as { application?: { reference?: unknown } } | undefined
  return typeof data?.application?.reference === 'string' ? data.application.reference : 'ABC-123-XYZ'
}

/** Example query strings for simple search, each with what it asks for */
export const exampleQueries = (reference: string): { query: string; why: string }[] => [
  { query: '?page=2&resultsPerPage=10', why: 'The second page, with 10 applications per page.' },
  { query: '?sortBy=receivedAt&orderBy=desc', why: 'Newest received first. sortBy can also be publishedAt; orderBy is asc or desc.' },
  { query: `?query=${encodeURIComponent(reference)}`, why: 'Free-text search: searching for a reference must find that application.' },
  { query: '?page=2&resultsPerPage=10&sortBy=receivedAt&orderBy=desc&query=extension', why: 'All together: they can be combined.' }
]

const pretty = (v: unknown) => JSON.stringify(v, null, 2)

const Code = ({ children, tall = false, label }: { children: string; tall?: boolean; label: string }) => (
  // A scrollable region: focusable so keyboard users can scroll it
  <pre className={`gd-code${tall ? ' tall' : ''}`} tabIndex={0} aria-label={label}>
    {children}
  </pre>
)

const DataExample = ({ ctx }: { ctx: ExampleContext }) => {
  const text = useMemo(() => pretty(exampleApplication(ctx.target)), [ctx.target])
  const [status, setStatus] = useState<string | null>(null)
  const choice = targetChoice(ctx.target)
  return (
    <>
      <p>
        {ctx.target === 'dpr'
          ? 'A real upstream example (PostSubmissionPublished), with the submission reduced to what the DPR minimum needs: the applicant, the property (address and boundary) and the proposal.'
          : ctx.target === 'published'
            ? 'A real upstream example of one application in the full public standard (PostSubmissionPublished).'
            : 'A real upstream example of one application in the full internal standard (PostSubmission).'}{' '}
        It meets the {choice.title}.
      </p>
      <Code tall label={`Example application for the ${choice.title}`}>
        {text}
      </Code>
      <div className="gd-actions">
        <button type="button" onClick={() => void copyText(text).then((ok) => setStatus(ok ? 'Copied.' : 'Copying is blocked here: select the text above and copy it.'))}>
          Copy
        </button>
        {ctx.onOpenInJson && (
          <button type="button" onClick={() => ctx.onOpenInJson?.(text, ctx.target)}>
            Open in Validate JSON
          </button>
        )}
        <a href={EXAMPLES_ON_GITHUB} target="_blank" rel="noreferrer">
          More examples on GitHub
        </a>
        <span role="status" className="muted small">
          {status}
        </span>
      </div>
    </>
  )
}

/** "See an example": what the step asks for, with real data from the upstream examples */
export const StepExample = ({ part, ctx }: { part: PartId; ctx: ExampleContext }) => {
  const audience = targetChoice(ctx.target).audience
  const base = ctx.baseUrl.trim() || EXAMPLE_BASE
  const app = useMemo(() => exampleApplication(ctx.target), [ctx.target])
  const reference = referenceOf(app)
  const list = endpointUrl(base, 'applications', audience, ctx.paths)
  return (
    <details className="gd-example">
      <summary>See an example</summary>
      <div className="gd-example-body">
        {part === 'endpoints' && (
          <>
            <p>Your API should answer these two GET requests:</p>
            <Code label="Example request URLs">{`${list}\n${endpointUrl(base, 'application', audience, ctx.paths)}`}</Code>
            <p className="small muted">
              <code>{'{applicationId}'}</code> is the application’s reference, for example <code>{endpointUrl(base, 'application', audience, ctx.paths, { applicationId: reference })}</code>
            </p>
          </>
        )}
        {part === 'filters' && (
          <>
            <p>The list should accept these query strings:</p>
            <dl className="gd-queries">
              {exampleQueries(reference).map((q) => (
                <div key={q.query}>
                  <dt>
                    <code>
                      {list}
                      {q.query}
                    </code>
                  </dt>
                  <dd>{q.why}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {part === 'wrapper' && (
          <>
            <h4>The list: an ApiResponse with pagination</h4>
            <Code label="Example list response">{pretty(listEnvelope(app))}</Code>
            <h4>A single application: an ApiResponseNoPagination</h4>
            <Code label="Example single response">{pretty(singleEnvelope(app))}</Code>
            <p className="small muted">The applications are shortened with “…”: step 4 shows a whole one.</p>
          </>
        )}
        {part === 'data' && <DataExample ctx={ctx} />}
      </div>
    </details>
  )
}
