## Why

A fast, valid tree can still repeat vague headings or miss a decision buried in a table. A user should be able to turn messy material into an accurate map, try a replacement safely and choose a layout that makes the result readable on another device.

## What Changes

- Accept M7 as one change and one Epic. Judge topic and material results separately against fixed bilingual examples. Keep the existing shape and topic latency limits.
- Use AI to read one DOC, DOCX, MD, PDF or TXT, including figures and scans, or a paste. Disclose the selected destination and coverage, read together if possible and synthesise all segments otherwise. Keep the source out of persistent storage.
- Offer an isolated main-tree preview from a topic, paste or file. Replace only on explicit confirmation with one undo step.
- Save a direction per map. Top-down and alternating bilateral trees join the rightward default. Images follow the layout, structural exports follow tree order.

## Capabilities

### New Capabilities

- `authoring-quality`: comparable quality trials, absolute visual checks and combined release acceptance.
- `tree-regeneration`: candidate generation, lifetime and reversible replacement.
- `document-intake`: bounded offline conversion into ordered text, tables and images.
- `material-import`: authenticated preparation, consent, execution and editor handoff.

### Modified Capabilities

- `ai-provider`: source-grounded prompts, multimodal input and bounded synthesis.
- `ai-context-budget`: whole input first, ordered segments and complete reduction.
- `text-import`: source choice, confirmation and failure semantics for editor imports.
- `topic-generation`: empty editor entry and distinction between creation and replacement.
- `canvas-layout`: three directions, anchors and view fitting.
- `canvas-editing`: direction-aware group placement.
- `map-persistence`: layout metadata and compatibility.
- `map-versions`: layout-only writes and content restore.
- `map-export`: oriented positions and connectors for both image formats.
- `editor-chrome`: access to layout and regeneration controls.

## Impact

The editor, map store, account persistence, AI tasks and both provider adapters, export ACL and offline app image change together. Add an authenticated material endpoint, its OpenAPI contract, smoke and verification coverage. Preserve the public JSON import endpoint for direct callers. The current deployment stays on three services. No production rollout, stored source library, Grow or Chat redesign is included.

## Delivery fixtures

### Task 1.1

- Issue type: feature (decision records only). Fixture level: none. Upstream suggested level: none (agree).
- Blast radius: a premature amendment would misstate the supported Import, deployment or version contract.
- Selected risk packs: Documentation / migration notes. Evidence floor: `pnpm decisions:check`, `pnpm docs:check` and the amendment audit in task 1.1.

### Task 2.1

- Issue type: test (reference document only). Fixture level: none. Upstream suggested level: none (agree).
- Blast radius: changing prompts, answers or masking after seeing results invalidates both bilingual comparisons.
- Selected risk packs: Documentation / migration notes and Legacy compatibility / examples. Evidence floor: task 2.1 rubric audit, `pnpm docs:check` and dated owner approval of the exact revision in the Epic.

### Task 3.1

- Issue type: test. Fixture level: compact. Upstream suggested level: compact (agree, isolated in-memory test helper).
- Blast radius: a false pass could qualify a weaker candidate.
- Selected risk packs: Legacy compatibility / examples, Error handling / partial outputs. Evidence floor: replay the frozen pairs and vetoes with Vitest in the node project.

### Task 4.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: ambiguous or reordered parts could lose evidence before the model receives it.
- Selected risk packs: schema, resource limits, legacy compatibility, error handling. Evidence floor: AI application contract tests, scoped coverage, typecheck and boundaries. Keep this port on the material integration branch until consumed.

### Task 5.1

- Issue type: feature. Fixture level: compact. Upstream suggested level: compact (agree, fixed Generate instruction).
- Blast radius: changing protocol, language or the cache prefix per request would break stable Generate calls.
- Selected risk packs: Legacy compatibility / examples and Documentation / migration notes. Evidence floor: scoped prompt Vitest, typecheck, boundaries, TECH §5.5 and changeset.

### Task 6.1

- Issue type: feature. Fixture level: compact. Upstream suggested level: compact (agree, fixed Import instruction).
- Blast radius: changing protocol, language or the cache prefix per request would break stable Import calls.
- Selected risk packs: Legacy compatibility / examples and Documentation / migration notes. Evidence floor: scoped prompt Vitest, typecheck, boundaries, TECH §5.5 and changeset.

### Task 7.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Treating a terminal failure as invalid output can repeat billed work.
- Selected risk packs: error handling, concurrency, secrets, legacy compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 8.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A partial or invented coverage record could admit an incomplete document.
- Selected risk packs: schema, error handling, resource limits, secrets and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 9.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A stale or premature segment note could survive cancellation or a failed paid request.
- Selected risk packs: error handling, schema, concurrency, secrets and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 10.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A mislabelled image, leaked outline or missing note could change what the model is asked to interpret.
- Selected risk packs: schema, compatibility, secrets, error handling, resource limits. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 11.1

