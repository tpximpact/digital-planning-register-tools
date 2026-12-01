import { describe, expect, it } from 'bun:test'
import type { Fix } from '../../core/types'
import { applyFix, fixLabel, fixTarget, pointerToPath } from '../apply-fix'

const doc = JSON.stringify(
  { submission: { data: { property: { address: '1 High St', localAuthorityDistrict: ['Barnet'] } } }, files: [{ nmae: 'a.pdf' }] },
  null,
  2
)

describe('applyFix', () => {
  it('turns a pointer into a path, unescaping and numbering segments', () => {
    expect(pointerToPath('')).toEqual([])
    expect(pointerToPath('/files/0/a~1b~0c')).toEqual(['files', 0, 'a/b~c'])
  })

  it('insertKey adds a blank object and keeps the JSON valid', () => {
    const blank = { line1: '', town: '', postcode: '' }
    const fix: Fix = { kind: 'insertKey', at: '/submission/data/property', key: 'address2', options: [{ label: 'Insert blank ProposedAddress', value: blank }] }
    const out = applyFix(doc, fix)
    const parsed = JSON.parse(out)
    expect(parsed.submission.data.property.address2).toEqual(blank)
    expect(parsed.submission.data.property.address).toBe('1 High St')
    expect(out).toContain('\n        "address2": {\n          "line1": ""')
    expect(fixTarget(fix)).toBe('/submission/data/property/address2')
  })

  it('replaceValue swaps the value at the pointer, choosing the option', () => {
    const fix: Fix = {
      kind: 'replaceValue',
      at: '/submission/data/property/address',
      options: [
        { label: 'Insert blank', value: {} },
        { label: 'Replace with object (keeps your values)', value: { line1: '1 High St', town: '', postcode: '' } }
      ]
    }
    const parsed = JSON.parse(applyFix(doc, fix, 1))
    expect(parsed.submission.data.property.address).toEqual({ line1: '1 High St', town: '', postcode: '' })
    expect(parsed.files[0].nmae).toBe('a.pdf')
    expect(fixTarget(fix)).toBe('/submission/data/property/address')
  })

  it('works inside arrays and leaves the text alone for an unknown option', () => {
    const fix: Fix = { kind: 'insertKey', at: '/files/0', key: 'name', options: [{ label: 'Insert name', value: '' }] }
    expect(JSON.parse(applyFix(doc, fix)).files[0]).toEqual({ nmae: 'a.pdf', name: '' })
    expect(applyFix(doc, fix, 5)).toBe(doc)
  })

  it('labels buttons with what they do', () => {
    expect(fixLabel({ kind: 'replaceValue' }, 'GeoJSON Feature (keeps your values)')).toBe('Replace with GeoJSON Feature (keeps your values)')
    expect(fixLabel({ kind: 'insertKey', key: 'address' }, 'Blank ProposedAddress')).toBe('Insert blank ProposedAddress as "address"')
    expect(fixLabel({ kind: 'insertKey' }, 'Insert x')).toBe('Insert x')
  })
})
