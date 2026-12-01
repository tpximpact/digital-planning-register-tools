import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'react-dom/server'
import { must, schemaSet } from '../../core/__tests__/helpers'
import { validateValue } from '../../core/validate'
import { applyFix } from '../apply-fix'
import { FixCards } from '../components/FixCards'
import { buildFixCards, documentPasses, pointerPattern, rowLabel } from '../fix-cards'

type Json = Record<string, unknown>

const fixture = (): Json => JSON.parse(readFileSync(join(import.meta.dir, '../../core/__tests__/fixtures/lpa-example.json'), 'utf8')) as Json

const check = async (value: unknown) => validateValue(await schemaSet(), value, { target: 'dpr', wrapper: 'auto' })

/** The fixture with its one application copied `n` times */
const many = (n: number): Json => {
  const doc = fixture()
  const first = must((doc.data as unknown[])[0], 'data[0]')
  doc.data = Array.from({ length: n }, () => structuredClone(first))
  return doc
}

describe('fix cards', () => {
  it('turns list pointers into patterns', () => {
    expect(pointerPattern('/data/12/submission/x')).toBe('/data/*/submission/x')
    expect(pointerPattern('/data/submission/3')).toBe('/data/submission/3')
  })

  it('groups the LPA example into cards, the wrapper first, lowest level and most problems first', async () => {
    const r = await check(fixture())
    const { cards, blocking } = buildFixCards(r, { showInfo: false })
    const titles = cards.map((c) => c.title)
    expect(titles[0]).toContain('The response wrapper')
    expect(titles[1]).toBe('submission.data.property.address')
    expect(cards[1]?.level).toBe(1)
    expect(cards[1]?.problems).toBe(4)
    expect(cards[1]?.impact).toContain('Planning Register')
    // Level 2 cards after level 1, the one with more problems first
    const applicant = titles.indexOf('submission.data.applicant')
    expect(applicant).toBeGreaterThan(1)
    expect(applicant).toBeLessThan(titles.indexOf('submission.data.property.boundary.site'))
    expect(blocking).toBe(cards.length)
    // Recommendations are hidden unless asked for
    expect(titles).not.toContain('data')
    const withInfo = buildFixCards(r, { showInfo: true })
    expect(withInfo.cards.at(-1)?.infoOnly).toBe(true)
    expect(withInfo.blocking).toBe(blocking)
  }, 60000)

  it('shows what good looks like from the fixes', async () => {
    const r = await check(fixture())
    const { cards } = buildFixCards(r, { showInfo: false })
    const address = must(cards.find((c) => c.title === 'submission.data.property.address'))
    expect(address.example?.caption).toBe('OSAddress')
    const applicant = must(cards.find((c) => c.title === 'submission.data.applicant.address'))
    expect(applicant.example?.value).toEqual({ line1: '', postcode: '', town: '' })
  }, 60000)

  it('collapses the same problem across the applications of a list', async () => {
    const doc = many(3)
    const apps = doc.data as Json[]
    delete (must(apps[2]).data as Json).reference
    const r = await check(doc)
    const { cards } = buildFixCards(r, { showInfo: false })
    const address = must(cards.find((c) => c.title === 'submission.data.property.address'))
    expect(address.problems).toBe(4)
    expect(address.occurrences).toBe(12)
    expect(address.impact).toContain('in 3 of 3 applications')
    const row = must(address.rows.find((x) => x.message.includes('"pao"')))
    expect(row.issues.map((i) => i.pointer)).toEqual([0, 1, 2].map((n) => `/data/${n}/submission/data/property/address/pao`))
    expect(rowLabel(row, 3)).toBe('Missing required field "pao" (3 of 3 applications)')
    const html = renderToString(<FixCards result={r} showInfo={false} onApply={() => undefined} />)
    expect(html).toContain('(3 of 3 applications)')
    expect(html).toContain('2 more places')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('What good looks like')
    expect(html).toContain('Insert blank pao as &quot;pao&quot;')
    expect(html).toContain('Fix these')
  }, 60000)
})

describe('applying a fix', () => {
  it('insert produces valid JSON and the required issue goes away on re-validation', async () => {
    const text = JSON.stringify(fixture(), null, 2)
    const r = await check(JSON.parse(text))
    const issue = must(r.issues.find((i) => i.keyword === 'required' && i.key === 'pao' && i.fix))
    const fixed = applyFix(text, must(issue.fix))
    const again = await check(JSON.parse(fixed))
    expect(again.issues.some((i) => i.pointer === issue.pointer && i.keyword === 'required')).toBe(false)
    expect(again.issues.length).toBeLessThan(r.issues.length)
  }, 60000)

  it('replace (keeps your values) produces valid JSON and clears the object’s required issues', async () => {
    const text = JSON.stringify(fixture(), null, 2)
    const r = await check(JSON.parse(text))
    const fix = must(r.issues.find((i) => i.fix?.kind === 'replaceValue' && i.fix.at === '/data/0/submission/data/property/address')?.fix)
    const keep = fix.options.findIndex((o) => o.label.includes('keeps your values'))
    const fixed = applyFix(text, fix, Math.max(0, keep))
    const again = await check(JSON.parse(fixed))
    const at = (x: typeof r) => x.issues.filter((i) => i.task === fix.at && i.keyword === 'required').length
    expect(at(r)).toBeGreaterThan(0)
    expect(at(again)).toBe(0)
    expect(documentPasses(again)).toBe(false)
  }, 60000)
})
