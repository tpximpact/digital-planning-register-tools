import { useEffect, useMemo, useRef, useState } from 'react'
import { checkEndpoints, type EndpointReport } from '../../core/endpoints/check'
import { DEFAULT_PATHS, isStandardPaths, type PathOptions } from '../../core/endpoints/manifest'
import { pathsFromListPath, splitApiUrl } from '../../core/endpoints/paths'
import type { DocumentResult, Target } from '../../core/types'
import { makeFetch, type FetchMode } from '../fetch'
import { browserValidators } from '../validator-client'
import { guide, publishedInputs, runOptions, secondaryAudience, snapshot, targetChoice, type GuideInputs, type GuideSnapshot } from './model'
import { FeaturesPanel, MinimumPanel, type ResponseActions } from './Panels'
import { ResponseViewer } from './ResponseViewer'
import { detectedText, PathsField, TargetRadios } from './Setup'

/** The main run (what the LPA is aiming for), or the other API checked as a feature */
type Run = 'main' | 'other'

interface Props {
  proxyAvailable: boolean
  /** What the LPA is aiming for (kept by the App, so Validate JSON follows it) */
  target: Target
  onTarget: (target: Target) => void
  /** Send JSON to the Validate JSON tab */
  onOpenInJson: (text: string, target: Target) => void
  /** "I only have JSON": go to the Validate JSON tab */
  onJsonOnly: () => void
  /** The last run, for the Reference tab */
  onSnapshot: (snap: GuideSnapshot | null) => void
}

const parseHeaders = (text: string) =>
  Object.fromEntries(
    text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes(':'))
      .map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()])
  )

/** The headers the DPR API (and APIs built like it) expect; empty ones are not sent */
const KNOWN_HEADERS = [
  ['x-api-key', 'API key, if the API needs one'],
  ['x-client', 'e.g. test-client'],
  ['x-service', 'e.g. test-service'],
  ['x-handler', 'e.g. test-handler']
] as const

