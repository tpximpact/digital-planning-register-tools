import {
  APPLICATION_TYPES,
  type ApplicationTypeCode,
  type DevelopmentScaleCode
} from '../schemas/specification'
import { APPLICATION_TYPE_MAPPING } from './data/applicationTypeMapping'

/**
 * ODP application type -> MHCLG application-types.
 *
 * The shared table (./data/applicationTypeMapping.ts, vendored from the data pipeline) is written
 * MHCLG -> ODP, many to one. Reversing it is mostly mechanical; the decisions it needs are here.
 */

/** Where several MHCLG types map to one ODP type, the one to use when reversing */
export const PREFERRED: Record<string, ApplicationTypeCode> = {
  // change-of-use, extend-duration-permission, reg-3 and reg-4 also land on pp.full.minor
  'pp.full.minor': 'full',
  // prior-approval is the generic type; pa.part1.classA is specifically the larger home extension
  'pa.part1.classA': 'pa-extension',
  // pa-excavate-agri, pa-fish-struct and pa-road-agri-forest are narrower; part 6 is agricultural or forestry buildings
  'pa.part6': 'pa-build-agri-forest'
}

/** ODP types that are two applications in MHCLG terms */
export const COMBINED: Record<string, ApplicationTypeCode[]> = {
  'pp.full.householder.listed': ['hh', 'lbc'],
  'pp.full.minor.listed': ['full', 'lbc'],
  'pp.full.advertConsent': ['full', 'advertising']
}

/**
 * Parent ODP codes that do not appear in the table but are reached by trimming a longer code,
 * e.g. pp.full.major -> pp.full -> full, pa.part17.classB -> pa -> prior-approval.
 */
export const PARENT_FALLBACK: Record<string, ApplicationTypeCode> = {
  'pp.full': 'full',
  'pp.outline': 'outline',
  pa: 'prior-approval',
  ldc: 'ldc',
  onshoreExtractionOilAndGas: 'extraction-oil-gas'
}

/** ODP types with no MHCLG application type */
export const NO_FIT: Record<string, string> = {
  complianceConfirmation:
    'a compliance confirmation is not a planning application type in the MHCLG codelist',
  'environmentalImpact.scoping':
    'an EIA scoping opinion is not a planning application type in the MHCLG codelist',
  'environmentalImpact.screening':
    'an EIA screening opinion is not a planning application type in the MHCLG codelist',
  notifyCompletion:
    'a notice of completion is not a planning application type in the MHCLG codelist',
  // ODP also accepts the top level of its hierarchy, which is too general for one MHCLG type
  pp: 'pp (planning permission) does not say whether it is full, outline or householder',
  amendment: 'amendment does not say whether it is material (s73) or non-material',
  approval: 'approval does not say whether it is of conditions or reserved matters',
  obligation: 'obligation does not say whether it is to discharge or modify a section 106',
  wtt: 'wtt does not say whether it is a consent (TPO) or a notice (conservation area)',
  environmentalImpact:
    'an EIA opinion is not a planning application type in the MHCLG codelist'
}

const isApplicationType = (value: string): value is ApplicationTypeCode =>
  (APPLICATION_TYPES as readonly string[]).includes(value)

const buildReverse = () => {
  const candidates = new Map<string, { mhclg: string; check: boolean }[]>()
  for (const row of APPLICATION_TYPE_MAPPING) {
    if (!row.odp) continue
    const list = candidates.get(row.odp) ?? []
    list.push({ mhclg: row.mhclg, check: row.notes.startsWith('[check]') })
    candidates.set(row.odp, list)
  }

  const reverse = new Map<string, ApplicationTypeCode>()
  const ambiguous: string[] = []
  for (const [odp, list] of candidates) {
    const preferred = PREFERRED[odp]
    const agreed = list.filter((candidate) => !candidate.check)
    const chosen =
      preferred ??
      (list.length === 1
        ? list[0]?.mhclg
        : agreed.length === 1
          ? agreed[0]?.mhclg
          : undefined)
    if (chosen && isApplicationType(chosen)) {
      reverse.set(odp, chosen)
    } else {
      ambiguous.push(odp)
    }
  }
  return { reverse, ambiguous }
}

const { reverse: REVERSE, ambiguous: AMBIGUOUS } = buildReverse()

/** ODP codes the table maps to more than one MHCLG type with no PREFERRED entry. Should be empty */
export const ambiguousApplicationTypes = (): string[] => [...AMBIGUOUS]

export interface ApplicationTypeResult {
  types: ApplicationTypeCode[]
  /** From the major or minor segment of the ODP code, for full and outline types */
  developmentScale?: DevelopmentScaleCode
  /** Why there is no MHCLG type, when types is empty */
  reason?: string
}

const SCALE_TYPES: ApplicationTypeCode[] = ['full', 'outline-all', 'outline-some']

const lookup = (code: string): ApplicationTypeCode[] | undefined => {
  const combined = COMBINED[code]
  if (combined) return combined
  const single = REVERSE.get(code) ?? PARENT_FALLBACK[code]
  return single ? [single] : undefined
}

/** pp.outline.major.all -> pp.outline.all; the scale is reported separately */
const withoutScale = (code: string) =>
  code
    .split('.')
    .filter((part) => part !== 'major' && part !== 'minor')
    .join('.')

const parents = (code: string): string[] => {
  const parts = code.split('.')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, parts.length - 1 - i).join('.'))
}

/**
 * Maps an ODP application type to MHCLG application-types.
 *
 * Lookup order: exact code, code without major/minor, then the nearest parent of each.
 * e.g. pp.full.householder -> hh, pp.outline.major.all -> outline-all (major),
 * pp.full.major.technicalDetails.waste -> technical-details-consent (major).
 */
export const toMhclgApplicationTypes = (
  odpType: string | undefined
): ApplicationTypeResult => {
  if (!odpType) return { types: [], reason: 'the application has no type' }

  const noFit = NO_FIT[odpType]
  if (noFit) return { types: [], reason: noFit }

  const stripped = withoutScale(odpType)
  const types =
    lookup(odpType) ??
    lookup(stripped) ??
    parents(odpType).map(lookup).find(Boolean) ??
    parents(stripped).map(lookup).find(Boolean)

  if (!types) {
    return {
      types: [],
      reason: `no MHCLG application type for ODP type ${odpType}`
    }
  }

  const parts = odpType.split('.')
  const scale: DevelopmentScaleCode | undefined = parts.includes('major')
    ? 'major'
    : parts.includes('minor')
      ? 'minor'
      : undefined

  return {
    types,
    ...(scale &&
      types.some((type) => SCALE_TYPES.includes(type)) && {
        developmentScale: scale
      })
  }
}
