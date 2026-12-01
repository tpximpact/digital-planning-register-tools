/**
 * Generates JSON Schema for the upstream ApiResponse / ApiResponseNoPagination /
 * OffsetPagination / CursorPagination TypeScript types, so the envelope rules come
 * straight from digital-planning-data-schemas (the source of truth) rather than
 * being hand-written here.
 *
 * Output: src/generated/wrappers.json (git-ignored, rebuilt on dev/build/test)
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createGenerator } from 'ts-json-schema-generator'

const pkgDir = dirname(
  Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir)
)
const apiResponse = join(
  pkgDir,
  'types/schemas/postSubmissionApplication/implementation/ApiResponse'
)

// ApiResponse<T> is generic, so instantiate it with unknown; the data itself is
// checked separately against the application schemas.
const entryDir = mkdtempSync(join(tmpdir(), 'wrappers-'))
const entry = join(entryDir, 'entry.ts')
writeFileSync(
  entry,
  `import type { ApiResponse, ApiResponseNoPagination } from ${JSON.stringify(apiResponse)}
export type ApiResponseEnvelope = ApiResponse<unknown>
export type ApiResponseNoPaginationEnvelope = ApiResponseNoPagination<unknown>
`
)

const schema = createGenerator({
  path: entry,
  type: '*',
  skipTypeCheck: true,
  expose: 'export'
}).createSchema('*')

const out = join(import.meta.dir, '../src/generated/wrappers.json')
mkdirSync(dirname(out), { recursive: true })
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { version: string }
// The upstream version is recorded here so the site can show which schemas it checks against
writeFileSync(out, JSON.stringify({ $id: 'wrappers', 'x-upstream-version': version, ...schema }, null, 2))
console.log(`generate-wrappers: wrote ${out}`)
