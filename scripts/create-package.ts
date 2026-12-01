#!/usr/bin/env bun
/**
 * create-package.ts - Scaffold a new workspace package that follows the monorepo conventions
 *
 * Usage:
 *   bun run create <name> [--type library|server|web] [--dir packages|apps|handlers|converters|playground]
 *                         [--description "..."] [--dry-run] [--yes]
 *
 * Any option that isn't passed is asked for interactively (when run in a terminal).
 *
 * Examples:
 *   bun run create schema-validator --type web --dir packages --description "Validates JSON against ODP schemas"
 *   bun run create idox --type server --dir handlers        # -> handlers/idox, @dpr/handler-idox, ENV_HANDLER_IDOX
 *   bun run create date-utils --type library --dry-run      # print what would be written, change nothing
 *
 * Conventions captured here (see README "Creating new packages"):
 * - Package name is `@dpr/<name>`. In handlers/ and converters/ the folder is `<name>` and the
 *   package is `@dpr/handler-<name>` / `@dpr/converter-<name>`.
 * - `version: 0.0.0`, `private: true`, `type: module`, entry point `src/index.ts` (no build step
 *   needed for workspace consumers).
 * - Required scripts: typecheck, typeconfig, lint, format, test, test:unit, coverage, clean
 *   (+ dev/build/start/serve for servers and web apps).
 * - Shared deps come from the root catalog (`catalog:`), never pinned per package.
 * - tsconfig extends `@dpr/dev-config/typescript/base.json` (library, server) or `dom.json` (web);
 *   servers also get a `tsconfig.build.json` that extends `build.json` for `build:types`.
 * - Servers and web apps get a port in `packages/config/env/index.ts` (`ports` map, keyed
 *   `<dir>-<folder>`) and an `ENV_<NAME>` export, read via `import { ENV_<NAME> } from '@dpr/config'`.
 *   Servers also get a `sample.env` listing the variables they read.
 * - Every package starts with a passing test, because `bun test` fails when no tests are found.
 * - The new package is added to the root `workspaces.catalog` as `workspace:*` so others can
 *   depend on it with `"@dpr/<name>": "catalog:"`.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'

type PackageType = 'library' | 'server' | 'web'
type Dir = 'packages' | 'apps' | 'handlers' | 'converters' | 'playground'

const TYPES: Record<PackageType, string> = {
  library: 'Shared TypeScript code imported by other packages (no server, no build)',
  server: 'An Elysia HTTP server / plugin with a port, env config and compiled build',
  web: 'A static Vite + React site (e.g. for GitHub Pages)'
}
const DIRS: Record<Dir, string> = {
  packages: 'Shared libraries used across applications',
  apps: 'Applications, client and server',
  handlers: 'Handlers for incoming requests and responses (package named handler-<name>)',
  converters: 'Converters from other payloads into ODP format (package named converter-<name>)',
  playground: 'Experiments - not included in `bun run <script>` across the repo'
}
const DEFAULT_DIR: Record<PackageType, Dir> = {
  library: 'packages',
  server: 'apps',
  web: 'apps'
}
// First port tried for each type; the next free one in the ports map is used
const BASE_PORT: Record<'server' | 'web', number> = { server: 4000, web: 3001 }

const ROOT = process.cwd()
const CONFIG_ENV_PATH = 'packages/config/env/index.ts'

// -----------------------------------------------------------------------------
// Args
// -----------------------------------------------------------------------------

interface Options {
  folder: string
  type: PackageType
  dir: Dir
  description: string
  dryRun: boolean
}

const fail = (message: string): never => {
  console.error(`\x1b[31mError:\x1b[0m ${message}`)
  process.exit(1)
}

const parseArgs = (argv: string[]) => {
  const flags: Record<string, string | true> = {}
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split('=', 2) as [string, string?]
      const next = argv[i + 1]
      if (inline !== undefined) flags[key] = inline
      else if (next !== undefined && !next.startsWith('--')) flags[key] = argv[++i]!
      else flags[key] = true
    } else positional.push(arg)
  }
  return { flags, positional }
}

const isKebab = (s: string) => /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(s)

const ask = async (
  rl: ReturnType<typeof createInterface> | undefined,
  question: string,
  fallback?: string
): Promise<string> => {
  if (!rl) {
    if (fallback !== undefined) return fallback
    return fail(`Missing value for "${question}" (not running in a terminal, pass it as a flag)`)
  }
  const answer = (await rl.question(`${question}${fallback ? ` (${fallback})` : ''}: `)).trim()
  return answer || fallback || ''
}

const choose = async <T extends string>(
  rl: ReturnType<typeof createInterface> | undefined,
  label: string,
  choices: Record<T, string>,
  fallback: T
): Promise<T> => {
  const keys = Object.keys(choices) as T[]
  if (rl) {
    console.log(`\n${label}:`)
    keys.forEach((k, i) => console.log(`  ${i + 1}. ${k.padEnd(10)} ${choices[k]}`))
  }
  const answer = await ask(rl, `Choose 1-${keys.length} or name`, fallback)
  const picked = keys[Number(answer) - 1] ?? (keys.includes(answer as T) ? (answer as T) : undefined)
  return picked ?? fail(`"${answer}" is not one of: ${keys.join(', ')}`)
}

const getOptions = async (): Promise<Options> => {
  const { flags, positional } = parseArgs(process.argv.slice(2))
  if (flags.help || flags.h) {
    console.log(
      'Usage: bun run create <name> [--type library|server|web] [--dir packages|apps|handlers|converters|playground] [--description "..."] [--dry-run] [--yes]'
    )
    process.exit(0)
  }
  const interactive = process.stdin.isTTY && !flags.yes
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined

  try {
    const folder = positional[0] ?? (await ask(rl, 'Package folder name (kebab-case)'))
    if (!isKebab(folder)) fail(`"${folder}" must be kebab-case, e.g. schema-validator`)

    const type = (flags.type as PackageType) ?? (await choose(rl, 'Package type', TYPES, 'library'))
    if (!(type in TYPES)) fail(`--type must be one of: ${Object.keys(TYPES).join(', ')}`)

    const dir = (flags.dir as Dir) ?? (await choose(rl, 'Where should it live', DIRS, DEFAULT_DIR[type]))
    if (!(dir in DIRS)) fail(`--dir must be one of: ${Object.keys(DIRS).join(', ')}`)

    const description =
      typeof flags.description === 'string'
        ? flags.description
        : await ask(rl, '\nOne line description', 'TODO: describe this package')

    return { folder, type, dir, description, dryRun: Boolean(flags['dry-run']) }
  } finally {
    rl?.close()
  }
}

// -----------------------------------------------------------------------------
// Naming
// -----------------------------------------------------------------------------

const packageSlug = (dir: Dir, folder: string) =>
  dir === 'handlers' ? `handler-${folder}` : dir === 'converters' ? `converter-${folder}` : folder

const envConstName = (slug: string) => `ENV_${slug.replace(/-/g, '_').toUpperCase()}`

// -----------------------------------------------------------------------------
// Templates
// -----------------------------------------------------------------------------

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

const COMMON_SCRIPTS = {
  typecheck: 'tsc --noEmit',
  typeconfig: 'tsc --showConfig',
  lint: 'eslint .',
  format: 'eslint . --fix',
  test: 'bun run test:unit && bun run coverage',
  'test:unit': 'bun test',
  coverage: 'bun test --coverage'
}

const COMMON_DEV_DEPS = {
  '@dpr/dev-config': 'catalog:',
  '@types/bun': 'catalog:',
  typescript: 'catalog:'
}

interface Ctx extends Options {
  slug: string
  name: string
  path: string
  envName?: string
  portKey?: string
  port?: number
}

const packageJson = (c: Ctx) => {
  const base = {
    name: c.name,
    description: c.description,
    version: '0.0.0',
    private: true,
    type: 'module'
  }
  switch (c.type) {
    case 'library':
      return {
        ...base,
        main: 'src/index.ts',
        scripts: { ...COMMON_SCRIPTS, clean: 'rm -rf coverage' },
        dependencies: {},
        devDependencies: COMMON_DEV_DEPS
      }
    case 'server':
      return {
        ...base,
        main: 'src/index.ts',
        scripts: {
          ...COMMON_SCRIPTS,
          dev: 'bun run --watch src/server.ts',
          build: 'bun run build:types && bun run build:server',
          'build:server':
            'bun build --compile --minify-whitespace --minify-syntax --target bun --outfile server ./src/server.ts',
          'build:types': 'tsc --project tsconfig.build.json',
          start: 'NODE_ENV=production ./server',
          serve: 'bun run build && bun run start',
          clean: 'rm -rf server dist coverage logs .*.bun-build'
        },
        dependencies: { '@dpr/config': 'catalog:', elysia: 'catalog:' },
        devDependencies: COMMON_DEV_DEPS
      }
    case 'web':
      return {
        ...base,
        scripts: {
          ...COMMON_SCRIPTS,
          // --bun runs vite under bun so it can load @dpr/config (extension-less TS imports)
          dev: 'bun --bun vite',
          build: 'bun --bun vite build',
          preview: 'bun --bun vite preview',
          clean: 'rm -rf dist coverage'
        },
        dependencies: { react: 'catalog:', 'react-dom': 'catalog:' },
        devDependencies: {
          ...COMMON_DEV_DEPS,
          '@dpr/config': 'catalog:',
          '@types/react': 'catalog:',
          '@types/react-dom': 'catalog:',
          '@vitejs/plugin-react': '^5.0.0',
          vite: 'catalog:'
        }
      }
  }
}

const tsconfig = (c: Ctx) =>
  c.type === 'web'
    ? json({
        extends: '@dpr/dev-config/typescript/dom.json',
        compilerOptions: { module: 'Preserve', types: ['vite/client', 'bun'] },
        include: ['src', 'vite.config.ts'],
        exclude: ['node_modules', 'dist']
      })
    : json({
        extends: '@dpr/dev-config/typescript/base.json',
        include: ['src'],
        exclude: ['node_modules', 'dist']
      })

const readme = (c: Ctx) => {
  const scripts = Object.keys(packageJson(c).scripts)
  return `# ${c.name}

${c.description}

## Usage

\`\`\`sh
bun workspace ${c.name} bun run <script>
\`\`\`

Available scripts: ${scripts.map((s) => `\`${s}\``).join(', ')}.
${
  c.envName
    ? `
## Configuration

Configuration lives in [\`${CONFIG_ENV_PATH}\`](../../${CONFIG_ENV_PATH}) as \`${c.envName}\`.
Default port: \`${c.port}\` (override with \`PORT\`).
${c.type === 'server' ? 'Copy `sample.env` to `.env` for local overrides.\n' : ''}`
    : ''
}`
}

const libraryFiles = (c: Ctx): Record<string, string> => ({
  'src/index.ts': `/**
 * ${c.name}
 * ${c.description}
 */
