/**
 * Runs the real validation flow so it can be executed under V8 with a reduced stack
 * (see src/core/__tests__/stack.test.ts). Browsers give less stack than Bun does, and
 * the compiled upstream schemas need a lot of it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkEndpoints, localValidators } from '../src/core/endpoints/check'
import { SchemaSet } from '../src/core/schema-set'
import { validateDocument } from '../src/core/validate'
import { demoFetch } from '../src/dev/demo-api'

const [pkgDir = '', wrappersPath = ''] = process.argv.slice(2)
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'))
const set = new SchemaSet({
  published: json(join(pkgDir, 'schemas/postSubmissionPublishedApplication.json')),
  full: json(join(pkgDir, 'schemas/postSubmissionApplication.json')),
  wrappers: json(wrappersPath)
})
const example = (dir: string) => readFileSync(join(pkgDir, 'examples', dir, 'planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'), 'utf8')
const broken = JSON.parse(example('postSubmissionPublishedApplication'))
broken.applicationType = 'pp.full.housholder'
broken.data.application.stage = 'assesment'
broken.submission.data.property.address = { line1: 1 }

for (const [text, target] of [
  [JSON.stringify({ data: broken }), 'published'],
  [example('postSubmissionPublishedApplication'), 'published'],
  [example('postSubmissionApplication'), 'full'],
  [example('postSubmissionApplication'), 'published']
] as const) {
  validateDocument(set, text, { target, wrapper: 'auto' })
}
for (const flavour of ['good', 'broken']) {
  await checkEndpoints({ baseUrl: `http://demo/__demo/${flavour}`, audience: 'public', validators: localValidators(set), fetch: (u) => demoFetch(u) })
}
console.log('stack-check ok')
