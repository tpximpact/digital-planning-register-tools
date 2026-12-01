import { describe, expect, it } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { splitApiUrl } from '../../../core/endpoints/paths'
import { guide } from '../model'
import { FeaturesPanel, MinimumPanel, type ResponseActions } from '../Panels'
import { detectedText, PathsField, TargetRadios } from '../Setup'
import { StepExample } from '../StepExamples'

const actions: ResponseActions = { onView: () => undefined, onOpenJson: () => undefined }
const noop = () => undefined

describe('What are you aiming for?', () => {
  it('is a fieldset of real radios with labels and hints; the choice is checked', () => {
    const html = renderToString(<TargetRadios value="published" onChange={noop} />)
    expect(html).toContain('<fieldset')
    expect(html).toContain('What are you aiming for?</legend>')
    expect((html.match(/type="radio"/g) ?? []).length).toBe(3)
    for (const id of ['dpr', 'published', 'full']) expect(html).toContain(`for="gd-target-${id}"`)
    expect(html).toContain('DPR minimum — enough to appear on the Planning Register')
    expect(html).toContain('Full internal standard — PostSubmission')
    expect(html).toMatch(/id="gd-target-published"[^>]*checked=""/)
    expect(html).not.toMatch(/id="gd-target-dpr"[^>]*checked=""/)
    expect(html).toContain('aria-describedby="gd-target-full-hint"')
  })
})

describe('Paths', () => {
  it('standard (default): a checked box with the resolved example URL and the recommendation', () => {
    const html = renderToString(
      <PathsField baseUrl="" audience="public" standard onStandard={noop} listPath="" onListPath={noop} paths={undefined} />
    )
    expect(html).toMatch(/id="gd-standard"[^>]*checked=""/)
    expect(html).toContain('My API uses the standard ODP paths (recommended)')
    expect(html).toContain('…/api/@next/public/applications')
    expect(html).toContain('tools such as the Digital Planning Register expect')
    expect(html).not.toContain('gd-list-path')
  })

  it('own paths: the field and a live preview of the URLs', () => {
    const paths = { prefix: '/planning/api', publicSegment: '' }
    const html = renderToString(
      <PathsField baseUrl="https://x.gov.uk" audience="public" standard={false} onStandard={noop} listPath="/planning/api/applications" onListPath={noop} paths={paths} />
    )
    expect(html).toContain('Path to your applications list')
    expect(html).toContain('https://x.gov.uk/planning/api/applications</code>')
    expect(html).toContain('https://x.gov.uk/planning/api/applications/{applicationId}</code>')
    expect(html).toContain('https://x.gov.uk/planning/api/applications/{applicationId}/documents</code>')
  })

  it('own paths: an error when the path does not end with /applications', () => {
    const html = renderToString(
      <PathsField baseUrl="" audience="public" standard={false} onStandard={noop} listPath="/planning/api" onListPath={noop} paths={undefined} />
    )
    expect(html).toContain('The path must end with /applications')
    expect(html).toContain('aria-invalid="true"')
  })

  it('says what a pasted URL was split into', () => {
    const split = splitApiUrl('https://x.gov.uk/planning/api/applications')
    const html = renderToString(
      <PathsField baseUrl="https://x.gov.uk" audience="public" standard={false} onStandard={noop} listPath="/planning/api/applications" onListPath={noop} paths={split?.paths} detected={split ? detectedText(split) : null} />
    )
    expect(html).toContain('role="status"')
    expect(html).toContain('base URL https://x.gov.uk, and your applications list at /planning/api/applications')
  })
})

describe('See an example', () => {
  it('in every step of the minimum, as details/summary', () => {
    const html = renderToString(
      <MinimumPanel result={guide({ report: null })} report={null} running={false} actions={actions} examples={{ target: 'dpr', baseUrl: 'https://x.gov.uk', onOpenInJson: noop }} />
    )
    expect((html.match(/<details class="gd-example"><summary>See an example<\/summary>/g) ?? []).length).toBe(4)
    // Step 1: the two request URLs
    expect(html).toContain('https://x.gov.uk/api/@next/public/applications\nhttps://x.gov.uk/api/@next/public/applications/{applicationId}')
    // Step 2: query strings with explanations
    expect(html).toContain('?page=2&amp;resultsPerPage=10&amp;sortBy=receivedAt&amp;orderBy=desc&amp;query=extension')
    expect(html).toContain('Newest received first')
    // Step 3: the envelopes
    expect(html).toContain('&quot;pagination&quot;: {')
    expect(html).toContain('&quot;totalPages&quot;: 3')
    expect(html).toContain('&quot;…&quot;')
    // Step 4: a real application, copy and open buttons, and more on GitHub
    expect(html).toContain('with the submission reduced')
    expect(html).toContain('&quot;proposal&quot;: {')
    expect(html).toContain('>Copy</button>')
    expect(html).toContain('>Open in Validate JSON</button>')
    expect(html).toContain('href="https://github.com/theopensystemslab/digital-planning-data-schemas/tree/main/examples"')
    // Read-only <pre>, not an editor
    expect(html).not.toContain('monaco')
  })

  it('follows the target and the paths', () => {
    const html = renderToString(<StepExample part="endpoints" ctx={{ target: 'full', baseUrl: '', paths: { prefix: '/planning/api', publicSegment: '' } }} />)
    expect(html).toContain('https://planning.example.gov.uk/planning/api/applications\n')
    const internal = renderToString(<StepExample part="endpoints" ctx={{ target: 'full', baseUrl: 'https://x.gov.uk' }} />)
    expect(internal).toContain('https://x.gov.uk/api/@next/applications/ABC-123-XYZ')
    expect(internal).not.toContain('/public/')
    const data = renderToString(<StepExample part="data" ctx={{ target: 'full', baseUrl: '' }} />)
    expect(data).toContain('full internal standard (PostSubmission)')
    expect(data).toContain('&quot;responses&quot;')
    // No "Open in Validate JSON" without somewhere to send it
    expect(data).not.toContain('Open in Validate JSON')
  })

  it('the heading and badge follow the target', () => {
    const html = renderToString(<MinimumPanel result={guide({ report: null, target: 'published' })} report={null} running={false} actions={actions} />)
    expect(html).toContain('>Full public standard</h2>')
    expect(html).toContain('asks of your public API')
  })
})

describe('Feature cards', () => {
  it('aiming for the internal standard: a Public API card with its own check button', () => {
    const r = guide({ report: null, target: 'full' })
    const html = renderToString(<FeaturesPanel features={r.features} running={false} internalRunning={false} onCheckInternal={noop} actions={() => actions} initialOpen="publicApi" />)
    expect(html).toContain('Check public API')
    expect(html).not.toContain('Full public schema')
    expect(html).toContain('class="gd-detail-head"')
  })

  it('tags sit in the card header flow: no inline or absolute positioning', () => {
    const r = guide({ report: null })
    const html = renderToString(<FeaturesPanel features={r.features} running={false} internalRunning={false} actions={() => actions} />)
    expect(html).toContain('<span class="gd-tag gd-f-notChecked">Not checked</span></button>')
    expect(html).not.toMatch(/style="[^"]*position/)
  })
})
