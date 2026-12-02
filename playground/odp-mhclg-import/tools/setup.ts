/**
 * Clone ODP at the pinned commit into the ODP clone and install its dependencies
 *
 *   bun run setup            fails if the ODP clone exists
 *   bun run setup --force    deletes the ODP clone first
 */
import { existsSync, rmSync } from 'node:fs'
import { clone, must, ODP_REF, ODP_REPO, pnpm, WORK } from './lib'

if (existsSync(WORK)) {
  if (!process.argv.includes('--force')) {
    console.error(`${WORK} exists. Use --force to recreate it.`)
    process.exit(1)
  }
  rmSync(WORK, { recursive: true, force: true })
}

clone(ODP_REPO, ODP_REF, WORK)
must(pnpm('install', '--frozen-lockfile'))
console.log(`\nODP ${ODP_REF.slice(0, 8)} is in ${WORK}. Next: bun run apply`)
