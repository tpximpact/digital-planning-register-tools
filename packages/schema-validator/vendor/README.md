# Vendored upstream files

## openapi.json

The ODP API description from
[theopensystemslab/digital-planning-data-schemas](https://github.com/theopensystemslab/digital-planning-data-schemas/blob/main/openapi.json), copied as is.

| | |
| --- | --- |
| Source | https://github.com/theopensystemslab/digital-planning-data-schemas/blob/5b63f1accffce5ea325ca500558b18be4e9fe354/openapi.json |
| Requested ref | `main` |
| Upstream commit | `5b63f1accffce5ea325ca500558b18be4e9fe354` |
| Commit date | 2026-11-10T12:55:37-05:00 |

- `openapi.slim.json`: the upstream document with schema bodies replaced by stubs.
  The upstream file is ~24 MB (response schemas inline whole applications), so it is
  not committed. Paths, parameters, headers and response schema names are kept; the
  Endpoints tab and the tests use this file.
- `openapi.source.json`: the table above, for the UI.

Do not edit these by hand. To update:

```sh
bun run update:openapi          # latest on main
bun run update:openapi <ref>    # a branch, tag or commit SHA
```

A test (`src/ui/endpoints/__tests__/openapi.test.ts`) fails if the endpoint
checker's manifest (`src/core/endpoints/manifest.ts`) drifts from the
`/api/@next` GET paths in this file.
