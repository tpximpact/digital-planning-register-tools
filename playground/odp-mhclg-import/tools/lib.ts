/**
 * Shared paths and helpers for the odp-mhclg-import tools
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dir, '..')
export const OVERLAY = join(ROOT, 'overlay')
/**
 * The ODP clone. It lives OUTSIDE this monorepo by default: ODP's
 * ts-json-schema-generator runs without a tsconfig, so TypeScript loads every
 * ancestor's @types (here @types/bun) and the build fails with TSJ 108.
 * Set $ODP_WORK to put it somewhere else.
 */
export const WORK = resolve(process.env.ODP_WORK ?? join(homedir(), '.cache', 'odp-mhclg-import', 'odp'))
/** OpenAPI fragment for the statutory endpoints, written by openapi-fragment.ts */
export const FRAGMENT = join(OVERLAY, 'openapi-statutory.json')
export const PATCH = join(ROOT, 'patches', 'odp-mhclg-import.patch')

/** ODP repository and the commit the overlay is built on */
export const ODP_REPO =
  process.env.ODP_REPO ??
  'https://github.com/theopensystemslab/digital-planning-data-schemas.git'
export const ODP_REF = readFileSync(join(ROOT, 'odp.ref'), 'utf8').trim()

/** A program and its arguments */
export type Cmd = [string, ...string[]]

// Read at each call, so callers can set variables such as GIT_INDEX_FILE
const env = () => ({ ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' })

/** Run a command, streaming its output; returns whether it succeeded */
export const run = (cmd: Cmd, cwd = WORK): boolean => {
  console.log(`\n$ ${cmd.join(' ')}  (in ${cwd})`)
  const result = spawnSync(cmd[0], cmd.slice(1), {
    cwd,
    env: env(),
    stdio: 'inherit'
  })
  return result.status === 0
}

/** Run a command and stop if it fails */
export const must = (cmd: Cmd, cwd = WORK) => {
  if (!run(cmd, cwd)) {
    console.error(`Failed: ${cmd.join(' ')}`)
    process.exit(1)
  }
}

/** Run a command and return its standard output */
export const output = (cmd: Cmd, cwd = WORK): string => {
  const result = spawnSync(cmd[0], cmd.slice(1), {
    cwd,
    env: env(),
    encoding: 'utf8',
    maxBuffer: 1024 ** 3
  })
  if (result.status !== 0) {
    console.error(result.stderr)
    process.exit(1)
  }
  return result.stdout
}

const works = (cmd: Cmd) =>
  spawnSync(cmd[0], [...cmd.slice(1), '--version'], { env: env(), cwd: ROOT })
    .status === 0

/** pnpm, from PATH, corepack or npx. ODP pins the version in packageManager */
export const PNPM: Cmd = works(['pnpm'])
  ? ['pnpm']
  : works(['corepack', 'pnpm'])
    ? ['corepack', 'pnpm']
    : ['npx', '-y', 'pnpm@10']

export const pnpm = (...args: string[]): Cmd => [...PNPM, ...args]

export const requireWork = () => {
  if (!existsSync(join(WORK, '.git'))) {
    console.error(`No ODP clone in ${WORK}. Run \`bun run setup\` first.`)
    process.exit(1)
  }
}

/** Shallow clone of one commit of a repository */
export const clone = (repo: string, ref: string, dir: string) => {
  must(['git', 'init', '-q', dir], ROOT)
  must(['git', 'fetch', '-q', '--depth', '1', repo, ref], dir)
  must(['git', 'checkout', '-q', 'FETCH_HEAD'], dir)
}
