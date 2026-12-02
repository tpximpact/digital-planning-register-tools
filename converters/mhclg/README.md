# @dpr/converter-mhclg

Converts ODP application data (PostSubmissionPublished, or PostSubmission) into **MHCLG planning
application data (draft specification)**:
[digital-land/planning-application-data-specification](https://github.com/digital-land/planning-application-data-specification)
([viewer](https://digital-land.github.io/planning-application-specification-viewer/),
[data model](https://digital-land.github.io/planning-application-specification-viewer/data-model/)).

The mapping is pinned to specification commit `fa8f32343a2d9316af0ffb5d566102a49995da2c` (upstream
`main` on 2026-11-30). The specification is a **working draft**. Conformance with the planning data
platform's collection format (column names, value formats such as dates, WKT and `;`-joined lists)
should be confirmed before the output is used as a statutory return.

It is a port of the Python translation in `playground/data-pipeline`
(`src/dpr_pipeline/national.py`, `docs/national-view.md`), with the same field mappings, updated for
the fields the specification has added since (`officer-name`, `uprns`, `usrns`,
`public-register-status`, the `planning-application-data` dataset).

## Usage

```ts
import { toStatutory, mergeStatutory, toCsv } from '@dpr/converter-mhclg'

const statutory = toStatutory(application, {
  documentationUrl: 'https://planningregister.org/{organisation}/{reference}', // optional
  submittedDataUri: 'https://…/api/@next/public/applications/ABC-123' // optional
})
statutory.datasets['planning-application'] // one array per dataset, linked by reference
statutory.gaps // fields ODP could not fill, and why
statutory.coverage.must // { total, filled, defaulted, missing }

const datasets = mergeStatutory([statutory, other]) // one table per dataset, many applications
const csv = toCsv([statutory, other], 'site') // one dataset as CSV
```

| Export | What it is |
| --- | --- |
| `toStatutory(application, opts?)` | One ODP application -> `StatutoryRecord` (`specification`, `datasets`, `gaps`, `coverage`) |
| `mergeStatutory(records)`, `countRecords(datasets)` | Join converted applications into one table per dataset |
| `toCsv(records, dataset)`, `toCsvRows(rows, dataset)` | One dataset as CSV: specification column order, lists joined with `;`, CRLF |
| `toMhclgApplicationTypes(odpType)` | ODP application type -> MHCLG `application-types` (+ `development-scale`) |
| `toWkt(geojson)` | GeoJSON -> WKT for `site.geometry` |
| `StatutoryRecordSchema`, `StatutoryDatasetsSchema`, `GapSchema` … | TypeBox schemas for the output (used by the API's OpenAPI docs) |
| `fetchAllApplications(source)`, `fetchApplication(source, id)` | Walk an ODP source's `/public/applications` pages, fetching list items that leave out the submission one by one (shared by the API and the CLI) |
| `httpSource({ apiRoot, headers?, fetch? })`, `OdpSource` | An ODP API's public endpoints as a source. The API builds its own source from the client's handler |
| `buildStatutory(applications, opts?)` | Many applications -> `{ records, datasets, counts, gaps, coverage }`, gaps and coverage combined |
| `gapsMarkdown(result)` | The gaps as the Markdown report the CLI writes to `gaps.md` |
| `DATASETS`, `SPECIFICATION`, `FIELD_SOURCES`, `UNDATEABLE_EVENTS` | The mirrored specification and the mapping, as data |

## Export CLI (for LPAs)

An LPA can produce its statutory files from its **own** published ODP API, without the DPR:

```sh
bunx @dpr/converter-mhclg export --from https://lpa.example.gov.uk/api/@next --out ./statutory
bunx @dpr/converter-mhclg export --from ./odp-json --out ./statutory --format json
```

| Option | |
| --- | --- |
| `--from` | The ODP API root (the part before `/public/applications`), or a folder of ODP application JSON (one application, a list, or an `ApiResponse` per file; other JSON is skipped) |
| `--out` | Output folder, default `./statutory` |
| `--header "name: value"` | Request header, repeatable (for example an API key) |
| `--format csv\|json` | One file per dataset, default `csv` |
| `--documentation-url <template>` | Fills `documentation-url`; `{reference}` and `{organisation}` are replaced |
| `--check` | Exit 1 if any MUST field value is missing (for CI) |

From an API it reads `/public/applications?page=N&resultsPerPage=50` until the last page, then
fetches `/public/applications/{reference}` for list items without a `submission` (the converter
needs it for the description, address and boundary). `submitted-data-uri` is the application's
URL on that API; from a folder there is none, so `planning-application-data` is empty.

It writes one file per dataset (`planning-application.csv`, `site.csv`, … all nine, header only
when empty), `gaps.md` (what could not be filled and why), `metadata.json` (source, specification
commit, generated-at, record counts, coverage) and `README.txt` (the same for people). The DPR
API's statutory endpoints use the same paging and conversion code, so their CSVs are identical
(`bun run demo:mhclg` at the repo root checks this).

Use the **published** (redacted) application for anything public. The API only ever converts the
published application.

## Output

Fields are spelled as in the specification (kebab-case). Dates are `YYYY-MM-DD` (the date part of
ODP timestamps, as the pipeline does). `geometry` is WKT. List fields (`application-types`,
`linked-applications`, `uprns`, `usrns`) are arrays in JSON and `;`-joined in CSV.

A field ODP cannot fill is **left out** (empty in CSV), never invented, and listed in `gaps`:

| `kind` | Meaning |
| --- | --- |
| `no-source` | ODP has nowhere to hold it (a field or a whole dataset) |
| `missing` | ODP can hold it, this application does not carry it |
| `unmapped` | the ODP value has no MHCLG code (e.g. `environmentalImpact.screening`) |
| `default` | filled with the codelist value for unknown / not assessed (`planning-performance-agreement: unknown`, `public-register-status: not-assessed`) |

Each gap has the field's `requirement` (MUST / SHOULD / MAY / not stated) and a `count` of records.
Fields that do not apply are not gaps: `development-scale` only applies to full and outline types,
`withdrawn-date` only to withdrawn applications.

References ODP does not have are built from the application reference so they are stable and
readable: `{reference}:site`, `{reference}:decision`, `{reference}:data`,
`{reference}:document:{fileId}`, `{reference}:event:{event}`.

## Mapping (ODP -> MHCLG)

The full table, including the reasons for every field with no source, is `src/converters/fieldSources.ts`.

### planning-application

| Field | Req. | ODP source |
| --- | --- | --- |
| reference | MUST | `data.application.reference` |
| name | SHOULD | **no source** |
| description | MUST | `submission.data.proposal.description` |
| application-types | MUST | `applicationType` via the application type mapping (below) |
| site | MUST | `{reference}:site` |
| received-date | MUST | `data.validation.receivedAt` |
| planning-authority | MUST | `local-authority:{metadata.organisation}` |
| officer-name | – | `data.caseOfficer.name` |
| development-scale | SHOULD | `major` / `minor` segment of `applicationType` (full and outline only) |
| planning-performance-agreement | MUST | **no source**, set to `unknown` (reported as `default`) |
| withdrawn-date | SHOULD | `data.application.withdrawnAt` |
| linked-applications | MUST | `submission.data.application.planningApp.reference`, `preApp.reference` (empty list if none) |
| document-url | SHOULD | file typed `applicationForm` (`redactedUrl`, else `url`) |
| documentation-url | MUST | **no source**; `documentationUrl` option |
| notes | MAY | **no source** |

### planning-application-data

Only produced when `submittedDataUri` or `validatedDataUri` is passed. The API passes the URL of the
published ODP application it converted as `submitted-data-uri`.

**Open question:** the submission data comes from the *published* submission, and ODP does not
distinguish the submission as originally received from the submission accepted through validation.
So `validated-data-uri` has no source, and whether the published ODP application is an acceptable
`submitted-data-uri` (it is redacted, and wraps the submission) needs confirming with MHCLG.

### site

| Field | Req. | ODP source |
| --- | --- | --- |
| reference | MUST | `{reference}:site` |
| name | SHOULD | **no source** |
| address-text | MUST | `submission.data.property.address.singleLine` (else `title`) |
| postcode | SHOULD | `address.postcode`, else read from the end of the address |
| uprns / usrns | SHOULD | `address.uprn` / `address.usrn` |
| geometry | MUST | `submission.data.property.boundary.site` (GeoJSON) as WKT |

### decision-notice (only when there is a decision)

| Field | Req. | ODP source |
| --- | --- | --- |
| decision | MUST | `assessment.committeeDecision`, else `planningOfficerDecision` (`granted` -> `grant`, `refused` -> `refuse`) |
| decision-date | MUST | `committeeDecisionDate`, else `planningOfficerDecisionDate` |
| organisation | MUST | `local-authority:{metadata.organisation}` |
| decision-maker | MUST | `committee` or `planning-officer`, from which decision is set |
| planning-officer-recommendation | SHOULD | `assessment.planningOfficerRecommendation` |
| document-url | SHOULD | `assessment.decisionNotice.url` |
| documentation-url | MUST | **no source**; `documentationUrl` option |
| notes | MAY | **no source** |

Appeal decisions (`data.appeal`) are not converted.

### planning-application-document (one per file)

`document-url` from `redactedUrl` (else `url`), `name` from `name`, `public-register-status` is
`publish` for published files (redacted, or with `metadata.publishedAt`), otherwise `not-assessed`.
`replaces` (MUST) has **no source**: ODP has a version number but does not name the document
replaced. `documentation-url`: `documentationUrl` option.

### planning-permission-timeline

Seven of the sixteen events can be dated from ODP (`TIMELINE_SOURCES`): `application-submitted`,
`valid-from`, `validation-completed`, `application-published`, `consultation-start`,
`consultation-end`, `consultees-contacted`. The other nine are in `UNDATEABLE_EVENTS` with the reason
(e.g. `committee-date` is not ODP's `committeeSentDate`; `invalid-from` has no date in ODP). Nothing
is emitted without a real date.

### planning-condition, decision-condition, section-106

Always empty, reported as dataset-level `no-source` gaps: ODP does not model conditions imposed on a
permission (its `conditions` are site constraints), has no decision notice record to link them to,
and has no section 106 concept.

### Coverage on the upstream ODP examples

Across the 36 PostSubmission / PostSubmissionPublished examples in `digital-planning-data-schemas`,
every MUST field is filled or reported as a gap (tested). For the published example
(`fullHouseholder-04-assessment-03-committee-determined`, converted as the API does, with `submittedDataUri`), 56 of 66 MUST fields are filled from ODP,
1 is defaulted (`planning-performance-agreement`) and 9 are missing: `documentation-url` x5 (no
landing page) and document `replaces` x4.

## Application types

`src/mappings/data/applicationTypeMapping.ts` is vendored from
`playground/data-pipeline/mappers/application_types/mapping.csv` (MHCLG -> ODP, many to one), and
reversed in `src/mappings/applicationTypes.ts`:

- exact code, then the code without `major`/`minor`, then the nearest parent
  (`pp.full.householder.retro` -> `hh`, `pp.outline.major.all` -> `outline-all` + major);
- `PREFERRED` resolves the many-to-one rows (`pp.full.minor` -> `full`, `pa.part1.classA` -> `pa-extension`, `pa.part6` -> `pa-build-agri-forest`);
- `COMBINED` gives two MHCLG types for one ODP type (`pp.full.householder.listed` -> `hh;lbc`);
- `PARENT_FALLBACK` covers parents not in the table (`pp.full` -> `full`, `pa` -> `prior-approval`);
- `NO_FIT` lists ODP types with no MHCLG type (EIA opinions, compliance confirmation, bare top-level codes).

A test checks every ODP application type maps or is in `NO_FIT`.

## Updating

When the **mapping table** changes: edit the CSV in the pipeline, then `bun run sync:mappings`
(`bun run sync:mappings --check` fails if the vendored copy is stale) and `bun run test`.

When the **specification** changes:

1. Compare `specification/planning-application-data.schema.md` and `specification/dataset/*.schema.md`
   at the new commit with `src/schemas/specification.ts` (fields, requirement levels, references,
   codelists). `playground/odp-mhclg-import` can generate TypeScript types from a commit to diff against.
2. Update `SPECIFICATION.commit`, `DATASETS`, the TypeBox schemas in `src/schemas/statutory.ts` and
   `FIELD_SOURCES` in `src/converters/fieldSources.ts`. A test fails until all three list the same fields.
3. Map any new fields in `src/converters/toStatutory.ts`, update the table above, and review the
   snapshot changes (`bun test --update-snapshots`).

## Scripts

```sh
bun workspace @dpr/converter-mhclg bun run <script>
```

`typecheck`, `typeconfig`, `lint`, `format`, `test`, `test:unit`, `coverage`, `clean`,
`sync:mappings`, `export` (the CLI, e.g. `bun run export --from … --out …`).

The CLI tests (`src/cli.test.ts`) run it against the schema-validator's demo LPA API through
`demoFetch` (no server), and against the upstream examples folder.
