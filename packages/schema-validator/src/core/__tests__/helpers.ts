import { readFileSync } from 'node:fs'
import { loadSchemasFromDisk } from '../loaders/bun'
import { SchemaSet } from '../schema-set'

let set: SchemaSet | undefined
export const schemaSet = async () => (set ??= new SchemaSet(await loadSchemasFromDisk()))

export const example = (path: string) =>
  JSON.parse(readFileSync(Bun.resolveSync(`digital-planning-data-schemas/examples/${path}`, import.meta.dir), 'utf8'))

export const PUBLISHED = 'postSubmissionPublishedApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'
export const FULL = 'postSubmissionApplication/planningPermission/fullHouseholder-04-assessment-03-committee-determined.json'

/** Fail the test clearly instead of using a non-null assertion */
export const must = <T>(value: T | undefined | null, what = 'value'): T => {
  if (value === undefined || value === null) throw new Error(`Expected ${what}`)
  return value
}
