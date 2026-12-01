import { useEffect, useRef, useState } from 'react'
import { TARGET_SCHEMA, type DocumentResult, type Fix, type Issue, type Target, type Wrapper } from '../core/types'
import { applyFix, fixTarget } from './apply-fix'
import { FixCards } from './components/FixCards'
import { JsonEditor, type JsonEditorHandle } from './components/JsonEditor'
import { EXAMPLES } from './examples'
import { fetchVia } from './fetch'
import { exampleGroups, UPSTREAM_EXAMPLES } from './upstream-examples'
import { validateText } from './validator-client'

/** Lay out JSON with 2-space indents; leave it untouched if it doesn't parse (the markers explain why) */
export const pretty = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

const NO_ISSUES: Issue[] = []

const WRAPPER_LABEL: Record<Wrapper, string> = {
  auto: 'Detect automatically',
  none: 'None (one application)',
  apiResponse: 'ApiResponse',
  apiResponsePaginated: 'ApiResponse with pagination'
}

/** What the JSON can be checked against, in plain words */
export const CHECK_AGAINST: Record<Target, string> = {
  dpr: 'DPR minimum',
  published: 'Full public schema',
  full: 'Internal schema'
}

const TARGETS: Target[] = ['dpr', 'published', 'full']

export interface JsonCheckerProps {
  /** Text pushed in from elsewhere (e.g. "Open in Validate JSON" in the Guide) */
  incoming?: { text: string; target: Target; nonce: number } | null
  proxyAvailable: boolean
  /** What the Guide is aiming for: the default for "Checking against" */
  defaultTarget?: Target
}

