import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RawSchemas } from '../schema-set'

const json = async (path: string) => JSON.parse(await readFile(path, 'utf8'))

/** Load the upstream schemas from node_modules (Bun / CLI / tests) */
export const loadSchemasFromDisk = async (): Promise<RawSchemas> => {
  const schemas = (name: string) =>
    Bun.resolveSync(`digital-planning-data-schemas/schemas/${name}.json`, import.meta.dir)
  const [published, full, wrappers] = await Promise.all([
    json(schemas('postSubmissionPublishedApplication')),
    json(schemas('postSubmissionApplication')),
    json(join(import.meta.dir, '../../generated/wrappers.json'))
  ])
  return { published, full, wrappers }
}