/** The Guide: check an API against the DPR minimum (4 steps), then the optional features */
export const Guide = ({ proxyAvailable, target, onTarget, onOpenInJson, onJsonOnly, onSnapshot }: Props) => {
  const [baseUrl, setBaseUrl] = useState('')
  const [standard, setStandard] = useState(true)
  const [listPath, setListPath] = useState('')
  const [detected, setDetected] = useState<string | null>(null)
  const [known, setKnown] = useState<Record<string, string>>({ 'x-api-key': '', 'x-client': '', 'x-service': '', 'x-handler': '' })
  const [headers, setHeaders] = useState('')
  const [applicationId, setApplicationId] = useState('')
  const [mode, setMode] = useState<FetchMode>(proxyAvailable ? 'proxy' : 'direct')
  const [gentle, setGentle] = useState(false)
  const [report, setReport] = useState<EndpointReport | null>(null)
  const [secondary, setSecondary] = useState<EndpointReport | null>(null)
  const [published, setPublished] = useState<Record<string, DocumentResult> | undefined>(undefined)
  const [running, setRunning] = useState<Run | null>(null)
  const [viewing, setViewing] = useState<{ id: string; run: Run } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const reportInput = useRef<HTMLInputElement>(null)
  const viewer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (proxyAvailable) setMode('proxy')
  }, [proxyAvailable])

  const paths = useMemo((): PathOptions | undefined => (standard ? undefined : pathsFromListPath(listPath)), [standard, listPath])
  const choice = targetChoice(target)

  const inputs = useMemo(
    (): GuideInputs => ({
      report,
      target,
      ...(paths ? { paths } : {}),
      published,
      internal: choice.audience === 'public' ? secondary : null,
      publicRun: choice.audience === 'private' ? secondary : null
    }),
    [report, target, paths, published, secondary, choice.audience]
  )
  const result = useMemo(() => guide(inputs), [inputs])

  useEffect(() => {
    if (report?.finishedAt) onSnapshot(snapshot(inputs, result))
  }, [inputs, result, report, onSnapshot])

  const run = async (which: Run, url = baseUrl, runPaths = paths, ownPaths = !standard) => {
    if (!url) return
    // Own paths chosen but not valid yet: the form says why
    if (ownPaths && !runPaths) return
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setRunning(which)
    setViewing(null)
    const set = which === 'main' ? setReport : setSecondary
    if (which === 'main') {
      setPublished(undefined)
      setSecondary(null)
    }
    // The main run follows the target; the other API is checked against its usual standard
    const opts = which === 'main' ? runOptions(target) : { audience: secondaryAudience(target), publicTarget: 'dpr' as const }
    try {
      const r = await checkEndpoints({
        baseUrl: url,
        ...opts,
        ...(runPaths ? { paths: runPaths } : {}),
        applicationId: applicationId || undefined,
        headers: {
          ...Object.fromEntries(Object.entries(known).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()])),
          ...parseHeaders(headers)
        },
        validators: browserValidators,
        fetch: makeFetch(mode),
        delayMs: gentle ? 1000 : 0,
        signal: ctrl.signal,
        onUpdate: set
      })
      set(r)
      if (which === 'main' && target === 'dpr') {
        // The same list and single responses against the full public schema: no second network run
        const out: Record<string, DocumentResult> = {}
        for (const i of publishedInputs(r)) out[i.requestId] = await browserValidators.document(i.value, 'published', i.wrapper)
        if (!ctrl.signal.aborted) setPublished(out)
      }
    } catch (e) {
      if (!ctrl.signal.aborted) alert(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(null)
    }
  }

  const tryDemo = (flavour: 'good' | 'broken') => {
    const url = `${location.origin}/__demo/${flavour}`
    setBaseUrl(url)
    // The demo APIs use the standard paths
    setStandard(true)
    setDetected(null)
    void run('main', url, undefined, false)
  }

  /** Earlier results were for another target: start again */
  const clearResults = () => {
    abort.current?.abort()
    setReport(null)
    setSecondary(null)
    setPublished(undefined)
    setViewing(null)
  }

  const pickTarget = (t: Target) => {
    if (t === target) return
    clearResults()
    onTarget(t)
  }

  /** A pasted list URL (…/applications) is split into the base URL and the paths */
  const changeBaseUrl = (value: string) => {
    const split = splitApiUrl(value)
    if (!split) {
      setBaseUrl(value)
      return
    }
    setBaseUrl(split.baseUrl)
    setStandard(split.standard)
    if (!split.standard) setListPath(split.listPath)
    setDetected(detectedText(split))
  }

  const download = () => {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `conformance-${new URL(report.baseUrl).hostname}-${report.audience}-${report.target}.json`
    a.click()
  }

  const openReport = async (file?: File) => {
    if (!file) return
    const r = JSON.parse(await file.text()) as EndpointReport
    if (r.kind !== 'dpr-conformance-report') return alert('That file is not a conformance report')
    setViewing(null)
    setBaseUrl(r.baseUrl)
    setStandard(!r.paths || isStandardPaths(r.paths))
    if (r.paths && !isStandardPaths(r.paths)) setListPath(`${r.paths.prefix ?? DEFAULT_PATHS.prefix}/applications`)
    // A private report with the public target chosen: show it as the Internal API feature
    if (r.audience === 'private' && choice.audience === 'public') return setSecondary(r)
    if (r.audience === 'public' && choice.audience === 'private') return setSecondary(r)
    if (r.target !== target) onTarget(r.target)
    setReport(r)
    setSecondary(null)
    setPublished(undefined)
    if (r.target !== 'dpr') return
    const out: Record<string, DocumentResult> = {}
    for (const i of publishedInputs(r)) out[i.requestId] = await browserValidators.document(i.value, 'published', i.wrapper)
    setPublished(out)
  }

  const reportOf = (which: Run) => (which === 'main' ? report : secondary)
  const find = (id: string, which: Run) => reportOf(which)?.requests.find((r) => r.id === id)

  const actionsFor = (which: Run): ResponseActions => ({
    onView: (id) => {
      setViewing({ id, run: which })
      requestAnimationFrame(() => viewer.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    },
    onOpenJson: (id) => {
      const rec = find(id, which)
      if (rec) onOpenInJson(JSON.stringify(rec.body, null, 2) ?? '', reportOf(which)?.target ?? 'dpr')
    }
  })
  const viewed = viewing ? find(viewing.id, viewing.run) : undefined
  const pathsMissing = !standard && !paths

  return (
    <div className="guide">
      <form
        className="gd-api"
        onSubmit={(e) => {
          e.preventDefault()
          void run('main')
        }}
      >
        <TargetRadios value={target} onChange={pickTarget} />
        <h2 className="gd-api-title">Your API</h2>
        <div className="row">
          <label className="grow">
            Base URL <span className="muted">(the part before {standard ? '/api/@next/…' : 'your paths'}; or paste your applications list URL)</span>
            <input
              type="url"
              required
              placeholder="https://planning.example.gov.uk"
              value={baseUrl}
              onChange={(e) => {
                setDetected(null)
                changeBaseUrl(e.target.value)
              }}
            />
          </label>
          {KNOWN_HEADERS.map(([name, placeholder]) => (
            <label key={name}>
              <code>{name}</code>
              <input
                type={name === 'x-api-key' ? 'password' : 'text'}
                autoComplete="off"
                placeholder={placeholder}
                value={known[name] ?? ''}
                onChange={(e) => setKnown((h) => ({ ...h, [name]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        <PathsField
          baseUrl={baseUrl}
          audience={choice.audience}
          standard={standard}
          onStandard={(v) => {
            setStandard(v)
            setDetected(null)
          }}
          listPath={listPath}
          onListPath={setListPath}
          paths={paths}
          detected={detected}
        />
        <div className="row buttons">
          <button type="submit" className="primary" disabled={running !== null || pathsMissing}>
            {running === 'main' ? 'Checking…' : 'Check'}
          </button>
          {running && (
            <button type="button" onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          )}
          {proxyAvailable && (
            <>
              <span className="muted">or try</span>
              <button type="button" onClick={() => tryDemo('good')} disabled={running !== null}>
                Demo API (good)
              </button>
              <button type="button" onClick={() => tryDemo('broken')} disabled={running !== null}>
                Demo API (broken)
              </button>
            </>
          )}
          <span className="spacer" />
          <button type="button" className="link" onClick={onJsonOnly}>
            I only have JSON →
          </button>
        </div>
        <details className="gd-options">
          <summary>Options</summary>
          <div className="row">
            <label>
              Application ID <span className="muted">(optional: otherwise the first one listed)</span>
              <input value={applicationId} onChange={(e) => setApplicationId(e.target.value)} />
            </label>
            <label className="grow">
              Other request headers <span className="muted">(one per line, name: value)</span>
              <textarea rows={2} value={headers} onChange={(e) => setHeaders(e.target.value)} />
            </label>
          </div>
          <div className="row">
            <label>
              <input type="checkbox" checked={mode === 'proxy'} disabled={!proxyAvailable} onChange={(e) => setMode(e.target.checked ? 'proxy' : 'direct')} /> Send requests
              through the local proxy <span className="muted">{proxyAvailable ? '(avoids CORS blocks)' : '(only when running locally: bun run dev)'}</span>
            </label>
            <label>
              <input type="checkbox" checked={gentle} onChange={(e) => setGentle(e.target.checked)} /> One request per second{' '}
              <span className="muted">(for rate-limited APIs)</span>
            </label>
          </div>
          <div className="row buttons">
            <button type="button" onClick={() => reportInput.current?.click()}>
              Open a saved report…
            </button>
            <input ref={reportInput} type="file" accept=".json" hidden onChange={(e) => void openReport(e.target.files?.[0])} />
            <button type="button" onClick={download} disabled={!report}>
              Download report
            </button>
            {!proxyAvailable && (
              <span className="muted small">
                This page can only check APIs that allow cross-origin requests (CORS). For any other API, run <code>bun run check-endpoint &lt;url&gt;</code> and open its
                report here.
              </span>
            )}
          </div>
        </details>
      </form>

      <MinimumPanel
        result={result}
        report={report}
        running={running === 'main'}
        actions={actionsFor('main')}
        examples={{ target, baseUrl, ...(paths ? { paths } : {}), onOpenInJson }}
      />

      {viewed && viewing && (
        <div ref={viewer}>
          <ResponseViewer
            request={viewed}
            onOpenJson={() => actionsFor(viewing.run).onOpenJson(viewing.id)}
            onClose={() => setViewing(null)}
          />
        </div>
      )}

      <FeaturesPanel
        features={result.features}
        running={running === 'main'}
        internalRunning={running === 'other'}
        onCheckInternal={baseUrl && running === null && !pathsMissing ? () => void run('other') : undefined}
        actions={(f) => actionsFor(f === 'internal' || f === 'publicApi' ? 'other' : 'main')}
      />
    </div>
  )
}
