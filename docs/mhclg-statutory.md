# MHCLG statutory data: branch overview

For anyone picking up this branch.

## Purpose

Local planning authorities (LPAs) must publish data about their planning applications on their
websites, in the format MHCLG sets out in the
[planning application data specification](https://github.com/digital-land/planning-application-data-specification)
(a working draft). The planning data platform finds and indexes these files.

Many LPAs already publish their applications as ODP (Open Digital Planning) data, because the
Digital Planning Register (DPR) reads it. The DPR only needs a minimum of that data: the
application, its address and boundary, and the proposal (the "DPR minimum"). This branch shows
that the statutory files can be produced from the same ODP data, so LPAs do not need a second
data feed. It does two things:

1. **Brings the MHCLG specification into the ODP schemas repository**, as two new schemas
   (`planningApplication` and `planningApplicationDataSpecification`), so both standards live in
   one place.
2. **Produces the statutory files** from published ODP data: a converter with an export CLI that
   an LPA can run against its own API, and DPR API endpoints that serve the same files.

## What's in this branch

| Folder | What it is |
| --- | --- |
| `packages/schema-validator` | Conformance checker for LPA APIs and ODP JSON (static site and CLI), checked against the DPR minimum or the full standard. It also has the demo LPA APIs used by the tests and the demo |
| `converters/mhclg` | `@dpr/converter-mhclg`: ODP -> MHCLG datasets, with a report of every field ODP cannot fill (gaps). Also the shared paging code and the LPA export CLI |
| `apps/api` (`src/libs/statutory`) | DPR API endpoints: `GET /api/@next/public/statutory`, `/public/statutory/{dataset}?format=csv\|json` and `/public/applications/{id}/statutory` (preview with gaps) |
| `playground/odp-mhclg-import` | Tools that clone the ODP schemas repo, add the MHCLG schemas, run ODP's own build and checks, and export the change as one patch |
| `playground/odp-mhclg-import/patches/odp-mhclg-import.patch` | The change for the ODP schemas repo (types, JSON Schemas, examples, importer, tests, README and CHANGELOG, plus small ODP tooling fixes) |
| `scripts/demo-mhclg.ts` | The one-command demo (`bun run demo:mhclg`) |

## How to run the demo

```sh
bun install
bun run demo:mhclg           # keeps the servers running until Ctrl+C
bun run demo:mhclg --once    # prints the summary and exits
bun run demo:mhclg --odp     # also builds ODP with the MHCLG schemas (clones ODP, needs Node and pnpm)
```

The demo starts a demo LPA API (three published applications built from the upstream ODP
examples) and the DPR API, with `CAMDEN_API_URL` pointing at the demo API. It then:

- calls the DPR API's statutory endpoints for `camden` and prints the datasets and record counts;
- runs the export CLI against the demo API, writing `demo-output/statutory/`;
- prints the first lines of `planning-application.csv`, whether it matches the API's CSV, and the
  MUST and SHOULD gaps;
- prints the URLs to open: the API docs, the statutory endpoints, the demo API, and how to point
  the schema validator at the demo API.

Without `--odp` it prints the command for building ODP, and a summary of the patch.

## How to apply the patch to the ODP repository

1. In `playground/odp-mhclg-import`: `bun run setup` then `bun run all` (apply, import, verify,
   export). Every step must pass.
2. Fork `theopensystemslab/digital-planning-data-schemas`. In a clone of the fork:
   `git switch -c mhclg-planning-application main`, then
   `git apply --index /path/to/patches/odp-mhclg-import.patch`.
3. Check it there: `pnpm install && pnpm build && pnpm check && pnpm lint && pnpm test`, then
   `pnpm import-planning-spec --check` (regenerates the import and fails on any difference).
4. Check the `CHANGELOG.md` entry, commit, push and open the pull request against `main`.

**Suggestion:** send the ODP tooling fixes as a small first pull request: `"types": ["node"]` in
`tsconfig.json` (`pnpm check` and `pnpm build` fail on TypeScript 6), `.npmrc` (`pnpm lint` fails
after a fresh pnpm 10 install) and the `scripts/build-json-examples.ts` fixes. They are useful on
their own and make the import pull request easier to review. See
[the playground README](../playground/odp-mhclg-import/README.md) for details.

## How an LPA produces its statutory files

The LPA runs the export CLI against its **own** published ODP API (or a folder of ODP JSON), for
example nightly, and publishes the output folder on its website:

```sh
bunx @dpr/converter-mhclg export \
  --from https://lpa.example.gov.uk/api/@next \
  --out ./statutory \
  --header "x-api-key: ..." \
  --documentation-url "https://lpa.example.gov.uk/planning/{reference}"
```

It writes one CSV per dataset (`planning-application.csv`, `site.csv`, … `--format json` for
JSON), `gaps.md`, `metadata.json` and `README.txt`. `--check` exits 1 if any MUST field is missing,
so it can run in CI. LPAs whose data the DPR already reads can instead link to the DPR API's
`/api/@next/public/statutory/{dataset}.csv`, which uses the same code and gives the same files.
Details: [converters/mhclg/README.md](../converters/mhclg/README.md).

## Known gaps and open questions

- **The specification is a draft.** The mapping is pinned to commit `fa8f323`. Fields, codelists
  and requirement levels may change.
- **Column names and value formats** (dates, WKT geometry, `;`-joined lists, references such as
  `{reference}:site`) need confirming with the planning data platform before the files are used
  as a statutory return.
- **Conditions, section 106 and appeals:** ODP has no source for `planning-condition`,
  `decision-condition` or `section-106` (they are written header only), and appeal decisions are
  not converted.
- **`documentation-url`** (MUST) has no ODP source. The CLI's `--documentation-url` template fills
  it; the API does not yet.
- **Document `replaces`** (MUST) has no source: ODP has a version number but does not name the
  document replaced.
- **`submitted-data-uri`:** we use the URL of the published (redacted) ODP application. Whether
  that is acceptable, given it is redacted and wraps the submission, needs confirming with MHCLG.
- **Submission as submitted vs as validated:** ODP does not keep both, so `validated-data-uri` has
  no source.
- `planning-performance-agreement` is always `unknown`, and nine of sixteen timeline events cannot
  be dated from ODP.

## Next steps

1. Confirm the file format, `submitted-data-uri` and how files should be published with MHCLG and
   the planning data platform.
2. Open the ODP pull requests (tooling fixes first, then the import).
3. Propose ODP fields for the gaps: conditions, section 106, a documentation (landing page) URL,
   document `replaces`, and the submission as validated.
4. Add a `documentationUrl` setting per client to the DPR API.
5. Try the export CLI with one or two LPAs against their real APIs, and add the statutory files to
   the schema validator's checks.
