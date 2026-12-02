# odp-mhclg-import

Builds a pull request for the [ODP schemas repository](https://github.com/theopensystemslab/digital-planning-data-schemas) that imports MHCLG's [planning application data specification](https://github.com/digital-land/planning-application-data-specification) as two new schemas, `planningApplication` and `planningApplicationDataSpecification`. It also adds the statutory endpoints, which output that data for the planning data platform, to ODP's API contract (`openapi.json` and `openapi.yaml`) and documents them in `IMPLEMENTATION.md`.

Only our source files are kept here. The tools clone ODP, add these files, run ODP's own scripts to generate the rest, check the result with ODP's own checks, then export one patch for ODP.

## Layout

| Path | What it is |
| --- | --- |
| `odp.ref` | Pin: the ODP commit the overlay is built on (currently `v0.7.9`, `5b63f1a`, also ODP `main`) |
| `overlay/` | Our files, at their ODP paths. Copied into the clone by `apply` |
| `overlay/scripts/import-planning-spec.ts` | The importer (TypeScript, run by `pnpm import-planning-spec`) |
| `overlay/scripts/planning-spec.ref` | Pin: the MHCLG commit to import (currently `fa8f323`) |
| `overlay/tests/planningSpec.test.ts` | Checks each imported example against the root of its built JSON Schema |
| `overlay/.npmrc` | Fix so that `pnpm lint` works after a fresh install (see below) |
| `overlay/odp-edits.patch` | Small edits to existing ODP files: `package.json` (script and `yaml`), `pnpm-lock.yaml`, `scripts/build-schema.sh`, `scripts/build-json-examples.ts`, `tsconfig.json`, `CHANGELOG.md`, `IMPLEMENTATION.md` (the "Statutory publication" section) |
| `overlay/openapi-statutory.json` | OpenAPI fragment: the three statutory paths and the 14 component schemas they use. Written by `bun run openapi-fragment`, merged into ODP's `openapi.json` and `openapi.yaml` by `apply` |
| `overlay/README-section.md` | The README section, inserted before ODP's "Installation" heading |
| `tools/` | Bun scripts, below |
| `patches/odp-mhclg-import.patch` | Output: the whole change for ODP, including generated files |
| `~/.cache/odp-mhclg-import/odp` | The ODP clone, kept outside this monorepo (see below). `ODP_WORK=<dir>` puts it elsewhere |

Generated files (types, enums, typed examples, JSON examples, JSON Schemas, the test manifest) are not stored here. They only exist in the ODP clone (`~/.cache/odp-mhclg-import/odp`) and the exported patch.

## Requirements

Bun, git and Node (ODP's CI uses Node 24; Node 22 works). pnpm comes from corepack: if `corepack enable` cannot write to its default directory, use `corepack enable --install-directory ~/.local/bin pnpm` and put that directory on `PATH`. The tools fall back to `corepack pnpm`, then `npx pnpm@10`. ODP's `packageManager` field selects the pnpm version.

## Workflow

Run these from this folder. Each step needs the one before.

```shell
bun run setup     # clone ODP at odp.ref into ~/.cache/odp-mhclg-import/odp, pnpm install (--force to recreate)
bun run apply     # reset the ODP clone to odp.ref, add the overlay, pnpm install, merge the OpenAPI fragment
bun run import    # pnpm import-planning-spec, then pnpm build (JSON Schemas and JSON examples)
bun run verify    # pnpm build, check, lint, test, import-planning-spec --check and the OpenAPI check, one at a time
bun run export    # write patches/odp-mhclg-import.patch, then git apply --check it on a fresh ODP main
```

**Why the clone is outside this monorepo:** ODP's `pnpm build` runs `ts-json-schema-generator` without a tsconfig, so TypeScript loads the `@types` of every ancestor `node_modules`, including the monorepo's `@types/bun`, and fails with `TSJ - 108: Type check error`. The tools therefore default to `~/.cache/odp-mhclg-import/odp`; set `ODP_WORK=<dir>` to choose another location outside the repo.

`bun run all` runs apply, import, verify and export. `apply` discards everything in the ODP clone (`~/.cache/odp-mhclg-import/odp`) that is not in the overlay, so copy any edits made there back to `overlay/` first.

### Moving the MHCLG pin

```shell
bun run import --ref main   # or a commit or tag
bun run verify && bun run export
```

The importer records the commit in the clone's `scripts/planning-spec.ref`, and `import` copies it to `overlay/scripts/planning-spec.ref`. Other importer flags pass through: `--spec DIR` reads a local checkout without moving the pin, and `--check` regenerates into a temporary directory and fails on any difference. The same pin always produces byte-identical output.

### Moving the ODP pin

Change `odp.ref`, then `bun run setup --force` and `bun run apply`. If `odp-edits.patch` no longer applies, make the edits by hand in the ODP clone (`~/.cache/odp-mhclg-import/odp`) and regenerate it:

```shell
cd ~/.cache/odp-mhclg-import/odp
git diff -- CHANGELOG.md IMPLEMENTATION.md package.json pnpm-lock.yaml scripts/build-json-examples.ts scripts/build-schema.sh tsconfig.json > ../../overlay/odp-edits.patch
```

To change the README section, edit `overlay/README-section.md`. For other overlay files, edit them in `overlay/` and run `apply`, or edit them in the ODP clone (`~/.cache/odp-mhclg-import/odp`) and copy them back.

## Statutory endpoints in the API contract

The DPR API implements three endpoints that publish MHCLG planning application data (draft specification) from published applications (`apps/api/src/libs/statutory`, converter in `converters/mhclg`). The patch adds them to ODP's contract, so the pull request shows both the schema and the endpoints that output the statutory files:

- `GET /api/@next/public/statutory`: datasets with record counts and JSON and CSV links
- `GET /api/@next/public/statutory/{dataset}`: one dataset across all published applications, `?format=csv|json` or a `.csv`/`.json` suffix, `404` for an unknown dataset
- `GET /api/@next/public/applications/{applicationId}/statutory`: one application's `{specification, datasets, gaps, coverage}`, `404` if missing

**Fragment.** `bun run openapi-fragment [schema.json]` reads the DPR API's generated spec (default `apps/api/schema.json`, written by `bun run generate:openapi` in `apps/api`) and writes `overlay/openapi-statutory.json`. It keeps only those paths and their components, and rewrites them in the style of ODP's existing contract: `#/components/schemas/` references, no `empty200` alternative, no DPR-only `x-handler` header, header `examples`, no DPR converter names in descriptions. It adds the CSV response, the `format` default and the `404` meanings. Each dataset's record schema becomes one shared component named after its ODP type, for example `planningApplicationDataSpecification.SiteRecord`, with a description that points to the type and explains that `MUST` fields without a value are left out and reported as gaps. Rerun it when the API's statutory schemas change, then `bun run all`.

**Merge.** `tools/openapi-merge.ts` (run by `apply`) appends the fragment's paths after ODP's paths and its schemas after ODP's schemas. ODP's `openapi.json` is exactly `JSON.stringify` of the document and `openapi.yaml` exactly `YAML.stringify` with the `yaml` package, so the entries are written the same way and inserted as text. The diff only adds them, and the YAML still equals `YAML.stringify` of the JSON. The merge stops if ODP's layout or YAML style changes, or if ODP already has any of the entries. `verify` runs `openapi-merge.ts --check`: both files must hold the fragment, and each record component must list exactly the fields of its type in the built `schemas/planningApplicationDataSpecification.json`.

**Export.** `openapi.json` is one 24 MB line, so a text diff would remove and re-add all of it. `export` writes it as a binary delta (a few KB), which `git apply` handles. `openapi.yaml` shows the same change as text.

## Opening the ODP pull request

1. `bun run all` and check that every step passes.
2. Fork ODP, then in a clone of the fork: `git switch -c mhclg-planning-application main`, then `git apply --index /path/to/patches/odp-mhclg-import.patch`.
3. Optionally rerun `pnpm i && pnpm build && pnpm check && pnpm lint && pnpm test && pnpm import-planning-spec --check` there.
4. Commit, push and open the pull request against `main`. Mention the ODP fixes below, which maintainers may prefer as a separate pull request.

## What the importer produces

This replaces an earlier Python importer (`uv`, `pyyaml`, `jsonschema`) with `scripts/import-planning-spec.ts`, which runs with `ts-node` and uses `yaml` (new devDependency) and `ajv`/`ajv-formats` (already dependencies). It keeps the same flags and outputs, and formats with the prettier version and options that `gts lint` uses.

**Parity with the Python importer at `fa8f323`.** The types and enums are identical apart from two differences. Each header says `.ts` instead of `.py`. In 13 enum files, short unions are on one line, because the Python output failed `gts lint` there. The examples no longer match the Python importer, which also imported fragments (see below). `JSON.stringify` writes numbers such as `200.0` as `200`, and leaves out the final newline, as ODP's other examples do.

To match PyYAML, YAML is read as 1.1, except that `y` and `n` stay strings (for example `cardinality: n`). Duplicate keys are allowed, and the last value wins. An upstream file, `specification/field/proposed-building-details.md`, repeats `field`.

**Examples are complete applications only.** Each is a typed TS data file in `examples/<schema>/data/**`, and `pnpm build-json-examples` converts it to JSON. Each file exports one constant, typed as its schema's root type, and the test checks it against the root JSON Schema:

- `planningApplication`: whole submissions, typed `PlanningApplication`. These are `application-type/*--ex100N` and the two older-layout householder payloads (`example-hh-payload-minimal`, `householder-with-parking`), recognised by carrying the application's types. Each is wrapped as `{applicationType, data, metadata}` with placeholder metadata.
- `planningApplicationDataSpecification`: `planning-application-data/*`, typed `PlanningApplicationDataSpecification` and wrapped as `{applicationType, data, metadata}`. Upstream publishes no matching submission, so `submission` is missing.

Module, component and per-dataset examples are fragments. They are not imported, and the manifest lists each under `skipped` with the reason `fragment (not a complete application)`. At `fa8f323` that is 9 examples (8 + 1), all known invalid, and 265 skipped.

**Known invalid examples** (`valid: false` in the manifest) are exported as plain objects typed `unknown`, with a comment saying why. `pnpm check` stays green, the JSON is unchanged, and the test still expects the schema to reject each one. A single `@ts-expect-error` would be fragile: it hides only one error per file, and it fails as soon as the example becomes valid. Every complete example is currently invalid, and the comment gives extra reasons where the importer knows them.

## ODP issues found (fixed in the patch)

- At `v0.7.9`, `pnpm check` and `pnpm build`/`build-json-examples` fail. TypeScript 6 no longer loads `@types/node` by default, so `"types": ["node"]` is added to `tsconfig.json`. CI only runs `pnpm test`, so this did not show.
- After a fresh `pnpm install`, `pnpm lint` fails without saying why. gts runs `eslint` from `PATH`, and pnpm 10 no longer hoists it. `.npmrc` restores the pnpm 9 hoist patterns.
- `scripts/build-json-examples.ts` had a prettier lint error. It also did not create directories for nested examples: it logged the error and carried on. Both are fixed.