export const hello = (name: string) => \`Hello \${name}\`
`,
  'src/index.test.ts': `import { describe, expect, it } from 'bun:test'
import { hello } from './index'

describe('${c.name}', () => {
  it('works', () => {
    expect(hello('world')).toBe('Hello world')
  })
})
`
})

const serverFiles = (c: Ctx): Record<string, string> => ({
  'src/index.ts': `import Elysia from 'elysia'

/**
 * ${c.name}
 * ${c.description}
 */
export const app = () =>
  new Elysia({ name: '${c.name}' }).get('/health', () => ({ status: 'ok' }))
`,
  'src/server.ts': `import Elysia from 'elysia'
import { ${c.envName} as ENV } from '@dpr/config'
import { app } from '.'

// Listen on the port only, like apps/api and handlers/bops: HOSTNAME is usually set by the shell
// or Docker to the machine name, so passing ENV.HOSTNAME can bind to the wrong interface
new Elysia().use(app()).listen(ENV.PORT, () => {
  console.log(
    \`${c.name} is running in \${ENV.ENVIRONMENT} mode at http://localhost:\${ENV.PORT}\`
  )
})
`,
  'src/index.test.ts': `import { describe, expect, it } from 'bun:test'
import { app } from './index'

describe('${c.name}', () => {
  it('responds to /health', async () => {
    const response = await app().handle(new Request('http://localhost/health'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })
})
`,
  'tsconfig.build.json': json({
    extends: '@dpr/dev-config/typescript/build.json',
    compilerOptions: { outDir: 'dist/types' },
    include: ['src'],
    exclude: ['node_modules', 'dist', 'src/**/*.test.*']
  }),
  'sample.env': 'PORT=\nDEBUG=\n'
})