- Issue type: feature. Fixture level: compact. Upstream suggested level: compact (agree, internal pure computation).
- Blast radius: An incorrect tile count can admit oversized requests or force unnecessary splitting.
- Selected risk packs: resource limits and compatibility. Evidence floor: scoped Vitest with per-file coverage, typecheck and boundaries.

### Task 12.1

- Issue type: feature. Fixture level: compact. Upstream suggested level: compact (agree, internal pure computation).
- Blast radius: An underestimated plan can drop content or understate billed calls.
- Selected risk packs: resource limits, error handling, compatibility and examples. Evidence floor: scoped Vitest with per-file coverage, typecheck and boundaries.

### Task 13.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Automatic fallback or redirect can disclose material to another destination and repeat paid requests.
- Selected risk packs: schema, auth and secrets, concurrency, resource limits, error handling and legacy compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 14.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: An incorrect image conversion, fallback or second paid attempt could disclose private material.
- Selected risk packs: schema, auth and secrets, concurrency, resource limits, error handling and legacy compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 15.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: If mock input bypasses evidence validation it gives false safety to the entire verification path.
- Selected risk packs: schema, privacy, concurrency, error handling and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 16.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A retry above the task boundary could replay material or bill the same successful segment twice.
- Selected risk packs: concurrency, resource limits, privacy, error handling, compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 17.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A failed staged import could release an irreversible partial edit.
- Selected risk packs: concurrency, limits, error handling, privacy and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 18.1

- Issue type: test. Fixture level: expanded. Upstream suggested level: compact (override for binary file IO, format and metadata checks).
- Blast radius: A malformed or answer-bearing fixture can invalidate later blind scoring.
- Selected risk packs: file IO, formats, compatibility examples, error handling, privacy and documentation. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 19.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: An unchecked Docker invocation could pull or run a different image or disclose host credentials.
- Selected risk packs: CLI, configuration, path safety, permissions and secrets, errors, release compatibility and documentation. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 20.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A floating native toolchain or incomplete redistribution records can invalidate an otherwise functional offline bundle.
- Selected risk packs: configuration, CLI, file IO, package inventory schema, release and dependency compatibility, errors and documentation. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 21.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Reading user documents without enforceable runtime confinement could expose private files or credentials.
- Selected risk packs: process and CLI boundaries, path safety, configuration, resource limits, errors, secrets, release and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 22.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A second conversion or late child could see another request’s data or leave private files behind.
- Selected risk packs: concurrency, auth and secrets, filesystem safety, limits, errors, configuration and release compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 23.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A guessed encoding, truncated prefix or interpreted markup would corrupt the material shown to the model.
- Selected risk packs: schema and byte units, untrusted filenames, resource limits, ordering, privacy and errors. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 24.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Untrusted compound files can exhaust resources, reach Office despite invalid structure or be mistaken for a safe Word source.
- Selected risk packs: binary format, filesystem safety, process isolation, resource limits, privacy, errors and image packaging. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 25.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Accepting a disguised archive, missing active content or trusting declared sizes could send unsafe or incomplete material to Office.
- Selected risk packs: untrusted archive paths and links, XML and ZIP formats, resource limits, confidentiality, errors, native dependencies and packaging. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 26.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A missed or reordered page or cell changes the material silently, including the input to later visual planning.
- Selected risk packs: PDF format and page ordering, filesystem and process isolation, UTF-8 units, resource limits, confidentiality, error propagation and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 27.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Omitting a diagram or scan loses facts silently. Rendering unnecessary pages changes cost and can overflow the image budget.
- Selected risk packs: image format and units, page order, filesystem and process isolation, resource limits, errors, privacy and release compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 28.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Reporting success on a missing, invalid or incomplete intermediate document loses evidence or misattributes a converter failure to the source.
- Selected risk packs: format compatibility, process isolation, path and profile safety, ordering, limits, confidentiality and failure handling. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 29.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A discrepancy between the plan and run source could hide a missing page, partial upload or the true scope of disclosure.
- Selected risk packs: schema and byte units, untrusted filenames, streaming limits, ordering and cancellation, privacy, error propagation and compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 30.1

- Issue type: release. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Offline evidence is invalid if the test uses a different build, parser, data or privileges than the shipping reader.
- Selected risk packs: CLI and image configuration, filesystem mounts, process isolation, credentials, output identity, timeout and restart, release packaging and documentation. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 31.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: An unbounded or ambiguous request could disclose the wrong source, accept an invalid target or offer a confirmation that cannot be sent.
- Selected risk packs: public request schema, filename handling, byte limits, ordering and cancellation, privacy, errors, JSON compatibility. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 32.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: If public disclosure and the actual run diverge, private document evidence may reach a different destination or be billed outside consent.
- Selected risk packs: session and credential confidentiality, destination selection, plan identity and expiry, compatibility, schema and errors. Evidence floor: paired unit tests with per-file coverage, typecheck and boundaries.

