import { useCallback, useEffect, useState } from 'react'
import type { Target } from './core/types'
import wrappers from './generated/wrappers.json'
import { hasLocalProxy } from './ui/fetch'
import { PageHeader } from './ui/components/PageHeader'
import { Guide } from './ui/guide/Guide'
import type { GuideSnapshot } from './ui/guide/model'
import { JsonChecker } from './ui/JsonChecker'
import { Reference } from './ui/reference/Reference'
import { whenReady } from './ui/validator-client'

type Tab = 'guide' | 'json' | 'reference'

const TABS: [Tab, string][] = [
  ['guide', 'Guide'],
  ['json', 'Validate JSON'],
  ['reference', 'Reference']
]

const upstreamVersion = (wrappers as { 'x-upstream-version'?: string })['x-upstream-version'] ?? 'unknown'

/** The last Guide run, kept so the Reference tab can tick what works (also after a reload) */
const SNAPSHOT_KEY = 'odp-guide:last-run'

/** What the LPA is aiming for: drives the Guide's run and the Validate JSON default */
const TARGET_KEY = 'odp-guide:target'

const loadTarget = (): Target => {
  try {
    const t = window.localStorage.getItem(TARGET_KEY)
    return t === 'published' || t === 'full' ? t : 'dpr'
  } catch {
    return 'dpr'
  }
}

const loadSnapshot = (): GuideSnapshot | null => {
  try {
    const text = window.localStorage.getItem(SNAPSHOT_KEY)
    return text ? (JSON.parse(text) as GuideSnapshot) : null
  } catch {
    return null
  }
}

export const App = () => {
  const [tab, setTab] = useState<Tab>('guide')
  const [ready, setReady] = useState(false)
  const [proxyAvailable, setProxyAvailable] = useState(false)
  const [incoming, setIncoming] = useState<{ text: string; target: Target; nonce: number } | null>(null)
  const [lastRun, setLastRun] = useState<GuideSnapshot | null>(loadSnapshot)
  const [target, setTarget] = useState<Target>(loadTarget)

  const onTarget = useCallback((t: Target) => {
    setTarget(t)
    try {
      window.localStorage.setItem(TARGET_KEY, t)
    } catch {
      // Blocked storage: the choice lasts for this visit
    }
  }, [])

  useEffect(() => {
    void whenReady().then(() => setReady(true))
    void hasLocalProxy().then(setProxyAvailable)
  }, [])

  const onSnapshot = useCallback((snap: GuideSnapshot | null) => {
    setLastRun(snap)
    try {
      if (snap) window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap))
    } catch {
      // Storage full or blocked: the Reference tab still gets it this session
    }
  }, [])

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="title">
            <span className="service-name">ODP schema validator</span>
            <span className="service-sub">Planning application data and APIs against digital-planning-data-schemas {upstreamVersion}</span>
          </div>
          <span className={`ready ${ready ? 'yes' : ''}`}>{ready ? 'Schemas loaded' : 'Loading schemas…'}</span>
        </div>
      </header>
      <nav className="service-nav" aria-label="Sections">
        <ul>
          {TABS.map(([id, label]) => (
            <li key={id}>
              <button type="button" className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="phase-banner">
        <strong className="tag phase-tag">Beta</strong>
        <span>This is a new service – your feedback will help us improve it.</span>
      </div>
      <main>
        <div hidden={tab !== 'guide'} className="tab scroll">
          <div className="page-width">
            <PageHeader caption="Step by step" title="Guide">
              Choose what you are aiming for, check your API in 4 steps, then look at the optional features.
            </PageHeader>
            <Guide
              proxyAvailable={proxyAvailable}
              target={target}
              onTarget={onTarget}
              onOpenInJson={(text, target) => {
                setIncoming({ text, target, nonce: Date.now() })
                setTab('json')
              }}
              onJsonOnly={() => setTab('json')}
              onSnapshot={onSnapshot}
            />
          </div>
        </div>
        <div hidden={tab !== 'json'} className="tab tab-json">
          <PageHeader caption="Check a file" title="Validate JSON" compact>
            Paste, load or upload JSON and see what to fix.
          </PageHeader>
          <JsonChecker incoming={incoming} proxyAvailable={proxyAvailable} defaultTarget={target} />
        </div>
        <div hidden={tab !== 'reference'} className="tab scroll">
          <div className="page-width">
            <PageHeader caption="The standard" title="Reference">
              Everything in the standard as a tick-list, in the same order as the Guide.
            </PageHeader>
            <Reference snapshot={lastRun} />
          </div>
        </div>
      </main>
    </div>
  )
}
