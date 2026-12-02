import { describe, expect, it } from 'bun:test'
import { ApplicationTypeSchema } from '@dpr/odp-schemas/types/schemas/prototypeApplication/enums/ApplicationType.ts'
import {
  ambiguousApplicationTypes,
  NO_FIT,
  toMhclgApplicationTypes
} from './applicationTypes'
import { APPLICATION_TYPES } from '../schemas/specification'

const odpTypes = (ApplicationTypeSchema.anyOf as { const: string }[]).map(
  (type) => type.const
)

describe('toMhclgApplicationTypes', () => {
  it.each([
    ['pp.full.householder', ['hh'], undefined],
    ['pp.full.householder.retro', ['hh'], undefined],
    ['pp.full.householder.listed', ['hh', 'lbc'], undefined],
    ['pp.full.minor', ['full'], 'minor'],
    ['pp.full.major', ['full'], 'major'],
    ['pp.outline', ['outline'], undefined],
    ['pp.outline.major.all', ['outline-all'], 'major'],
    ['pp.outline.minor.some', ['outline-some'], 'minor'],
    ['pp.full.major.technicalDetails', ['technical-details-consent'], undefined],
    ['pp.pip', ['pip'], undefined],
    ['ldc.existing', ['ldc-existing-use'], undefined],
    ['ldc.proposed', ['ldc-prospective-use'], undefined],
    ['ldc.breachOfCondition', ['ldc'], undefined],
    ['listed', ['lbc'], undefined],
    ['advertConsent', ['advertising'], undefined],
    ['amendment.minorMaterial', ['s73'], undefined],
    ['amendment.nonMaterial', ['non-material-amendment'], undefined],
    ['approval.conditions', ['approval-condition'], undefined],
    ['pa.part1.classA', ['pa-extension'], undefined],
    ['pa.part3.classMA', ['cho-commercial-to-dwh'], undefined],
    ['pa.part17.classB', ['prior-approval'], undefined],
    ['wtt.consent', ['consent-under-tpo'], undefined],
    ['onshoreExtractionOilAndGas.pp.working', ['extraction-oil-gas'], undefined]
  ])('%s -> %p', (odp, types, scale) => {
    const result = toMhclgApplicationTypes(odp)
    expect(result.types).toEqual(types as never)
    expect(result.developmentScale).toBe(scale as never)
  })

  it('has no unresolved many-to-one rows in the shared table', () => {
    expect(ambiguousApplicationTypes()).toEqual([])
  })

  it('maps every ODP application type, or says why not', () => {
    const unmapped = odpTypes.filter(
      (type) => toMhclgApplicationTypes(type).types.length === 0
    )
    expect(unmapped.sort()).toEqual(
      Object.keys(NO_FIT)
        .filter((type) => odpTypes.includes(type))
        .sort()
    )
  })

  it('only produces MHCLG codelist values', () => {
    for (const type of odpTypes) {
      for (const code of toMhclgApplicationTypes(type).types) {
        expect(APPLICATION_TYPES).toContain(code)
      }
    }
  })

  it('reports a reason for unknown and missing types', () => {
    expect(toMhclgApplicationTypes('somethingNew').reason).toContain(
      'somethingNew'
    )
    expect(toMhclgApplicationTypes(undefined).reason).toBeDefined()
  })
})
