import { schemaSet } from '../../../core/__tests__/helpers'
import { checkEndpoints, localValidators, type EndpointReport } from '../../../core/endpoints/check'
import type { DocumentResult, Target } from '../../../core/types'
import { demoFetch } from '../../../dev/demo-api'
import { publishedInputs, runOptions, secondaryAudience, type GuideInputs } from '../model'

const cache = new Map<string, GuideInputs>()

/** A Guide run against a demo API: public (DPR minimum), its responses against the full public schema, and the internal API */
export const demoInputs = async (flavour: 'good' | 'broken'): Promise<GuideInputs> => {
  const hit = cache.get(flavour)
  if (hit) return hit
  const v = localValidators(await schemaSet())
  const run = (audience: 'public' | 'private'): Promise<EndpointReport> =>
    checkEndpoints({ baseUrl: `http://demo.local/__demo/${flavour}`, audience, publicTarget: 'dpr', validators: v, fetch: (u) => demoFetch(u) })
  const report = await run('public')
  const published: Record<string, DocumentResult> = {}
  for (const i of publishedInputs(report)) published[i.requestId] = await v.document(i.value, 'published', i.wrapper)
  const inputs = { report, published, internal: await run('private') }
  cache.set(flavour, inputs)
  return inputs
}

/** A Guide run for one target: the main run (as the Guide does it) and the other API */
export const demoTargetInputs = async (flavour: 'good' | 'broken', target: Target): Promise<GuideInputs> => {
  const key = `${flavour}:${target}`
  const hit = cache.get(key)
  if (hit) return hit
  const v = localValidators(await schemaSet())
  const base = `http://demo.local/__demo/${flavour}`
  const report = await checkEndpoints({ baseUrl: base, ...runOptions(target), validators: v, fetch: (u) => demoFetch(u) })
  const other = await checkEndpoints({ baseUrl: base, audience: secondaryAudience(target), publicTarget: 'dpr', validators: v, fetch: (u) => demoFetch(u) })
  const inputs: GuideInputs =
    secondaryAudience(target) === 'private' ? { report, target, internal: other } : { report, target, publicRun: other }
  cache.set(key, inputs)
  return inputs
}
