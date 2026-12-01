import type { Validators } from '../core/endpoints/check'
import { loadSchemasInBrowser } from '../core/loaders/browser'
import { getSchemaSet, type SchemaSet } from '../core/schema-set'
import type { DocumentResult } from '../core/types'
import { validateDocument, validateEnvelope, validateFragment, validateValue, type DocumentOptions } from '../core/validate'

/**
 * Validation runs on the main thread, not in a Web Worker.
 *
 * The upstream schemas compile (with Ajv) into very large functions: checking one
 * application needs ~330 KB of stack. Browsers give workers much less stack than the
 * main thread (~1 MB in Chrome), so in a worker it failed with "Maximum call stack
 * size exceeded". The cost here is a short pause the first time each application
 * type is compiled.
 */
const set = (): Promise<SchemaSet> => getSchemaSet(loadSchemasInBrowser)

/** Let the browser paint ("Checking…") before blocking work */
const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const run = async <T>(fn: (s: SchemaSet) => T): Promise<T> => {
  const s = await set()
  await yieldToBrowser()
  try {
    return fn(s)
  } catch (e) {
    if (e instanceof RangeError) {
      throw new Error('This browser ran out of stack space while checking the schema. Try Chrome or Firefox, or use the CLI (bun run validate).')
    }
    throw e
  }
}

export const whenReady = () => set().then((s) => ({ types: s.applicationTypes('published').length }))

export const validateText = (text: string, opts: DocumentOptions): Promise<DocumentResult> =>
  run((s) => validateDocument(s, text, opts))

export const browserValidators: Validators = {
  document: (value, target, wrapper) => run((s) => validateValue(s, value, { target, wrapper })),
  envelope: (value, kind) => run((s) => validateEnvelope(s, value, kind)),
  fragment: (target, block, kind, data) => run((s) => validateFragment(s, target, block, kind, data)),
  enumValues: (target, name) => run((s) => s.enumValues(target, name))
}
