import { describe, expect, it } from 'bun:test'
import { dirname, join } from 'node:path'

/**
 * Regression: in the browser this failed with "Maximum call stack size exceeded".
 * The flow needs ~330 KB of stack; Chrome's main thread allows ~1 MB, but Web Workers
 * get far less, so validation must stay on the main thread. This runs the real flow
 * under V8 (node) with 600 KB, well under the browser main thread, to keep that margin.
 */
describe('stack use', () => {
  it('validates within a browser-sized stack', async () => {
    const root = join(import.meta.dir, '../../..')
    // Inside the package (dist is git- and lint-ignored) so node can resolve jsonc-parser from node_modules
    const out = join(root, 'dist/.stack-check/stack-check.mjs')
    const build = Bun.spawnSync(['bun', 'build', join(root, 'scripts/stack-check.ts'), '--target', 'node', '--external', 'jsonc-parser', '--outfile', out], { cwd: root })
    expect(build.exitCode).toBe(0)
    const pkgDir = dirname(Bun.resolveSync('digital-planning-data-schemas/package.json', import.meta.dir))
    const run = Bun.spawnSync(['node', '--stack-size=600', out, pkgDir, join(root, 'src/generated/wrappers.json')], { cwd: root })
    const output = run.stdout.toString() + run.stderr.toString()
    expect(output).toContain('stack-check ok')
    expect(run.exitCode).toBe(0)
  }, 120000)
})