const webFiles = (c: Ctx): Record<string, string> => ({
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${c.name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./src/main.tsx"></script>
  </body>
</html>
`,
  'vite.config.ts': `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { ${c.envName} as ENV } from '@dpr/config'

// Relative base so the build works on any sub-path (e.g. GitHub Pages /<repo>/)
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: ENV.PORT },
  preview: { port: ENV.PORT },
  build: { outDir: 'dist', sourcemap: true }
})
`,
  'src/main.tsx': `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element in index.html')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`,
  'src/App.tsx': `export const App = () => (
  <main>
    <h1>${c.name}</h1>
    <p>${c.description}</p>
  </main>
)
`,
  'src/App.test.tsx': `import { describe, expect, it } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { App } from './App'

describe('App', () => {
  it('renders', () => {
    expect(renderToString(<App />)).toContain('${c.name}')
  })
})
`
})

// -----------------------------------------------------------------------------
// Edits to shared files
// -----------------------------------------------------------------------------

const PORTS_RE = /const ports = \{([\s\S]*?)\n\}/

const allocatePort = (configSource: string, key: string, type: 'server' | 'web') => {
  const match = configSource.match(PORTS_RE) ?? fail(`Couldn't find "const ports = {...}" in ${CONFIG_ENV_PATH}`)
  const entries = [...match[1]!.matchAll(/'([^']+)':\s*(\d+)/g)].map(([, k, p]) => [k!, Number(p)] as const)
  if (entries.some(([k]) => k === key)) fail(`Port key '${key}' already exists in ${CONFIG_ENV_PATH}`)
  const used = new Set(entries.map(([, p]) => p))
  let port = BASE_PORT[type]
  while (used.has(port)) port++
  return port
}

