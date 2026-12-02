/**
 * Run ODP's checks in the ODP clone and report each result. Commands run one at a
 * time, as type checking and tests need a lot of memory.
 */
import { join } from 'node:path'
import { type Cmd, pnpm, requireWork, ROOT, run } from './lib'

requireWork()
const steps: [string, Cmd][] = [
  ['build', pnpm('build')],
  ['check', pnpm('check')],
  ['lint', pnpm('lint')],
  ['test', pnpm('test')],
  ['import --check', pnpm('import-planning-spec', '--check')],
  ['openapi --check', ['bun', join(ROOT, 'tools', 'openapi-merge.ts'), '--check']]
]

const results = steps.map(([name, cmd]) => [name, run(cmd)] as const)
console.log('\nResults')
for (const [name, ok] of results) console.log(`  ${ok ? 'pass' : 'FAIL'}  ${name}`)
if (results.some(([, ok]) => !ok)) process.exit(1)
