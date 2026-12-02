## MHCLG planning application schemas

Two schemas are generated from MHCLG's [planning application data specification](https://github.com/digital-land/planning-application-data-specification), which is still a working draft. There is more on its data model in the [specification viewer](https://digital-land.github.io/planning-application-specification-viewer/data-model/). The existing schemas are not affected.

| Schema | Represents | Generated from | Plays the role of |
| --- | --- | --- | --- |
| `planningApplication` | An application as submitted | Submission specification | `prototypeApplication` |
| `planningApplicationDataSpecification` | Everything after submission, including decisions | Planning application data specification, plus the submission | `postSubmissionApplication` |

There is no MHCLG-based equivalent of `postSubmissionPublishedApplication`. Appeals and comments are not covered.

### Statutory publication endpoints

The API contract (`openapi.json` and `openapi.yaml`) also describes the endpoints that output this data for the [planning data platform](https://www.planning.data.gov.uk/) to collect, marked "MHCLG planning application data (draft specification)":

| Endpoint | Returns |
| --- | --- |
| `GET /api/@next/public/statutory` | Each dataset with its record count and JSON and CSV links |
| `GET /api/@next/public/statutory/{dataset}` | One dataset across all published applications, as JSON or CSV (`?format=csv` or a `.csv` suffix) |
| `GET /api/@next/public/applications/{applicationId}/statutory` | A preview for one application, with the gaps that could not be filled |

They are built from `PostSubmissionPublishedApplication` (public data) only, and field names are kebab-case as in the specification. Each dataset's records are described by a component named after its type here, for example `planningApplicationDataSpecification.SiteRecord`. Conditions and section 106 agreements cannot be filled from ODP data, and `documentation-url` needs a URL template from the implementation. See "Statutory publication" in [IMPLEMENTATION.md](./IMPLEMENTATION.md) for formats and known gaps.

### How they relate

```mermaid
flowchart LR
  subgraph mhclg[MHCLG repository]
    SS[Submission specification]
    DS[Planning application data specification]
  end
  subgraph odp[This repository]
    PA[planningApplication]
    subgraph PADS[planningApplicationDataSpecification]
      SUB[submission - required]
      DATA[data - authority records]
    end
  end
  SS --> PA
  PA --> SUB
  DS --> DATA
```

Records in `data` are held in one array per dataset and link to each other by reference. `planning-application` is required; decision notices are optional.

```mermaid
flowchart RL
  APP[planning-application] --> SITE[site]
  APP -- linked-applications --> APP
  APPDATA[planning-application-data] --> APP
  DOC[planning-application-document] --> APP
  DOC -- replaces --> DOC
  TL[planning-permission-timeline] --> APP
  DN[decision-notice] --> APP
  DC[decision-condition] --> DN
  DC -- discharged-by --> DN
  DC --> PC[planning-condition]
  S106[section-106] --> DN
```

### How the repository layouts differ

The MHCLG repository holds one definition per file (mostly YAML in Markdown) and assembles them by reference. This repository holds TypeScript interfaces and builds JSON Schema from them.

| MHCLG repository | What it is | Term or location here |
| --- | --- | --- |
| `specification/application/` | Which modules an application type needs | An entry in `planningApplication/data/ApplicationData.ts`, selected by `applicationType` |
| `specification/module/` | A subject grouping of fields | An interface in `planningApplication/data/` |
| `specification/component/` | A reusable group of fields | An interface in `planningApplication/data/`. Closest to `shared/`, but kept with this schema |
| `specification/field/` | A single data item and its datatype | A property on an interface; there is no file per field |
| `specification/codelist/` and `data/**/*.csv` | Codelist definitions and values | `planningApplication/enums/`, used by both schemas |
| `specification/dataset/` | Definitions of authority records | Not read directly by the import |
| `specification/planning-application-data.schema.md` | The datasets and fields in the data specification | `planningApplicationDataSpecification/data/` |
| `generated/json-schema/applications/` | One JSON Schema per application type | Input for `planningApplication`. Output here goes to `schemas/` |
| `specification/example/` | JSON examples | Complete applications only: `examples/planningApplication/` and `examples/planningApplicationDataSpecification/` |

Two terms differ in meaning:

- **Application:** in MHCLG's submission specification, an `application` is the definition of requirements for a type, not a submitted case. The nearest term here is an `applicationType`.
- **Application type codes:** MHCLG uses codes such as `hh`, where existing schemas here use codes such as `pp.full.householder`.

Type folders for these schemas are under `types/schemas/`. They use `types/shared/` for metadata, responses, dates and URLs.

### Updating from the MHCLG repository

Nothing updates on a schedule. Someone runs the import, `scripts/import-planning-spec.ts`, which needs `git` and installed dependencies (`pnpm i`). It runs with `ts-node`, reads the specification with `yaml` and checks examples with `ajv`, like the tests.

```shell
pnpm import-planning-spec --ref main   # fetch the latest specification and record its commit
pnpm build                             # build JSON Schemas and JSON examples
pnpm check && pnpm lint && pnpm test
pnpm import-planning-spec --check      # confirm the committed files match the recorded commit
```

Without `--ref`, the import regenerates from the commit recorded in `scripts/planning-spec.ref`. With `--spec DIR` it reads a local checkout of the specification and does not move the pin. With `--check` it regenerates into a temporary directory and fails, listing the files, if anything committed differs. The same commit always produces the same files, so `--check` can run in CI.

**Updated by the import** (do not edit by hand)

- Types and enums in `types/schemas/planningApplication` and `types/schemas/planningApplicationDataSpecification`, including both `index.ts` root files, which come from templates in the script
- Examples of complete applications as typed TypeScript data in `examples/planningApplication/data` and `examples/planningApplicationDataSpecification/data`. `pnpm build` writes the JSON next to each `data` folder, as for other schemas
- The test list in `tests/planningSpec.manifest.json`
- The recorded commit in `scripts/planning-spec.ref`

Only examples of complete applications are imported, because those are what these schemas describe:

- Whole submissions (`application-type/*` and any other upstream example that carries the application's types) go in `examples/planningApplication`, wrapped as `{applicationType, data, metadata}`.
- `planning-application-data/*` files, which hold every dataset record for one application, go in `examples/planningApplicationDataSpecification`, wrapped as `{applicationType, data, metadata}`.

Upstream examples of single modules, components or dataset records are fragments. They are not imported, and are listed under `skipped` in the manifest with the reason `fragment (not a complete application)`.

Each example exports one constant, typed as the root type of its schema (`PlanningApplication` or `PlanningApplicationDataSpecification`), and the test checks it against the root JSON Schema. An example that the schema rejects (`valid: false` in the manifest) is typed `unknown`, with a comment saying why, so that `pnpm check` still passes and its JSON is unchanged. The test still expects the schema to reject it.

Output is formatted with the prettier version and options that `gts lint` uses.

**Manual steps**

1. Run the import, then `pnpm build`, `pnpm check`, `pnpm lint` and `pnpm test`.
2. Review the diff, especially removed or newly required fields and changes to which examples are valid.
3. Open a pull request. The pull request workflow runs tests, but does not check for upstream changes.
4. Update the changelog, and the package version when releasing.
5. Update this section and its diagrams if datasets, relationships or layouts change. They are hand-written.
6. If the datasets or their fields change, update the statutory endpoints in `openapi.json` and `openapi.yaml`: each `planningApplicationDataSpecification.*Record` component should list the same fields as its type.

**When the script needs changing**

- A new datatype or a missing dataset codelist stops the import.
- A change to upstream file layout, or a new layout of complete application, needs new handling. Examples that are not recognised as complete applications are listed under `skipped` in the manifest.
- The two root structures are templates in the script. `tests/planningSpec.test.ts` is maintained by hand.

### Limitations

- `planningApplication` relies on MHCLG's generated JSON Schemas. If upstream changes definitions without regenerating them, the types lag.
- Conditional (`required-if`) rules are described in comments but not enforced.
- Dataset fields are required only if marked `MUST` without `applies-if`.
- An example marked `valid: false` in the manifest does not match the definitions. Its test expects rejection, so a passing run does not mean all upstream examples are valid. At present no complete upstream example is valid, so no example is checked by the type checker.
- Module, component and dataset examples are not imported, so the many module definitions are not exercised by examples.
- The specification publishes no submission alongside its `planning-application-data` example, so that example has no `submission` and is known invalid.
- Complete examples are given placeholder `metadata`. Examples embedded in Markdown are not imported.
- JSON examples are written by `JSON.stringify`, so a number written upstream as `200.0` appears as `200`.

