import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyEdits, modify } from 'jsonc-parser'
import { pointerSegments } from '../pointer'
import { skeleton, skeletonOptions } from '../skeleton'
import { groupTasks } from '../tasks'
import type { Issue } from '../types'
import { validateDocument } from '../validate'
import { must, schemaSet } from './helpers'

const text = readFileSync(join(import.meta.dir, 'fixtures/lpa-example.json'), 'utf8')
const APP = '/data/0'
const ADDRESS = `${APP}/submission/data/property/address`
const BOUNDARY = `${APP}/submission/data/property/boundary/site`
const APPLICANT = `${APP}/submission/data/applicant`

const check = async (source = text) =>
  validateDocument(await schemaSet(), source, { target: 'published', wrapper: 'auto' })

const under = (issues: Issue[], base: string) =>
  issues.filter((i) => i.pointer === base || i.pointer.startsWith(base + '/'))

describe('an LPA export (real-world shape problems)', () => {
  it('compares a GeoJSON Feature boundary with the Feature branch, not Point', async () => {
    const r = await check()
    const boundary = under(r.issues, BOUNDARY)
    expect(boundary.length).toBeGreaterThan(0)
    expect(boundary.some((i) => i.message.includes('Should be "Point"'))).toBe(false)
    expect(boundary.some((i) => i.key === 'geometry')).toBe(false)
  })

  it('treats applicant problems as Level 2 (applicant is only recommended)', async () => {
    const r = await check()
    const applicant = under(r.issues, APPLICANT)
    expect(applicant.length).toBeGreaterThan(0)
    for (const i of applicant) expect(i.blocksLevel).toBe(2)
  })

  it('offers to replace a wrong-shaped address, keeping existing values', async () => {
    const r = await check()
    const fixed = under(r.issues, ADDRESS).filter((i) => i.fix?.kind === 'replaceValue')
    expect(fixed).toHaveLength(1)
    const fix = must(must(fixed[0]).fix)
    expect(fix.at).toBe(ADDRESS)
    expect(fix.options.length).toBeGreaterThanOrEqual(2)
    const keep = must(fix.options.find((o) => o.label.includes('keeps your values')))
    expect(keep.value).toMatchObject({ postcode: 'NW2 1JJ', town: 'London' })
  })

  it('groups the address issues into one task', async () => {
    const r = await check()
    const address = under(r.issues, ADDRESS)
    expect(address.length).toBeGreaterThan(1)
    const tasks = groupTasks(r.issues).filter((t) => t.issues.some((i) => address.includes(i)))
    expect(tasks).toHaveLength(1)
    const task = must(tasks[0])
    expect(task.pointer).toBe(ADDRESS)
    expect(task.label).toBe('data.0.submission.data.property.address')
    expect(task.level).toBe(1)
    expect(task.issues).toHaveLength(address.length)
  })

  it('every issue has a task that contains it', async () => {
    const r = await check()
    for (const i of r.issues) expect(i.pointer === i.task || i.pointer.startsWith(i.task + '/') || i.task === '').toBe(true)
  })

  it('inserting a fix option removes the "required" issue', async () => {
    const r = await check()
    const issue = must(r.issues.find((i) => i.keyword === 'required' && i.fix?.kind === 'insertKey' && i.task === ADDRESS))
    const fix = must(issue.fix)
    const path = [...pointerSegments(fix.at), must(fix.key)].map((s) => (/^\d+$/.test(s) ? Number(s) : s))
    const edited = applyEdits(text, modify(text, path, must(fix.options[0]).value, { formattingOptions: { insertSpaces: true, tabSize: 2 } }))
    const after = await check(edited)
    expect(after.issues.some((i) => i.keyword === 'required' && i.pointer === issue.pointer)).toBe(false)
  })
})

describe('skeleton', () => {
  it('gives a date placeholder for the Date definition', async () => {
    expect(skeleton(await schemaSet(), 'published', '/definitions/Date')).toMatch(/^(YYYY-MM-DD|\d{4}-\d{2}-\d{2})$/)
  })

  it('offers one option per GeoJSON alternative, including Feature', async () => {
    const options = skeletonOptions(await schemaSet(), 'published', '/definitions/GeoJSON')
    expect(options.length).toBeGreaterThanOrEqual(2)
    expect(options.length).toBeLessThanOrEqual(6)
    const feature = must(options.find((o) => o.label.includes('Feature') && !o.label.includes('Collection')))
    expect(feature.value).toMatchObject({ type: 'Feature' })
  })
})
