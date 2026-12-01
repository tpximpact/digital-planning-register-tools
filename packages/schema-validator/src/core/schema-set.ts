import Ajv, { type ValidateFunction } from 'ajv'
import addFormats from 'ajv-formats'
import type { Target } from './types'

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON Schema is untyped JSON */
export type JsonSchema = Record<string, any>

/** The raw upstream JSON Schemas, however they were loaded (fetch in the browser, file in Bun) */
export interface RawSchemas {
  published: JsonSchema
  full: JsonSchema
  wrappers: JsonSchema
}

export const ROOT_ID: Record<Target, string> = {
  published: 'published',
  full: 'full',
  dpr: 'dpr'
}

/**
 * Everything the checker needs from the upstream schemas, compiled once.
 */
export class SchemaSet {
  readonly ajv: Ajv
  readonly roots: Record<Target, JsonSchema>
  readonly wrappers: JsonSchema
  /** schema node object -> where it lives, so Ajv errors can be traced back to branches */
  private readonly where = new WeakMap<object, { root: string; pointer: string }>()
  /** applicationType -> definition name, per target */
  readonly typeToDefinition: Record<Target, Map<string, string>>
  private readonly cache = new Map<string, ValidateFunction>()
  private dpr: JsonSchema | undefined

  constructor(raw: RawSchemas) {
    this.ajv = new Ajv({
      allErrors: true,
      verbose: true,
      strict: false,
      validateSchema: false
    })
    addFormats(this.ajv)

    const published = this.prepare(raw.published, ROOT_ID.published)
    const full = this.prepare(raw.full, ROOT_ID.full)
    // The DPR root is derived from the published one on first use
    const dprRoot = () => this.dprRoot()
    this.roots = {
      published,
      full,
      get dpr() {
        return dprRoot()
      }
    }
    this.wrappers = this.prepare(raw.wrappers, 'wrappers')
    for (const root of [published, full, this.wrappers]) {
      this.ajv.addSchema(root)
    }

    const publishedTypes = this.discriminate(published)
    this.typeToDefinition = {
      published: publishedTypes,
      full: this.discriminate(full),
      dpr: publishedTypes
    }
  }

  /**
   * "DPR minimum": PostSubmissionPublished with a reduced submission, i.e.
   *   submission: { data: { applicant, property: { address, boundary }, proposal } }
   * where applicant / proposal / property come from the matching PrototypeApplication
   * branch. Extra fields inside the submission are allowed.
   */
  private dprRoot(): JsonSchema {
    if (this.dpr) return this.dpr
    const published = this.roots.published
    const defs: Record<string, JsonSchema> = published.definitions ?? {}
    const resolve = (node: unknown): JsonSchema | undefined => {
      let cur: unknown = node
      for (let i = 0; i < 20; i++) {
        if (!cur || typeof cur !== 'object') return undefined
        const name = refName((cur as JsonSchema).$ref)
        if (!name) return cur as JsonSchema
        cur = defs[name]
      }
      return undefined
    }
    const leaves = (node: unknown): JsonSchema[] => {
      const n = resolve(node)
      if (!n) return []
      const alts: unknown = n.anyOf ?? n.oneOf
      return Array.isArray(alts) ? alts.flatMap(leaves) : [n]
    }
    const pick = (key: string, nodes: JsonSchema[]): JsonSchema | undefined => {
      const found = new Map<string, JsonSchema>()
      for (const n of nodes) {
        const v: unknown = n.properties?.[key]
        if (v && typeof v === 'object') found.set(JSON.stringify(v), v)
      }
      const all = [...found.values()]
      return all.length <= 1 ? all[0] : { anyOf: all }
    }
    const reduced = (def: JsonSchema): JsonSchema | undefined => {
      const type: unknown = def.properties?.applicationType?.const
      const branch = leaves(def.properties?.submission).find((b) => b.properties?.applicationType?.const === type)
      const data = resolve(branch?.properties?.data)
      const applicant: unknown = data?.properties?.applicant
      const proposal: unknown = data?.properties?.proposal
      const propertyLeaves = leaves(data?.properties?.property)
      const address = pick('address', propertyLeaves)
      const boundary = pick('boundary', propertyLeaves)
      if (!applicant || !proposal || !address || !boundary) return undefined
      const required = ['address', 'boundary'].filter((k) =>
        propertyLeaves.every((l) => Array.isArray(l.required) && l.required.includes(k))
      )
      return {
        type: 'object',
        additionalProperties: true,
        required: ['data'],
        properties: {
          data: {
            type: 'object',
            additionalProperties: true,
            required: ['applicant', 'property', 'proposal'],
            properties: {
              applicant,
              property: { type: 'object', additionalProperties: true, required, properties: { address, boundary } },
              proposal
            }
          }
        }
      }
    }
    const definitions: Record<string, JsonSchema> = { ...defs }
    for (const name of this.typeToDefinition.published.values()) {
      const def = defs[name]
      const submission = def && reduced(def)
      if (def && submission) definitions[name] = { ...def, properties: { ...def.properties, submission } }
    }
    // prepare() deep-copies (so shared nodes become separate) and records where each node lives
    const root = this.prepare({ ...published, definitions }, ROOT_ID.dpr)
    this.ajv.addSchema(root)
    this.dpr = root
    return root
  }

