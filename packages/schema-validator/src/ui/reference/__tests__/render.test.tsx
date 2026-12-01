import { describe, expect, it } from 'bun:test'
import { renderToString } from 'react-dom/server'
import source from '../../../../vendor/openapi.source.json'
import { must } from '../../../core/__tests__/helpers'
import { guide, snapshot } from '../../guide/model'
import { demoInputs } from '../../guide/__tests__/demo'
import { Reference } from '../Reference'

describe('Reference', () => {
  const html = renderToString(<Reference storage={null} />)

  it('says where it comes from', () => {
    expect(html).toContain('digital-planning-data-schemas openapi.json')
    expect(html).toContain(`commit <code>${source.sha.slice(0, 7)}</code>`)
    expect(html).toContain(`https://github.com/theopensystemslab/digital-planning-data-schemas/blob/${source.sha}/openapi.json`)
  })

  it('DPR minimum in 4 steps, then features, then other routes', () => {
    const order = ['DPR minimum', '1 · Endpoints', '2 · Simple search', '3 · Response wrapper', '4 · Application data', '>Features<', 'Advanced search', 'Documents', 'Public comments', 'Specialist comments', 'Full public schema', 'Internal API', 'Other routes in the file'].map((s) => html.indexOf(s))
    expect(order.every((i) => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    for (const s of ['/api/@next/public/applications', 'resultsPerPage', 'x-client', 'objection', '<summary>Definition</summary>', 'DprSearchPage', 'Copy as Markdown', 'Print'])
      expect(html).toContain(s)
    expect(html).toContain('<details class="ep-op"')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('Run a check in the Guide')
  })

  it('ticks what the last Guide run showed works', async () => {
    const inputs = await demoInputs('good')
    const snap = must(snapshot(inputs, guide(inputs)))
    const ticked = renderToString(<Reference storage={null} snapshot={snap} />)
    expect(ticked).toMatch(/<input[^>]*id="rf-min-filter-query"[^>]*checked=""/)
    expect(ticked).toContain('checked by the Guide')
    expect(ticked).toContain('Ticks come from your last check in the Guide')
    expect(html).not.toMatch(/<input[^>]*id="rf-min-filter-query"[^>]*checked=""/)
  }, 120000)
})
