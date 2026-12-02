/**
 * Write patches/odp-mhclg-import.patch: every change in the ODP clone against the
 * pinned ODP commit, including generated files, ready for `git apply`.
 * openapi.json is written as a binary delta (see below).
 * Then check that it applies to a fresh clone of ODP main (or $ODP_TARGET).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  clone,
  must,
  ODP_REF,
  ODP_REPO,
  output,
  PATCH,
  requireWork
} from './lib'

requireWork()

// Stage everything in a throwaway index, so the clone's own index is untouched
const tmp = mkdtempSync(join(tmpdir(), 'odp-export-'))
process.env.GIT_INDEX_FILE = join(tmp, 'index')
must(['git', 'read-tree', ODP_REF])
must(['git', 'add', '-A'])
// openapi.json is a single 24 MB line, so a text diff would remove and re-add
// all of it for the few statutory endpoints. As a binary delta it stays small
// and still applies with `git apply`. openapi.yaml shows the same change as text
const attributes = join(tmp, 'attributes')
writeFileSync(attributes, 'openapi.json binary\n')
const patch = output([
  'git',
  '-c',
  `core.attributesFile=${attributes}`,
  'diff',
  '--cached',
  '--binary',
  ODP_REF
])
delete process.env.GIT_INDEX_FILE

mkdirSync(dirname(PATCH), { recursive: true })
writeFileSync(PATCH, patch)
const files = patch.match(/^diff --git /gm)?.length ?? 0
console.log(`Wrote ${PATCH} (${files} files)`)

const target = process.env.ODP_TARGET ?? 'main'
const fresh = join(tmp, 'odp')
clone(ODP_REPO, target, fresh)
must(['git', 'apply', '--check', PATCH], fresh)
console.log(`The patch applies cleanly to ODP ${target}`)
rmSync(tmp, { recursive: true, force: true })