  /**
   * Copy a root, give it a unique $id, drop the nested `$id: "#Foo"` anchors
   * (the generator reuses some, which Ajv rejects) and record where every node lives.
   */
  private prepare(schema: JsonSchema, id: string): JsonSchema {
    const walk = (node: any, pointer: string): any => {
      if (Array.isArray(node)) return node.map((n, i) => walk(n, `${pointer}/${i}`))
      if (!node || typeof node !== 'object') return node
      const copy: JsonSchema = {}
      for (const [k, v] of Object.entries(node)) {
        if (k === '$id' && pointer !== '') continue
        copy[k] = walk(v, `${pointer}/${escapePointer(k)}`)
      }
      this.where.set(copy, { root: id, pointer })
      return copy
    }
    const root = walk(schema, '')
    root.$id = id
    return root
  }

  private discriminate(root: JsonSchema): Map<string, string> {
    const map = new Map<string, string>()
    for (const branch of root.anyOf ?? []) {
      const name = refName(branch.$ref)
      const type = name && root.definitions[name]?.properties?.applicationType?.const
      if (name && typeof type === 'string') map.set(type, name)
    }
    return map
  }

  /** Validator for a definition or any pointer inside a root, e.g. ('published', '/definitions/Foo') */
  validator(root: string, pointer: string): ValidateFunction {
    const key = `${root}#${pointer}`
    let fn = this.cache.get(key)
    if (!fn) {
      if (root === ROOT_ID.dpr) this.dprRoot()
      const encoded = pointer
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/')
      fn = this.ajv.getSchema(`${root}#${encoded}`)
      if (!fn) throw new Error(`No schema at ${key}`)
      this.cache.set(key, fn)
    }
    return fn
  }

  definitionValidator(target: Target, name: string): ValidateFunction {
    return this.validator(ROOT_ID[target], `/definitions/${name}`)
  }

  /** Where a schema node (an Ajv error's parentSchema) lives */
  locate(node: unknown): { root: string; pointer: string } | undefined {
    return node && typeof node === 'object' ? this.where.get(node) : undefined
  }

  /** A root schema by id ('published', 'full', 'dpr' or 'wrappers') */
  rootSchema(root: string): JsonSchema | undefined {
    if (root === 'wrappers') return this.wrappers
    return root === 'published' || root === 'full' || root === 'dpr' ? this.roots[root] : undefined
  }

  /** The schema node at a pointer inside a root */
  nodeAt(root: string, pointer: string): JsonSchema | undefined {
    let cur: any = this.rootSchema(root)
    if (pointer === '') return cur
    for (const seg of pointer.slice(1).split('/').map(unescapePointer)) {
      if (!cur || typeof cur !== 'object') return undefined
      cur = cur[seg]
    }
    return cur && typeof cur === 'object' ? cur : undefined
  }

  definition(target: Target, name: string): JsonSchema | undefined {
    return this.roots[target].definitions?.[name]
  }

  /** The allowed values of an enum-like definition (anyOf of consts) */
  enumValues(target: Target, name: string): string[] {
    const def = this.definition(target, name)
    const values: string[] = []
    for (const b of def?.anyOf ?? def?.oneOf ?? []) if (typeof b.const === 'string') values.push(b.const)
    for (const v of def?.enum ?? []) if (typeof v === 'string') values.push(v)
    return values
  }

  applicationTypes(target: Target): string[] {
    return [...this.typeToDefinition[target].keys()]
  }
}

export const escapePointer = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1')
export const unescapePointer = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~')

const refName = (ref: unknown) =>
  typeof ref === 'string' && ref.startsWith('#/definitions/')
    ? decodeURIComponent(ref.slice('#/definitions/'.length))
    : undefined

let shared: Promise<SchemaSet> | undefined
/** Build (once) from a loader; the loader differs between browser and Bun */
export const getSchemaSet = (load: () => Promise<RawSchemas>) =>
  (shared ??= load().then((raw) => new SchemaSet(raw)))