### Task 33.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Returning an unaffordable or inaccurate plan would let a user confirm a different submission or disclose private material.
- Selected risk packs: public schema, resource and call limits, selection and session privacy, errors, cancellation and compatibility. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 34.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: An unchecked confirmation can bill the wrong destination. A failed read or disconnected stream must not leave an apparently successful incomplete batch.
- Selected risk packs: billing and consent, stream ordering, cancellation, resource limits, session confidentiality, errors and compatibility. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 35.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Exposing an upload without the correct session and origin checks or a matching contract risks private data disclosure and unconfirmed billing.
- Selected risk packs: public API, origin and session security, credentials and privacy, request and event schemas, errors, byte and call limits, compatibility, documentation and release. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 36.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A loose field could corrupt saved maps, while default injection would silently rewrite old envelopes.
- Selected risk packs: persisted schema, legacy compatibility, validation errors and field ownership. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 37.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A contract that requires layout or omits it on a wire path could invalidate old maps or lose the saved direction on restore.
- Selected risk packs: public schema, field ownership, backwards compatibility, documentation and errors. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 38.1

- Issue type: test. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A metadata-only update could consume a content snapshot, overwrite another account or restore a stale direction.
- Selected risk packs: owner isolation, persisted JSON, timestamps, version ordering and retention, compatibility and failure behavior. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 39.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Changing a viewing preference must not silently restore old content, clear redo or lose a newer save.
- Selected risk packs: shared editor state, locks and ordering, persisted compatibility, byte limits, errors and retry. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 40.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: compact. Override to expanded because the shared geometry contract feeds canvas, drag and export.
- Blast radius: Ignoring a measured dimension would overlap siblings or put a wrapped parent on top of its child.
- Selected risk packs: geometry and order, shared layout schema, compatibility, invalid sizes and resource bounds. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 41.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: compact. Override to expanded because the shared geometry contract feeds canvas, drag and export.
- Blast radius: Reordering children during layout would change side assignment, drag behavior and export order.
- Selected risk packs: shared geometry, branch ordering, compatibility, bounds and invalid input. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 42.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Stale or incorrect handle bounds can detach an edge or cover a control even with correct tree coordinates.
- Selected risk packs: shared renderer, measurement and ordering, interactions, accessibility and compatibility. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 43.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A late fit after manual navigation can lose the user’s place or move a newly opened map.
- Selected risk packs: measurement timing, cancellation, geometry bounds, shared state, compatibility and motion preferences. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 44.1

- Issue type: feature. Fixture level: compact. Upstream suggested level: compact (agree, pure logic).
- Blast radius: If append and detach order differ, undo or a subsequent layout may show unexpected siblings.
- Selected risk packs: ordering, measured coordinates, refusal and compatibility. Evidence floor: scoped Vitest, typecheck and boundaries.

### Task 45.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A late release against different geometry could move unrelated nodes or leave layout changes permanently blocked.
- Selected risk packs: gesture ownership, ordering and stale events, cancellation, interaction compatibility and errors. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 46.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Oriented positions with stale curve endpoints would export detached edges or clipped branches.
- Selected risk packs: export schema and order, coordinate units, image compatibility, confidentiality, geometry errors and resource bounds. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 47.1

- Issue type: test. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: Comparing layouts only with each other would miss a shared ordering regression or loss of a hidden node.
- Selected risk packs: public file formats, ordering, compatibility and encoding. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 48.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: The header is shared with user and administrator actions. A misplaced control can block navigation, commit an edit or hide Stop.
- Selected risk packs: public UI, focus and keyboard access, responsive geometry, editor busy state, persistence compatibility and documentation. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 49.1

- Issue type: test. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A client-only preference or a stale restored layout could appear correct without another browser session.
- Selected risk packs: cross-client isolation, ordering, saved state, restore, UI compatibility, timing and evidence privacy. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 50.1

- Issue type: test. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A stale layout or missing hidden branch can reach one or both downloads despite a correct canvas.
- Selected risk packs: file IO, coordinate units, pending writes and ordering, format compatibility, resource cleanup and error visibility. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.

### Task 51.1

- Issue type: feature. Fixture level: expanded. Upstream suggested level: expanded (agree).
- Blast radius: A misleading destination, missing source data or unusable confirmation invalidates consent.
- Selected risk packs: multipart encoding and byte limits, session privacy, response schema and consistency, cancellation, error propagation and JSON compatibility. Evidence floor: paired tests with per-file coverage, typecheck and boundaries.
