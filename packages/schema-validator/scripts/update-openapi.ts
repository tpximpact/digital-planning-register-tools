/**
 * Refreshes the vendored copy of the upstream ODP openapi.json.
 *
 *   bun run update:openapi              # latest on main
 *   bun run update:openapi <ref>        # a branch, tag or commit SHA
 *   bun run update:openapi --file <path> --sha <sha> [--date <iso>]   # from a local clone (offline)
 *
 * Writes:
 *   vendor/openapi.slim.json     the same minus schema bodies (~50 KB), which the Endpoints tab bundles
 *   vendor/openapi.source.json   where it came from: repo, ref, commit SHA, commit date
 *   vendor/README.md             the same, for people
 *
 * Never run at build time: the site is built from what is committed.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { slimOpenApi } from '../src/ui/endpoints/openapi'

const REPO = 'theopensystemslab/digital-planning-data-schemas'
const FILE = 'openapi.json'
const vendor = join(import.meta.dir, '../vendor')

interface Source {
  repo: string
  /** File in the repo (not "path": a top-level JSON key named path makes Rollup run out of memory) */
  file: string
  ref: string
  sha: string
  date: string
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { file: { type: 'string' }, sha: { type: 'string' }, date: { type: 'string' } }
})

const ref = positionals[0] ?? 'main'

/** Resolve a ref to a commit via the GitHub API (unauthenticated is fine for one call) */
const commitFor = async (r: string): Promise<{ sha: string; date: string }> => {
  try {
    const headers: Record<string, string> = { accept: 'application/vnd.github+json' }
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?sha=${encodeURIComponent(r)}&path=${FILE}&per_page=1`, { headers })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const [commit] = (await res.json()) as { sha: string; commit: { committer: { date: string } } }[]
    if (!commit) throw new Error('no commits')
    return { sha: commit.sha, date: commit.commit.committer.date }
  } catch (e) {
    console.warn(`update-openapi: could not resolve ${r} to a commit (${e instanceof Error ? e.message : String(e)}); recording the ref only`)
    return { sha: r, date: new Date().toISOString() }
  }
}

const load = async (): Promise<{ text: string; source: Source }> => {
  if (values.file) {
    if (!values.sha) throw new Error('--file needs --sha (the upstream commit it came from)')
    return {
      text: readFileSync(values.file, 'utf8'),
      source: { repo: REPO, file: FILE, ref, sha: values.sha, date: values.date ?? new Date().toISOString() }
    }
  }
  // Pin the download to the resolved commit so the file and the SHA always match
  const commit = await commitFor(ref)
  const url = `https://raw.githubusercontent.com/${REPO}/${commit.sha}/${FILE}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`)
  return { text: await res.text(), source: { repo: REPO, file: FILE, ref, ...commit } }
}

const readme = (s: Source) => `# Vendored upstream files

## openapi.json

The ODP API description from
[${s.repo}](https://github.com/${s.repo}/blob/main/${s.file}), copied as is.

| | |
| --- | --- |
| Source | https://github.com/${s.repo}/blob/${s.sha}/${s.file} |
| Requested ref | \`${s.ref}\` |
| Upstream commit | \`${s.sha}\` |
| Commit date | ${s.date} |

- \`openapi.slim.json\`: the upstream document with schema bodies replaced by stubs.
  The upstream file is ~24 MB (response schemas inline whole applications), so it is
  not committed. Paths, parameters, headers and response schema names are kept; the
  Endpoints tab and the tests use this file.
- \`openapi.source.json\`: the table above, for the UI.

Do not edit these by hand. To update:

\`\`\`sh
bun run update:openapi          # latest on main
bun run update:openapi <ref>    # a branch, tag or commit SHA
\`\`\`

A test (\`src/ui/endpoints/__tests__/openapi.test.ts\`) fails if the endpoint
checker's manifest (\`src/core/endpoints/manifest.ts\`) drifts from the
\`/api/@next\` GET paths in this file.
`

const { text, source } = await load()
const doc: unknown = JSON.parse(text)
writeFileSync(join(vendor, 'openapi.slim.json'), JSON.stringify(slimOpenApi(doc), null, 2) + '\n')
writeFileSync(join(vendor, 'openapi.source.json'), JSON.stringify(source, null, 2) + '\n')
writeFileSync(join(vendor, 'README.md'), readme(source))
console.log(`update-openapi: vendored ${source.repo}@${source.sha.slice(0, 7)} (${source.ref})`)