const updateConfigEnv = (source: string, c: Ctx) => {
  if (new RegExp(`export const ${c.envName}\\b`).test(source)) fail(`${c.envName} already exists in ${CONFIG_ENV_PATH}`)
  const withPort = source.replace(
    PORTS_RE,
    (_, body: string) => `const ports = {${body.replace(/,?\s*$/, '')},\n  '${c.portKey}': ${c.port}\n}`
  )
  return (
    withPort.trimEnd() +
    `

// ${c.path} - ${c.name}

export const ${c.envName} = {
  ENVIRONMENT,
  DEBUG,
  PORT: PORT(ports['${c.portKey}']),
  HOSTNAME
}
`
  )
}

const updateRootPackageJson = (source: string, c: Ctx) => {
  const pkg = JSON.parse(source)
  const catalog = pkg.workspaces?.catalog ?? fail('Root package.json has no workspaces.catalog')
  catalog[c.name] = 'workspace:*'
  return json(pkg)
}

const existingPackageNames = async () => {
  const names = new Set<string>()
  for (const dir of Object.keys(DIRS)) {
    if (!existsSync(dir)) continue
    for (const folder of await readdir(dir)) {
      const file = join(dir, folder, 'package.json')
      if (existsSync(file)) names.add(JSON.parse(await readFile(file, 'utf8')).name)
    }
  }
  return names
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

const rootPkgSource = await readFile(join(ROOT, 'package.json'), 'utf8').catch(() => '')
if (!rootPkgSource || JSON.parse(rootPkgSource).name !== 'dpr-backend') {
  fail('Run this from the root of the dpr-backend monorepo')
}

const options = await getOptions()
const slug = packageSlug(options.dir, options.folder)
const ctx: Ctx = {
  ...options,
  slug,
  name: `@dpr/${slug}`,
  path: `${options.dir}/${options.folder}`
}

if (existsSync(ctx.path)) fail(`${ctx.path} already exists`)
if ((await existingPackageNames()).has(ctx.name)) fail(`A package called ${ctx.name} already exists`)

const writes: Record<string, string> = {}
let configSource = await readFile(CONFIG_ENV_PATH, 'utf8')

if (ctx.type !== 'library') {
  ctx.envName = envConstName(slug)
  ctx.portKey = `${options.dir}-${options.folder}`
  ctx.port = allocatePort(configSource, ctx.portKey, ctx.type)
  writes[CONFIG_ENV_PATH] = updateConfigEnv(configSource, ctx)
}

const files = {
  'package.json': json(packageJson(ctx)),
  'tsconfig.json': tsconfig(ctx),
  'README.md': readme(ctx),
  ...{ library: libraryFiles, server: serverFiles, web: webFiles }[ctx.type](ctx)
}
for (const [file, content] of Object.entries(files)) writes[join(ctx.path, file)] = content
writes['package.json'] = updateRootPackageJson(rootPkgSource, ctx)

const label = options.dryRun ? '\x1b[33m[dry run]\x1b[0m would write' : '\x1b[32mwrote\x1b[0m'
for (const [file, content] of Object.entries(writes)) {
  if (!options.dryRun) {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  const edited = file === 'package.json' || file === CONFIG_ENV_PATH
  console.log(`${label} ${file}${edited ? ' (edited)' : ''}`)
}

console.log(`
\x1b[1m${ctx.name}\x1b[0m (${ctx.type}) ${options.dryRun ? 'would be created' : 'created'} in ${ctx.path}
${ctx.port ? `  port ${ctx.port} -> ${ctx.envName} in ${CONFIG_ENV_PATH}\n` : ''}
Next steps:
  1. bun install
  2. bun workspace ${ctx.name} bun run test
  3. Add ${ctx.name} to the "${options.dir}" list in the root README.md
  4. Other packages can now depend on it with "${ctx.name}": "catalog:"
`)
