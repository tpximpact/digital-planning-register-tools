/**
 * Run the importer in the ODP clone, then build JSON Schemas and JSON examples.
 * Arguments are passed to the importer, e.g. `bun run import --ref main`.
 * The MHCLG commit it records is copied back to the overlay, so the pin lives
 * in overlay/scripts/planning-spec.ref.
 */
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { must, OVERLAY, pnpm, requireWork, WORK } from './lib'

requireWork()
const args = process.argv.slice(2)
must(pnpm('import-planning-spec', ...args))
if (!args.includes('--check')) {
  // ts-json-schema-generator type checks the whole project, including
  // tests/planningSpec.test.ts, which imports the two schemas it is about to
  // build. After a fresh `apply` they do not exist yet, so start from stubs
  for (const name of ['planningApplication', 'planningApplicationDataSpecification']) {
    const schema = join(WORK, 'schemas', `${name}.json`)
    if (!existsSync(schema)) writeFileSync(schema, '{}\n')
  }
  must(pnpm('build'))
  if (!args.includes('--spec')) {
    const pin = 'scripts/planning-spec.ref'
    copyFileSync(join(WORK, pin), join(OVERLAY, pin))
  }
}
