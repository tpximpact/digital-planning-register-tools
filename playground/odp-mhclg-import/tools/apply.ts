/**
 * Reset the ODP clone to the pinned ODP commit, then apply the overlay:
 * copy our source files to their ODP paths, apply small edits to existing ODP
 * files, insert the README section and merge the statutory endpoints into
 * openapi.json and openapi.yaml. Generated files are removed; run
 * `bun run import` to recreate them.
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  must,
  ODP_REF,
  OVERLAY,
  output,
  pnpm,
  requireWork,
  ROOT,
  WORK
} from './lib'

/** Files copied as they are, at the same path in ODP */
const FILES = [
  '.npmrc',
  'scripts/import-planning-spec.ts',
  'scripts/planning-spec.ref',
  'tests/planningSpec.test.ts'
]

requireWork()
if (output(['git', 'rev-parse', 'HEAD']).trim() !== ODP_REF) {
  console.error(`${WORK} is not at ${ODP_REF}. Run \`bun run setup --force\`.`)
  process.exit(1)
}

// Back to the pinned commit; node_modules is ignored by ODP so it is kept
must(['git', 'reset', '-q', '--hard', ODP_REF])
must(['git', 'clean', '-q', '-fd'])

must(['git', 'apply', join(OVERLAY, 'odp-edits.patch')])
for (const file of FILES) cpSync(join(OVERLAY, file), join(WORK, file))

const readme = join(WORK, 'README.md')
const section = readFileSync(join(OVERLAY, 'README-section.md'), 'utf8')
const text = readFileSync(readme, 'utf8')
if (!text.includes('\n## Installation\n')) {
  console.error('README.md has no "## Installation" heading to insert before')
  process.exit(1)
}
writeFileSync(readme, text.replace('\n## Installation\n', `\n${section}## Installation\n`))

// The edits add a devDependency, recorded in the patched lockfile, and .npmrc
// changes hoisting, which needs node_modules to be recreated
must(pnpm('install', '--frozen-lockfile', '--config.confirmModulesPurge=false'))

// Add the statutory endpoints to openapi.json and openapi.yaml. Needs the
// installed yaml package
must(['bun', join(ROOT, 'tools', 'openapi-merge.ts')], ROOT)
console.log('\nOverlay applied. Next: bun run import')
