/**
 * Merge overlay/openapi-statutory.json (the statutory endpoints) into ODP's
 * openapi.json and openapi.yaml in the clone. Run by `apply`.
 *
 *   bun tools/openapi-merge.ts           merge
 *   bun tools/openapi-merge.ts --check   fail unless both files hold the
 *                                        fragment and its record schemas
 *                                        match the built data specification
 *
 * ODP's openapi.json is exactly JSON.stringify of the document (one line), and
 * openapi.yaml is exactly YAML.stringify of it with the `yaml` package. The
 * fragment's paths are added after ODP's paths and its component schemas after
 * ODP's schemas, as text written the same way, so the only change is the added
 * entries (rewriting the whole 57 MB YAML would need too much memory). The
 * merge refuses to run if ODP's layout or YAML style changes, or if ODP
 * already has any of the entries.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { FRAGMENT, requireWork, WORK } from './lib'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any

requireWork()
// ODP's own yaml (a devDependency added by odp-edits.patch), so the output
// matches how its openapi.yaml was written
const YAML = createRequire(join(WORK, 'package.json'))('yaml')

const JSON_FILE = join(WORK, 'openapi.json')
const YAML_FILE = join(WORK, 'openapi.yaml')
const fragment: Json = JSON.parse(readFileSync(FRAGMENT, 'utf8'))

const pathKeys = Object.keys(fragment.paths)
const schemaKeys = Object.keys(fragment.components.schemas)

const fail = (message: string) => {
  console.error(message)
  process.exit(1)
}

/** YAML for some entries of a mapping nested under `parents`, without the parents */
const yamlEntries = (parents: string[], entries: Json) => {
  let value = entries
  for (const key of [...parents].reverse()) value = { [key]: value }
  return YAML.stringify(value).split('\n').slice(parents.length).join('\n')
}
const yamlPaths = yamlEntries(['paths'], fragment.paths)
const yamlSchemas = yamlEntries(['components', 'schemas'], fragment.components.schemas)
const jsonEntries = (entries: Json) => JSON.stringify(entries).slice(1, -1)

const COMPONENTS_JSON = ',"components":{"schemas":{'
const COMPONENTS_YAML = '\ncomponents:\n  schemas:\n'

const jsonText = readFileSync(JSON_FILE, 'utf8')
const yamlText = readFileSync(YAML_FILE, 'utf8')
const doc: Json = JSON.parse(jsonText)

if (process.argv.includes('--check')) {
  for (const key of pathKeys) {
    if (JSON.stringify(doc.paths[key]) !== JSON.stringify(fragment.paths[key])) {
      fail(`openapi.json does not hold ${key}. Run \`bun run apply\`.`)
    }
  }
  for (const key of schemaKeys) {
    if (
      JSON.stringify(doc.components.schemas[key]) !==
      JSON.stringify(fragment.components.schemas[key])
    ) {
      fail(`openapi.json does not hold component ${key}. Run \`bun run apply\`.`)
    }
  }
  if (!yamlText.includes(`${yamlPaths}${COMPONENTS_YAML.slice(1)}`) || !yamlText.endsWith(yamlSchemas)) {
    fail('openapi.yaml does not hold the statutory fragment. Run `bun run apply`.')
  }
  // Each dataset record must list exactly the fields of its type in the built
  // data specification, so the contract follows the imported specification
  const spec = JSON.parse(
    readFileSync(
      join(WORK, 'schemas', 'planningApplicationDataSpecification.json'),
      'utf8'
    )
  )
  const prefix = 'planningApplicationDataSpecification.'
  const problems: string[] = []
  let count = 0
  for (const [name, schema] of Object.entries<Json>(fragment.components.schemas)) {
    if (!name.startsWith(prefix)) continue
    count++
    const type = name.slice(prefix.length)
    const definition = spec.definitions?.[type]
    if (!definition) {
      problems.push(`${type} is not in schemas/planningApplicationDataSpecification.json`)
      continue
    }
    const ours = Object.keys(schema.properties).sort()
    const theirs = Object.keys(definition.properties).sort()
    const extra = ours.filter((f) => !theirs.includes(f))
    const missing = theirs.filter((f) => !ours.includes(f))
    if (extra.length) problems.push(`${type}: not in the specification: ${extra.join(', ')}`)
    if (missing.length) problems.push(`${type}: missing from the fragment: ${missing.join(', ')}`)
  }
  if (count === 0) problems.push('The fragment has no dataset record components')
  if (problems.length) {
    fail(
      `The statutory record schemas do not match the data specification:\n  ${problems.join('\n  ')}\n` +
        'Regenerate apps/api/schema.json and run `bun run openapi-fragment`.'
    )
  }
  console.log(`openapi.json and openapi.yaml hold the statutory fragment; ${count} record schemas match the specification`)
  process.exit(0)
}

// Both files are written from the same document: its last two keys are paths
// and components, and components holds only schemas, so the new paths go at the
// end of paths and the new schemas at the end of the file
const keys = Object.keys(doc)
if (
  keys.slice(-2).join() !== 'paths,components' ||
  Object.keys(doc.components).join() !== 'schemas' ||
  jsonText.indexOf(COMPONENTS_JSON) !== jsonText.lastIndexOf(COMPONENTS_JSON) ||
  !jsonText.endsWith('}}}') ||
  yamlText.indexOf(COMPONENTS_YAML) !== yamlText.lastIndexOf(COMPONENTS_YAML)
) {
  fail("ODP's openapi.json no longer ends with paths, then components with only schemas. Update tools/openapi-merge.ts.")
}
const existing = [
  ...pathKeys.filter((key) => key in doc.paths),
  ...schemaKeys.filter((key) => key in doc.components.schemas)
]
if (existing.length) {
  fail(`ODP already has ${existing.join(', ')}. Remove them from the fragment or update tools/openapi-merge.ts.`)
}
// The YAML must be what the yaml package writes, or the inserted text would
// not match the rest. Checking the paths section is enough to show that
const pathsStart = yamlText.indexOf('\npaths:\n') + 1
const pathsEnd = yamlText.indexOf(COMPONENTS_YAML) + 1
if (yamlText.slice(pathsStart, pathsEnd) !== YAML.stringify({ paths: doc.paths })) {
  fail("ODP's openapi.yaml is not written by YAML.stringify any more. Update tools/openapi-merge.ts.")
}

const at = jsonText.indexOf(COMPONENTS_JSON)
const json =
  jsonText.slice(0, at - 1) +
  `,${jsonEntries(fragment.paths)}}` +
  jsonText.slice(at, -3) +
  `,${jsonEntries(fragment.components.schemas)}}}}`
const yaml = yamlText.slice(0, pathsEnd) + yamlPaths + yamlText.slice(pathsEnd) + yamlSchemas

// Same result as merging the parsed document, so the patch only adds entries
Object.assign(doc.paths, fragment.paths)
Object.assign(doc.components.schemas, fragment.components.schemas)
if (JSON.stringify(doc) !== json) fail('Merging openapi.json went wrong')

writeFileSync(JSON_FILE, json)
writeFileSync(YAML_FILE, yaml)
console.log(
  `Merged ${pathKeys.length} paths and ${schemaKeys.length} component schemas into openapi.json and openapi.yaml`
)
