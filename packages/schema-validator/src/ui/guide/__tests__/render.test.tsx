import { describe, expect, it } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { guide } from '../model'
import { FeaturesPanel, MinimumPanel, type ResponseActions } from '../Panels'
import { demoInputs } from './demo'

const actions: ResponseActions = { onView: () => undefined, onOpenJson: () => undefined }

describe('Guide panels', () => {
  it('before a check: 0 of 4 steps and what to do', () => {
    const html = renderToString(<MinimumPanel result={guide({ report: null })} report={null} running={false} actions={actions} />)
    for (const s of ['Step 1 · Endpoints', 'Step 2 · Simple search', 'Step 3 · Response wrapper', 'Step 4 · Application data']) expect(html).toContain(s)
    expect(html).toContain('0<!-- --> of <!-- -->4')
    expect(html).toContain('Enter your API')
    expect(html).not.toContain('Copy summary')
  })

  it('good demo: the compliant badge, ticks with text, accessible accordions', async () => {
    const inputs = await demoInputs('good')
    const html = renderToString(<MinimumPanel result={guide(inputs)} report={inputs.report} running={false} actions={actions} />)
    expect(html).toContain('DPR minimum compliant ✓')
    expect(html).toContain('4<!-- --> of <!-- -->4')
    expect(html).toContain('Copy summary')
    expect(html).toMatch(/<button[^>]*class="gd-step-head"[^>]*aria-expanded="false"[^>]*aria-controls="gd-body-min-endpoints"/)
    expect(html).toContain('id="gd-body-min-endpoints"')
    // Colour is never the only signal: every status has text
    expect((html.match(/>Passed</g) ?? []).length).toBeGreaterThanOrEqual(4)
  }, 120000)

  it('broken demo: opens step 2, later steps wait, no errors dumped for them', async () => {
    const inputs = await demoInputs('broken')
    const html = renderToString(<MinimumPanel result={guide(inputs)} report={inputs.report} running={false} actions={actions} />)
    expect(html).not.toContain('DPR minimum compliant')
    expect(html).toContain('Next: fix step 2')
    expect(html).toMatch(/aria-expanded="true" aria-controls="gd-body-min-filters"/)
    expect(html).toContain('resultsPerPage=1 returns at most 1 result')
    expect(html).toContain('Waiting on step <!-- -->2')
    expect(html).toContain('Show these results anyway')
    // Step 4's fix cards are not shown while it waits
    expect(html).not.toContain('fix-card')
  }, 120000)

  it('features: a grid of cards with status text; a card opens into 4 parts', async () => {
    const inputs = await demoInputs('broken')
    const r = guide(inputs)
    const html = renderToString(<FeaturesPanel features={r.features} running={false} internalRunning={false} onCheckInternal={() => undefined} actions={() => actions} initialOpen="documents" />)
    for (const s of ['Advanced search', 'Documents', 'Public comments', 'Specialist comments', 'Full public schema', 'Internal API', 'Check internal API', 'Not offered', 'Problems'])
      expect(html).toContain(s)
    expect(html).toMatch(/aria-expanded="true" aria-controls="gd-feature-detail"/)
    for (const s of ['1 · Endpoints', '2 · Filters', '3 · Response wrapper', '4 · Data']) expect(html).toContain(s)
  }, 120000)

  it('step 4 shows fix cards for the list and single responses', async () => {
    const inputs = await demoInputs('broken')
    const r = guide(inputs)
    // Pretend steps 1–3 passed, so step 4 is not waiting
    const steps = r.minimum.steps.map((s) => (s.id === 'data' ? { ...s, status: 'fail' as const, waitingOn: undefined } : { ...s, status: 'pass' as const }))
    const html = renderToString(<MinimumPanel result={{ ...r, minimum: { ...r.minimum, steps } }} report={inputs.report} running={false} actions={actions} />)
    expect(html).toContain('List · Applications')
    expect(html).toContain('Single · Application')
    expect(html).toContain('Open in Validate JSON')
    expect(html).toContain('fix-card')
    expect(html).toContain('Did you mean &quot;assessment&quot;?')
  }, 120000)
})