/** The examples dropdown: our own (realistic LPA responses), then every upstream example */
export const ExampleSelect = ({ onLoad }: { onLoad: (text: string, target: Target) => void }) => {
  const [loading, setLoading] = useState(false)
  const pick = async (value: string) => {
    const own = EXAMPLES.find((x) => `own:${x.id}` === value)
    if (own) return onLoad(own.text(), own.target)
    const up = UPSTREAM_EXAMPLES.find((x) => `up:${x.file}` === value)
    if (!up) return
    setLoading(true)
    try {
      onLoad(await up.load(), up.schema)
    } finally {
      setLoading(false)
    }
  }
  return (
    <label>
      Example{' '}
      <select value="" aria-busy={loading} onChange={(e) => void pick(e.target.value)}>
        <option value="">{loading ? 'Loading…' : 'Load an example…'}</option>
        <optgroup label="LPA-style responses">
          {EXAMPLES.map((ex) => (
            <option key={ex.id} value={`own:${ex.id}`}>
              {ex.label}
            </option>
          ))}
        </optgroup>
        {exampleGroups().map((g) => (
          <optgroup key={g.label} label={`Upstream · ${g.label}`}>
            {g.examples.map((ex) => (
              <option key={ex.file} value={`up:${ex.file}`}>
                {ex.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  )
}

/** Paste, load or upload JSON and see a verdict plus the problems, grouped into fix cards */
export const JsonChecker = ({ incoming, proxyAvailable, defaultTarget = 'dpr' }: JsonCheckerProps) => {
  const [text, setText] = useState(() => EXAMPLES[0]?.text() ?? '')
  const [target, setTarget] = useState<Target>(defaultTarget)
  const [wrapper, setWrapper] = useState<Wrapper>('auto')
  const [result, setResult] = useState<DocumentResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showInfo, setShowInfo] = useState(false)
  const [url, setUrl] = useState('')
  const editor = useRef<JsonEditorHandle>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Follow the Guide's "What are you aiming for?"
  useEffect(() => setTarget(defaultTarget), [defaultTarget])

  useEffect(() => {
    if (!incoming) return
    setText(pretty(incoming.text))
    setTarget(incoming.target)
    setWrapper('auto')
  }, [incoming])

  // Validate as you type (debounced)
  useEffect(() => {
    let cancelled = false
    setBusy(true)
    const t = setTimeout(() => {
      validateText(text, { target, wrapper })
        .then((r) => {
          if (cancelled) return
          setResult(r)
          setError(null)
          setBusy(false)
        })
        .catch((e: unknown) => {
          if (cancelled) return
          setError(e instanceof Error ? e.message : String(e))
          setBusy(false)
        })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [text, target, wrapper])

  // Apply a suggested fix as one undoable edit, then select what was inserted
  const apply = (fix: Fix, optionIndex: number) => {
    const next = applyFix(text, fix, optionIndex)
    if (next === text) return
    editor.current?.applyText(next)
    editor.current?.revealPointer(fixTarget(fix))
  }

  const loadUrl = async () => {
    if (!url) return
    try {
      const res = await fetchVia(url, {}, proxyAvailable)
      setText(pretty(await res.text()))
    } catch (e) {
      setError(`Could not load ${url}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const loadFile = async (file: File | undefined) => {
    if (file) setText(pretty(await file.text()))
  }

  // Uses Monaco's formatter, so it works on invalid JSON too and can be undone
  const format = () => editor.current?.format()

  const errors = result?.issues.filter((i) => i.severity === 'error').length ?? 0
  const warnings = result?.issues.filter((i) => i.severity === 'warning').length ?? 0

  return (
    <div className="checker">
      <div className="toolbar">
        <ExampleSelect
          onLoad={(t, tgt) => {
            setText(t)
            setTarget(tgt)
            setWrapper('auto')
          }}
        />
        <form
          className="url"
          onSubmit={(e) => {
            e.preventDefault()
            void loadUrl()
          }}
        >
          <input type="url" placeholder="https://… a JSON file or API response" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="submit">Load URL</button>
        </form>
        <button type="button" onClick={() => fileInput.current?.click()}>
          Upload file
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => void loadFile(e.target.files?.[0])} />
        <button type="button" onClick={format} title="Format document (Shift+Alt+F). Pasted JSON is formatted automatically.">
          Format
        </button>
      </div>

      <div className="toolbar options">
        <label>
          Wrapper{' '}
          <select value={wrapper} onChange={(e) => setWrapper(e.target.value as Wrapper)}>
            {(Object.keys(WRAPPER_LABEL) as Wrapper[]).map((w) => (
              <option key={w} value={w}>
                {WRAPPER_LABEL[w]}
              </option>
            ))}
          </select>
        </label>
        {result && wrapper === 'auto' && <span className="muted">Detected: {WRAPPER_LABEL[result.wrapper]}</span>}
        <span className="status">
          {busy ? 'Checking…' : result?.parseError ? 'Not valid JSON' : `${errors} errors · ${warnings} warnings`}
        </span>
      </div>

      <div
        className="split"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void loadFile(e.dataTransfer.files[0])
        }}
      >
        <div className="pane editor-pane">
          <JsonEditor ref={editor} value={text} onChange={setText} issues={result?.issues ?? NO_ISSUES} parseError={result?.parseError} />
        </div>

        <div className="pane report-pane">
          <div className={`vj-head vj-${target}`}>
            <label>
              Checking against{' '}
              <select value={target} onChange={(e) => setTarget(e.target.value as Target)}>
                {TARGETS.map((t) => (
                  <option key={t} value={t}>
                    {CHECK_AGAINST[t]}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small">{TARGET_SCHEMA[target]}</span>
            <p className="muted small">
              {target === 'dpr'
                ? 'This is step 4 of the Guide (application data). Paste one application, or a whole API response: raw or wrapped.'
                : target === 'published'
                  ? 'The “Full public schema” feature: everything the public API can show.'
                  : 'The “Internal API” feature: the full data, including sensitive information.'}
            </p>
          </div>
          <SimpleReport
            result={result}
            onApply={apply}
            busy={busy}
            error={error}
            showInfo={showInfo}
            onShowInfo={setShowInfo}
            onPick={(i) => editor.current?.reveal(i)}
          />
        </div>
      </div>
    </div>
  )
}

interface SimpleReportProps {
  result: DocumentResult | null
  busy: boolean
  error: string | null
  showInfo: boolean
  onShowInfo: (v: boolean) => void
  onPick: (issue: Issue) => void
  onApply: (fix: Fix, optionIndex: number) => void
}

/** A verdict, then the problems grouped into fix cards (most important first) */
const SimpleReport = ({ result, busy, error, showInfo, onShowInfo, onPick, onApply }: SimpleReportProps) => {
  if (error) return <p className="banner fail">{error}</p>
  if (!result) return <p className="muted">{busy ? 'Checking…' : 'Paste or load some JSON to check it.'}</p>
  if (result.parseError) {
    return (
      <div className="verdict fail">
        <strong>Not valid JSON.</strong> {result.parseError.message}.
      </div>
    )
  }
  const problems = result.issues.filter((i) => i.severity !== 'info')
  const errors = problems.filter((i) => i.severity === 'error').length
  const warnings = problems.length - errors
  const valid = problems.length === 0 && result.applications.length > 0
  return (
    <>
      <div className={`verdict ${valid ? 'pass' : 'fail'}`}>
        {valid ? (
          <strong>Meets the {CHECK_AGAINST[result.target]} ✓</strong>
        ) : result.applications.length === 0 ? (
          <strong>No application found{result.wrapper !== 'none' ? ' ("data" is empty)' : ''}</strong>
        ) : (
          <strong>
            Not yet: {problems.length} problem{problems.length === 1 ? '' : 's'} to fix for the {CHECK_AGAINST[result.target]}
          </strong>
        )}
        <div className="muted small">
          {result.applications.length} application{result.applications.length === 1 ? '' : 's'} checked · {errors} errors · {warnings} warnings
        </div>
      </div>
      <div className="issues-head">
        <label className="muted">
          <input type="checkbox" checked={showInfo} onChange={(e) => onShowInfo(e.target.checked)} /> Show recommendations
        </label>
      </div>
      <FixCards result={result} showInfo={showInfo} onPick={onPick} onApply={onApply} />
    </>
  )
}
