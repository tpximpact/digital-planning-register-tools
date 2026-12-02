# @dpr/schema-validator

**ODP schema validator.** It checks planning application data and APIs against the upstream
[`digital-planning-data-schemas`](https://github.com/theopensystemslab/digital-planning-data-schemas),
and lists the endpoints the ODP API defines.

It is a static site (deployed to GitHub Pages) plus a CLI that applies the same rules.

## What it does

The site is a **guide** for local planning authorities (LPAs) making their planning API conform.
It is built around one model:

- **DPR minimum**: what the Digital Planning Register needs. Four steps, in order:
  1. **Endpoints**: `GET /api/@next/public/applications` and
     `GET /api/@next/public/applications/{applicationId}`.
  2. **Simple search** on the list: `page`, `resultsPerPage`, `sortBy`, `orderBy`, `query`.
  3. **Response wrapper**: `ApiResponse` with pagination (`OffsetPagination` or
     `CursorPagination`) on the list, `ApiResponseNoPagination` on the single application.
  4. **Application data**: the DPR minimum shape (`DprApplication`), in the list and the single
     response.
- **Features**: everything else is optional, and each feature has the same four parts
  (endpoints → filters → wrapper → data): **Advanced search** (every other filter, such as
  `reference`), **Documents**, **Public comments**, **Specialist comments**, **Full public
  schema** (the same responses against the whole `PostSubmissionPublished` schema) and
  **Internal API** (the private endpoints, against `PostSubmission`).
- **What are you aiming for?** The four steps are the same for every target; what changes is
  which API is checked and the schema for step 4:
  - **DPR minimum** (default): the public API, against the DPR minimum (above).
  - **Full public standard**: the public API, against the whole `PostSubmissionPublished`.
    "Full public schema" is then no longer a feature.
  - **Full internal standard**: the internal API (`/api/@next/applications…`) against
    `PostSubmission`. The features are then built from the internal run, and the public API
    becomes a **Public API** feature with its own run.

There are three tabs.

### Guide (default)

- **What are you aiming for?** GOV.UK radios for the three targets above. The choice is kept in
  `localStorage` (`odp-guide:target`) and is also the default "Checking against" in Validate JSON.
- **Your API:** the base URL (the part before `/api/@next/…`). Pasting a whole list URL (ending
  in `/applications`) splits it into the base URL and the paths, and says what it found.
  **Paths:** "My API uses the standard ODP paths (recommended)" is ticked by default and shows
  the resolved example (`…/api/@next/public/applications`). Untick it to give the **path to your
  applications list** (e.g. `/planning/api/applications`): everything before `/applications`
  becomes the prefix, with no separate public segment, and a live preview lists the URLs that will
  be called. The standard paths are highly recommended, since tools such as the DPR expect them.
  Then the usual headers (`x-api-key`,
  `x-client`, `x-service`, `x-handler`) and **Check**. **Options** has an application ID, other
  headers, the local proxy (avoids CORS blocks when running locally), one request per second for
  rate-limited APIs, and opening / downloading a saved report (e.g. from the CLI). When running
  locally there are **Demo API (good / broken)** buttons. **I only have JSON →** goes to Validate
  JSON. The checker sends **GET requests only** (about 50).
- **DPR minimum:** the four steps as accordion rows, each with a status in words and a symbol
  (✓ passed, ◐ nearly, ✕ not yet, waiting, not checked), "N of 4 steps", and one sentence saying
  what to do next. The order is strict: if a step fails, later steps show "Waiting on step N"
  instead of their errors (a link shows them anyway). Each step opens into its checks in plain
  English, each with **View response** (read-only, problems marked inline, and fix cards). Step 4
  opens into fix cards for the list and single responses, with **Open in Validate JSON**. When all
  four pass: a **DPR minimum compliant ✓** badge with the date and time. **Copy summary** copies a
  Markdown summary.
- **See an example** in each step (a details/summary, built from the real upstream examples and
  the paths you gave): step 1, the two request URLs; step 2, example query strings
  (`?page=2&resultsPerPage=10&sortBy=receivedAt&orderBy=desc&query=…`) with what each does;
  step 3, a list `ApiResponse` with pagination and a single `ApiResponseNoPagination` (the
  application shortened with "…"); step 4, a whole example application for the target (for the
  DPR minimum: the published example with its submission reduced to the applicant, property and
  proposal), with **Copy**, **Open in Validate JSON** and **More examples on GitHub**.
- **Features:** a grid of cards (compliant / problems / not offered (404) / not checked). Each
  opens into the same four parts. The other API needs a separate run: **Check internal API** (or
  **Check public API** when aiming for the internal standard).

Rules marked *proposed rule* (for example "a page past the end returns an empty list") are not
yet written down in the standard. See schema-plan.md, Phase 1, step 3.

The mapping from the checker's results to steps and features is a pure module,
[`src/ui/guide/model.ts`](src/ui/guide/model.ts): each check is classified by its endpoint, its
row (endpoint / behaviour / wrapper / data) and, for filter checks, the query parameter it
exercises (`Check.param`).

### Validate JSON

Step 4 on its own, for when you only have JSON. Paste, upload, drop or load JSON from a URL: one
application, or a whole API response, raw or wrapped.

- **Checking against:** DPR minimum, Full public schema, or Internal schema, with a one-line
  verdict. The default follows the Guide's "What are you aiming for?".
- **Left:** a VS Code-style editor. Problems are underlined where they are, with hover messages
  and the overview ruler. Pasted JSON is formatted automatically; use **Format** (or
  Shift+Alt+F) at any time.
- **Right:** **fix cards**: problems grouped by the object to fix
  (e.g. `submission.data.property.address — 4 problems`), most important first, headed by "Fix
  these N first". The same problem in many applications of a list is one row ("… (12 of 20
  applications)"). Each card shows **What good looks like** and buttons such as **Insert blank
  pao**; they edit the document in one step, so Ctrl+Z undoes them. Click a problem to jump to
  it. Tick **Show recommendations** to include informational notes.
- **Wrapper:** detected automatically, or forced to none, `ApiResponse`, or `ApiResponse` with
  pagination.
- **Examples:** a broken LPA response, an anonymised real-world LPA response, a paginated list,
  and **every upstream example** (36 in 0.7.5), grouped by schema (public / internal) and
  application type, with names from the file names (e.g. "Full householder · 04 assessment ·
  committee determined"). They come from one catalogue,
  [`src/ui/upstream-examples.ts`](src/ui/upstream-examples.ts), shared with the Guide; each is
  loaded only when picked (its own small chunk), except the two the Guide shows.

### Reference

The upstream
[`openapi.json`](https://github.com/theopensystemslab/digital-planning-data-schemas/blob/main/openapi.json)
and schemas, laid out like the Guide: **DPR minimum** (1 Endpoints, 2 Simple search filters,
3 Response wrapper fields, 4 Application data with the `DprApplication` TypeScript definition),
then **Features** (advanced search filters, documents, public comments, specialist comments,
full public schema parts, internal endpoints and `PostSubmission` parts), then **Other routes**
(outside `/api/@next`, implementation-specific, nothing to tick). Each endpoint expands to its
parameters (type, required, default, allowed values), headers and responses.

Every item is a checkbox. Items are **ticked automatically from the last Guide run** (shared
through app state and `localStorage`) and marked "checked by the Guide"; any tick can be changed
by hand (saved in `localStorage`, namespaced by the upstream version; **Undo my changes** clears
them). **Copy as Markdown** gives a GitHub task list; **Print** expands everything.

### Levels (internal)

The core still computes **levels per block** (0 Well-formed, 1 Key fields, 2 Full standard) for
the five blocks (Application, Submission, Documents, Public comments, Specialist comments). The
site does not show a levels grid, but the CLI reports them, the data checks use
them, and each problem message is tagged with the level it blocks. Level 1 is a draft defined in
[`src/core/profiles.ts`](src/core/profiles.ts).

## Usage

```sh
bun workspace @dpr/schema-validator bun run dev          # http://localhost:3002
bun workspace @dpr/schema-validator bun run build        # static site in dist/
```

When run with `dev` or `preview`, the site also has:

- **Demo APIs** at `/__demo/good` and `/__demo/broken`, built from the upstream examples. The
  broken one has the mistakes we see in practice: ignored filters, missing pagination fields,
  200 for unknown IDs, an unwrapped documents list, a missing comments endpoint, and un-redacted
  fields. Use the "Demo API" buttons. Outside Vite, `handleDemo` and `demoFetch` in
  [`src/dev/demo-api.ts`](src/dev/demo-api.ts) serve the same APIs: the MHCLG export CLI tests
  (`converters/mhclg`) and `bun run demo:mhclg` at the repo root use them as a demo LPA API.
- **A local CORS proxy** at `/__proxy?url=…`, so the browser can check real LPA APIs that don't
  send CORS headers. It is not available on GitHub Pages. There, use the CLI and open its report.

### CLI

```sh
bun run validate response.json                 # or a URL; --internal | --dpr, --wrapper …, --json
bun run check-endpoint https://lpa.example.gov.uk --out report.json
bun run check-endpoint demo:broken             # try the demo API without a server
```

Options for `check-endpoint`: `--internal` or `--dpr`, `--header "x-api-key: …"`, `--application-id REF`,
`--delay 1000` (one request a second, for rate-limited APIs), `--out report.json`, `--json`, and
`--prefix <path>` / `--public-segment <path>` for APIs that do not use the standard paths
(defaults `/api/@next` and `/public`; an empty string is allowed), e.g.
`--prefix /planning/api --public-segment ""` checks `/planning/api/applications`. In code, the
same is `CheckOptions.paths: { prefix?, publicSegment? }`; the report keeps it. The
exit code is 1 if anything fails, so it can run in CI. Open `report.json` in the site with
**Open report…**.

`--dpr` checks against the **DPR minimum**: `PostSubmissionPublished`, but the submission only
needs `data.applicant`, `data.property.address`/`boundary` and `data.proposal` (as typed for the
matching `PrototypeApplication`; other submission fields are allowed). This is the bare minimum
the Digital Planning Register needs. It is also a choice in the JSON checker and, for the Public
API, in the endpoint checker.

## Source of truth

- **Schemas (A3/A4):** the JSON Schemas shipped in `digital-planning-data-schemas` (the tarball at
  the repo root). They are loaded as-is, never copied or hand-edited. The hand-written TypeBox
  copy in `@dpr/odp-schemas` is **not** used.
- **Wrappers (A2):** generated from upstream `ApiResponse.ts` and `Pagination.ts` by
  `scripts/generate-wrappers.ts`, which runs before `dev`, `build`, `test` and `typecheck`.
- **Checklist parts:** `scripts/generate-checklist-parts.ts` walks the upstream JSON Schemas
  (`pp.full.householder`, two levels deep) and reads the `index.ts` files for TS type names, then
  writes the small `src/generated/checklist-parts.json` (git-ignored). It runs with
  `generate:wrappers` (`bun run generate`) before `dev`, `build`, `test` and `typecheck`, so the
  1.5 MB schemas are never bundled for the Reference tab.
- **Reference tab:** the upstream `openapi.json`, vendored in [`vendor/`](vendor/README.md) with
  the commit it came from. It is never fetched at build time. To update it:

  ```sh
  bun run update:openapi          # latest on main
  bun run update:openapi <ref>    # a branch, tag or commit SHA
  ```

  This rewrites `vendor/openapi.slim.json`, `vendor/openapi.source.json` and
  `vendor/README.md` (commit SHA and date). The slim copy is the upstream document without
  schema bodies. The full upstream file is ~24 MB (schemas inline whole applications), so it is
  not committed. The site and the tests use the slim copy.
- **Endpoint checker (A1):** [`src/core/endpoints/manifest.ts`](src/core/endpoints/manifest.ts)
  is still hand-written (a stopgap until it is generated from `openapi.json`). A test fails if its
  paths drift from the `/api/@next` GET paths in the vendored copy.

The upstream version is shown in the site header.

## How it is built

```
src/
  core/                     shared by the site, CLI and tests (no DOM, no Bun APIs)
    blocks.ts               the 5 blocks and 3 levels
    profiles.ts             Level 1 · Key fields (draft)
    schema-set.ts           loads and compiles the upstream schemas (Ajv), traces errors to schema nodes
    refine.ts               turns Ajv errors into plain English; picks the anyOf branch the data was aiming for
    validate.ts             application / wrapper / fragment checks → blocks × levels
    locate.ts               JSON pointer → position in the text
    endpoints/manifest.ts   A1 endpoint contract (stopgap, see above)
    endpoints/check.ts      runs the API checks → contract × block report
    endpoints/paths.ts      custom paths: list path → prefix, pasted URL → base + paths, URL preview
    loaders/                schemas from disk (Bun) or as static assets (browser)
  ui/                       React site; validation runs on the main thread (see notes)
    guide/model.ts          endpoint report → DPR minimum steps and features (pure)
    guide/                  Guide tab: target radios and paths (Setup), step and feature panels, examples, response viewer
    upstream-examples.ts    catalogue of the upstream examples (Guide examples + Validate JSON dropdown)
    reference/model.ts      Reference tab: items in the Guide's order, auto ticks, overrides, Markdown (pure)
    endpoints/openapi.ts    openapi.json → public / private / other endpoint lists (pure)
    checklist/model.ts      tick-list building blocks: schema parts, DPR minimum, tick state (pure)
  dev/                      demo APIs, CORS proxy and Monaco asset plugins (dev/preview only)
  cli.ts
vendor/                     upstream openapi.json, without schema bodies (+ source note)
scripts/                    generate-wrappers.ts, generate-checklist-parts.ts, update-openapi.ts, stack-check.ts
```

Notes:

- **Ajv errors on unions are noisy.** One wrong address produced about 40 errors across every
  `anyOf` branch. `refine.ts` picks the branch by discriminator (such as `applicationType`), or
  otherwise by the fewest errors, and collapses enum unions into a single "should be one of…"
  message.
- **Monaco** is copied into the build from `monaco-editor/min` (JSON only, about 4.5 MB), not
  bundled and not loaded from a CDN. Bundling it is slow and memory-hungry, and council networks
  may block CDNs.
- **The upstream schemas** (1.5 MB each, about 64 KB gzipped) are fetched when needed.
  Compiling one application type takes under a second the first time.
- **No Web Worker.** Ajv compiles the upstream schemas into very large functions, and
  checking one application needs about 330 KB of stack. Browsers give workers much less
  stack than the main thread (about 1 MB in Chrome), so in a worker it failed with "Maximum
  call stack size exceeded". `stack.test.ts` runs the real flow under V8 with a 600 KB stack
  to keep a margin.

## Testing

```sh
bun workspace @dpr/schema-validator bun run test:unit
```

- Every upstream example reaches Level 2 against its own schema.
- Level and block attribution, messages, wrappers, and text positions.
- The endpoint checker against the good and broken demo APIs, public and internal.
- The Guide model against the demo APIs: the good one passes all 4 steps and every feature; the
  broken one fails step 2 with steps 3 and 4 waiting, and public comments are not offered.
- Render tests for the Guide panels and the Reference tab (no Monaco), the target radios, the
  paths field and preview, and the "See an example" blocks.
- Custom paths: the checker calls the URLs built from `paths` (a recording fetch over the demo
  API); a pasted URL is split into base URL and paths.
- The Guide model for each target (DPR minimum, full public, full internal).
- The example catalogue lists every installed upstream example, loads them, and the DPR example
  (reduced submission) meets the DPR minimum.
- The endpoint grid, contract stack and issue list render real results.
- The Reference tab's endpoint lists: counts and filters from the vendored copy of
  `openapi.json`, and the endpoint checker's manifest matches its paths.

## Deployment

[`.github/workflows/deploy-schema-validator.yml`](../../.github/workflows/deploy-schema-validator.yml)
lints, typechecks, tests and builds the package on every push to `main` that touches it (or on
demand), then publishes `dist/` to GitHub Pages. One-off setup: in the repository, go to
**Settings → Pages → Source** and choose **GitHub Actions**.

The build uses relative URLs (Vite `base: './'`), so it works under any sub-path such as
`https://<owner>.github.io/<repo>/`. The demo APIs and the CORS proxy exist only under
`bun run dev` / `preview`; on Pages the site detects they are missing and hides the demo buttons.

## Configuration

Configuration lives in [`packages/config/env/index.ts`](../../packages/config/env/index.ts) as
`ENV_SCHEMA_VALIDATOR`. The default port is `3002` (override it with `PORT`).

## Known gaps

- **CORS:** the hosted site can only check APIs that allow cross-origin requests. Use the CLI or
  `bun run dev` for the rest.
- **POST endpoints** (for example adding a public comment) are deliberately not tested.
- **The documents `type` and comments `topic` filters** are only checked loosely. The test data
  doesn't let us predict their results.
- **Mappings (A5)**, for example LPA codes to ODP enums, are not part of this tool. See
  schema-plan.md, Phase 4.
