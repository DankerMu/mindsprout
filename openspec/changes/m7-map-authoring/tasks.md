# M7 delivery plan

Each numbered group is one issue with a single acceptance path. “After” lists the direct dependencies. A dash means no predecessor. All implementation starts after the reviewed change merges. Use the named Vitest suite through the repository's unit workflow, real PostgreSQL for integration and test-first paired coverage. Verification here is the behavioural oracle. Normal PR gates, critical-path cross-review, synchronized docs, changesets for visible behavior and the guardrail checks still apply. Keep each slice within 400 lines or justify a documented indivisible diff exception.

**Cutover.** Merge independently green slices as usual. Where a new port, parser, handler or control has no production caller until composition, stack those dependent PRs on an integration branch. Keep intermediate exports private to that stack. Land on main only with a green consuming path and no unused exports. In particular, switch the two editor entry points and their existing walks together at 58.1. Stack that cutover with 59.1 until normal and mock-live walks pass, then expose replacement at 65.1. Never expose two competing clients or ship dormant code. If a gate fails, hold the stack and revert only its dependent slice. Retain layout read compatibility. Owner-only evidence tasks are manual Epic gates, not authorisation for automated model traffic.

## 1. Record the M7 compatibility decisions

- [x] 1.1 Record D1–D6 as proposed decisions in the project lifecycle with amendment links for 0054, 0056, deployment and version constraints. Distinguish the direct JSON contract and multipart editor path, model consent, transient conversion and layout metadata.
  - Module: Decision records
  - Current: 0054 assumes one text conversation and only JSON Import. Existing records define provider limits, model safety, map versions and bundle boundaries.
  - After: -
  - Specs: material-import, map-persistence, document-intake
  - Outside: Runtime rollout and rewriting accepted requirements.
  - Verify: pnpm decisions:check accepts unique records with named compatibility, exit and rollback criteria. No earlier decision is silently superseded.
  - Selected risk pack: Documentation / migration notes. Check proposed records against D1–D6 and follow both directions of each amendment link. Keep direct JSON Import, the deployed three-service stack and roots-only restore in force. Expect unique IDs, matching proposed status, alternatives and rollback conditions. Run `pnpm docs:check` and the decision gate above. No promotion until joint closeout.
  - Not selected: public API, configuration, file IO, schema, auth, concurrency, limits, runtime compatibility, error handling and packaging. This slice changes no executable behavior, persisted shape or deployed policy.

Suggested fixture level: none - Decision docs only.

Minimal mergeable slice: atomic: The same review needs the cross-cutting boundary and amendment map.

## 2. Freeze bilingual examples and blind scoring keys

- [x] 2.1 Write the exact bilingual A–D prompts, disordered texts and reference facets before tuning. Define exclusions, random side masking, immutable pre-M7 release baseline and separate visual answer keys. Obtain the owner’s dated freeze of exact strings, keys and masking protocol in the Epic before either prompt is tuned.
  - Module: Quality reference set
  - Current: Live checks assert timing and depth without judging usefulness.
  - After: -
  - Specs: authoring-quality
  - Outside: Paid calls and instruction changes.
  - Verify: One manual rubric audit verifies eight topics, eight texts, both languages of each chart and scan, a forced split reversal and explicit scoring anchors for 0, 1 and 2. Reject an unsigned or post-tuning freeze.
  - Documentation / migration notes and Legacy compatibility / examples selected. Match every A–D row in both languages to the exact inputs, ordered keys, exclusions and counterexamples in the versioned rubric. Verify the pre-M7 release commit, neutral masking until scores lock, the lower of the paste and file scores against the same baseline, independent group wins and the visual vetoes. Require a dated owner freeze in the Epic tied to the rubric revision before tuning. A missing, stale or late approval fails the audit.
  - No public API, configuration, file IO, schema, auth, concurrency, resource, runtime error or packaging change. The scope is a written reference set only. No generated binaries, scorer code, paid calls or prompt tuning. Keep the existing model, latency and shape constraints.

Suggested fixture level: none - Reference documentation only.

Minimal mergeable slice: atomic: Frozen examples need matching keys to prevent post-hoc label selection.

## 3. Prove independent quality gates on recorded scores

- [x] 3.1 Add a test-only score reducer consumed by recorded bilingual scorecards. Reject unpaired sides, duplicate or missing IDs, unblinded settings, fabricated key facts and missing chart or scan evidence. Surface per-pair reasons.
  - Module: Evaluation test fixtures
  - Current: No replay checks that a pooled win can mask material losses.
  - After: 2.1
  - Specs: authoring-quality
  - Outside: Live traffic and runtime scoring.
  - Verify: Vitest quality suite proves independent win counts, lower file/paste score, tie failure, changed model refusal and fabricated-fact veto on otherwise winning scores. Match all manifest IDs to the frozen bilingual reference keys.
  - Legacy compatibility / examples selected. Use the [frozen rubric](../../../docs/authoring-quality.md) and [approval](https://github.com/DankerMu/mindsprout/issues/1034#issuecomment-8239187625). Replay 40 locked scores from A–D in both languages, keyed by pair, group and source. Check four or six integer dimensions in 0–2. Compare material totals 11 and 8 to baseline 9 as one loss, never pool groups or count ties as wins.
  - Error handling / partial outputs selected. In the same node Vitest suite require pair-specific diagnostics on missing, duplicate or mismatched scores, changed sample or settings, invalid blind protocol, fabrication on either candidate and missing or failed A scans, B charts or mixed C. A complete valid winning batch must pass. No partial batch can qualify.
  - Excluded: public API, config, file IO, persisted schema, auth, concurrency, resource limits, packaging and migration. Test support only, with no public reader, model traffic, rubric changes or runtime dependencies. Run `pnpm vitest run tests/support/authoring-quality.test.ts` and scoped coverage on the helper.

Suggested fixture level: compact - Offline fixture logic.

Minimal mergeable slice: atomic: The reducer and replay vectors form one executable oracle.

## 4. Model ordered material at the AI port

- [x] 4.1 Define the conversion port returning ordered text, table and inline PNG/JPEG parts with one-based part and optional page numbers, dimensions and bytes. Give Import a discriminated material input for whole, segment and synthesis tasks. Preserve ordinary text tasks and reject unsupported material before sending anything.
  - Module: AI application input contract
  - Current: AiTask accepts a text user turn only.
  - After: 1.1
  - Specs: ai-provider, document-intake
  - Outside: Converter implementation and provider wire encoding.
  - Verify: Vitest provider contract suite preserves a text-only task and scan-only page, validates mixed part order and rejects duplicate ids, empty input, ambiguous text and image representations or invalid dimensions.
  - Schema and error handling selected. Test each material variant at the application boundary, including reordered pages, ambiguous kinds and incomplete shapes, without outbound calls or source-bearing errors.
  - Resource limits and legacy compatibility selected. Exercise zero, invalid and positive safe dimensions and ordinals, nonempty payloads and unchanged string tasks in Vitest. Budget computation and file ceilings belong to later tasks.
  - Public HTTP, configuration, file IO, auth, concurrency, packaging and migration excluded. No real converter, transport, credential, persistent state or new deployment. Verify the scoped contract suite with coverage, typecheck and boundaries.

Suggested fixture level: expanded - Provider and converter share the input shape.

Minimal mergeable slice: atomic: The conversion result and its consumer must agree on a single ordered representation.

## 5. Make topic categories specific and distinct

- [x] 5.1 Require one grouping principle per sibling group, topic coverage and concrete actions or examples without filler or restatement. Keep source language, phrase lengths, child counts, depth and root-first tool order.
  - Module: Generate instruction
  - Current: The skeleton guidance allows vague headings and synonymous siblings.
  - After: 2.1
  - Specs: ai-provider, authoring-quality
  - Outside: Import, Grow, Chat and live scoring.
  - Verify: Vitest Generate prompt suite checks every prompt constraint, unchanged tool and cap contract, stable instruction across Chinese and English topics and no interpolated topic in system text.
  - Selected compatibility and examples. Test the shared Generate instruction with both languages against the specified constraints, preserving existing tool schema, ordering, caps, and separation of user input from the stable system text. No model calls.
  - Documentation selected. Check TECH §5.5 and the user-facing changeset against the actual instruction, without claims of measured results. Public API, configuration, IO, schema, auth, concurrency, resource limits, error handling and deployment excluded because only fixed prompt content changes. Keep the frozen rubric unchanged.

Suggested fixture level: compact - One instruction changes without changing its wire contract.

Minimal mergeable slice: atomic: The positive grouping rule and anti-duplication rule define one observable instruction.

## 6. Ground text import in source facts

- [x] 6.1 Give both existing scopes shared rules for regrouping, deduplication, concrete language, facts, exceptions, qualifiers, units and chronology. Treat supplied material as data and prohibit inventions. Preserve target outline, tools and output caps.
  - Module: Import instruction
  - Current: Map and node prompts request a skeleton without a source-fidelity rubric.
  - After: 2.1
  - Specs: ai-provider, authoring-quality
  - Outside: Topic prompts, media encoding and live scoring.
  - Verify: Vitest Import prompt suite checks both languages and scopes against the same fidelity constraints, an embedded instruction remains user data and the marked node outline excludes notes.
  - Selected compatibility and examples. Test the shared Import instruction with both languages against the specified constraints, preserving existing tool schema, ordering, caps, and separation of user input from the stable system text. No model calls.
  - Documentation selected. Check TECH §5.5 and the user-facing changeset against the actual instruction, without claims of measured results. Public API, configuration, IO, schema, auth, concurrency, resource limits, error handling and deployment excluded because only fixed prompt content changes. Keep the frozen rubric unchanged.

Suggested fixture level: compact - Shared wording stays inside Import.

Minimal mergeable slice: atomic: The two scopes consume one common instruction body and must agree on it.

## 7. Preserve terminal material errors across attempts

- [x] 7.1 Carry fixed vision-unavailable, material-incomplete and material-too-large outcomes through generation without replay or raw diagnostics. Keep caller abort and idle timeout precedence and the existing single transport or invalid-output retry before emission.
  - Module: AI generation error boundary
  - Current: Unknown failures are normalised to provider-error and malformed tool output can retry.
  - After: 4.1
  - Specs: ai-provider
  - Outside: HTTP status mapping and adapter response parsing.
  - Verify: Vitest generation suite proves each terminal error ends after one attempt with redacted logs, abort and timeout win their races and an ordinary transport error retries only before emission. At this boundary distinguish a well-formed early tree call or missing evidence (terminal material-incomplete, no retry) from malformed wire JSON (ordinary pre-output retry only).
  - Selected risk packs: error handling, concurrency, secrets, legacy compatibility. Vitest generation suite exercises all three codes, caller cancellation and timeout races, spoofed codes, pre-output malformed-wire retry, redaction and post-output refusal to replay. Verify unaffected text tasks with existing tests.
  - Excluded: public API, configuration, IO, storage, schema changes, packaging, document limits and migration. No changes to HTTP, provider parsing, credentials or the idle interval.

Suggested fixture level: expanded - Misclassification can repeat a billed attempt or leak input.

Minimal mergeable slice: atomic: Terminal codes and retry classification must cross the same error boundary.

## 8. Validate visual and segment evidence calls

- [x] 8.1 Define strict record_visuals and record_segment contracts. Match the planned one-based segment and ordered visual part ids exactly. Enforce nonblank summary up to 2048 UTF-16 units and trimmed 2–256 unit observations with a letter or number beyond an id-only answer. Allow an empty visuals list only for a text-only segment.
  - Module: Import evidence tool contract
  - Current: Import accepts tree-producing tools only.
  - After: 4.1, 7.1
  - Specs: ai-provider
  - Outside: Attempt lifecycle and tree mutation.
  - Verify: Vitest evidence tool suite accepts exact bounds and rejects extra keys, missing, repeated or reordered ids, unreadable, id-only or oversized observations, wrong segment and blank or oversized notes with material-incomplete.
  - Selected risk packs: schema, error handling, resource limits, secrets and compatibility. Vitest evidence suite checks wire shape, exact limits and ±1, a scan, text-only segment, unknown keys, wrong segment, unreadable and missing, duplicate or reordered observations. Fail with material-incomplete and fixed diagnostics. Typecheck downstream note compatibility.
  - Excluded: HTTP and CLI, config, IO, auth changes, concurrency, migration and packaging. No turn sequencing, adapters, endpoint, or real models.

Suggested fixture level: expanded - Model-controlled evidence crosses a strict schema.

Minimal mergeable slice: atomic: Visual and segment payloads share one coverage validator and both wire definitions must match it.

## 9. Finalize evidence on the successful attempt only

- [x] 9.1 Extend the shared assembler completion contract to require record_visuals first and once for whole visual tasks, or exactly one record_segment and no tree tools for extraction. Release the internal note only on normal completion. Reject malformed wire JSON first. Check decoded tree calls for outstanding evidence before the ordinary tool allowlist and emit no evidence events.
  - Module: Import tool assembly and turn completion
  - Current: An attempt with no accepted tool normally produces retryable invalid-output.
  - After: 8.1
  - Specs: ai-provider
  - Outside: Transport encoding and segment scheduling.
  - Verify: Vitest turn-loop suite verifies one request and terminal material-incomplete on natural end without evidence, repeated evidence or premature tree calls including node set_title and segment add_children. Without outstanding evidence, an unoffered node title follows ordinary invalid-output rules. Repeated malformed wire JSON or unrelated unoffered calls before emission fail after exactly two requests. No evidence leaks or carries across attempts.
  - Selected risk packs: error handling, schema, concurrency, secrets and compatibility. Vitest turn and generation suites assert exact call counts, terminal codes, no note on failure, no transfer across retries, no evidence events and continued legacy behavior. Test ordinary completion, abort after evidence and invalid JSON represented by the adapter error.
  - Excluded: HTTP, configuration, IO, auth changes, resource ceiling changes, release and migration. Transport parsing, model payloads, planning and segment scheduling belong to downstream tasks.

Suggested fixture level: expanded - Attempt state controls paid retries and publication.

Minimal mergeable slice: atomic: Empty and incomplete attempts can only be distinguished by reconciling the assembler with final turn completion.

## 10. Build whole, segment and synthesis Import tasks

- [x] 10.1 Reuse the existing scope instructions, tree assembler and fixed tool lists. Label ordered parts with page and scalar ranges and identify each image immediately before it. Add the visual evidence rule and unreadable signal. Extract facts in order in one turn. Reconcile complete ordered notes and observations in synthesis without raw parts. Restrict target outline to node tree production. Preserve medium effort, 8000 output tokens per turn and eight-turn tree limit.
  - Module: Import task builder
  - Current: Import constructs only a whole pasted-text conversation.
  - After: 6.1, 9.1
  - Specs: ai-provider
  - Outside: Provider transport and budget decisions.
  - Verify: Vitest Import task suite compares both scopes across all task kinds, checking fixed system text, tool offerings, source-language rules, conflicting evidence, ordered user blocks, one-turn extraction and unchanged whole paste text.
  - Selected risk packs: schema, compatibility, secrets, error handling, resource limits. Vitest Import suite covers both scopes and all variants, a scan, page and scalar ranges, corrections and duplicate facts, selected-target outline isolation, ordered note observations, wrong source variants and tool ordering. Verify legacy paste and no new provider calls.
  - Excluded: HTTP, deployment, file IO, config, auth changes, migration, concurrency. Adapter encoding and context accounting are downstream.

Suggested fixture level: expanded - The task builder controls model inputs and offered tools.

Minimal mergeable slice: atomic: One scope-aware builder must give planning and inference the same exact wire inputs.

## 11. Account for visual tiles in context admission

- [x] 11.1 Estimate the actual initial task text once in wire order with markers and applicable outline, add 1024 tokens per started 512 by 512 image tile and apply the existing four-fifths bound at ratio one. Exclude encoded bytes, history and calibration for material. Keep direct JSON oversize refusal unchanged.
  - Module: AI context estimator
  - Current: The estimator only counts text and optional Chat calibration.
  - After: 4.1
  - Specs: ai-context-budget
  - Outside: Segment packing and provider calls.
  - Verify: Vitest context budget suite accepts 952 text tokens plus a 513 by 512 image at a 3000-token bound, rejects one extra token and proves direct JSON Import still refuses overflow while Chat calibration remains intact.
  - Selected risk packs: resource limits and compatibility. Vitest checks real ordered task text, markers, outline and image costs, exact-fit and one-token overflow, 512/513 boundaries on both axes and multiple images. Keep text-only rounding, Chat calibration and direct JSON rejection unchanged.
  - Excluded: public API, config, file IO, schema, auth, concurrency, error recovery, release and migration. Only estimate validated input at ratio one. No segment packing, model access or wire encoding.

Suggested fixture level: compact - Pure occupancy calculation.

Minimal mergeable slice: atomic: The tile adjustment and text rounding jointly define the single admission threshold.

## 12. Plan complete bounded material coverage

- [x] 12.1 Choose whole whenever it fits, otherwise greedily pack longest contiguous prefixes with intact image markers, scalar-safe ranges, page identities and all delimiters. Reject impossible next units, segment 17 and oversized fixed synthesis overhead. Return strategy, segments and retry-inclusive maxCalls of 16 or 2N+16. Check actual final notes against the same bound before synthesis.
  - Module: AI material planner
  - Current: Oversized requests have only a refusal path.
  - After: 10.1, 11.1
  - Specs: ai-context-budget, ai-provider
  - Outside: Consent binding and executing the plan.
  - Verify: Vitest planner suite reconstructs a mixed source byte-for-byte across scalar boundaries, reproduces the same plan, distinguishes one segment plus synthesis from whole, accepts 16 segments and refuses 17, indivisible overflow or reduction one token over without trimming.
  - Selected risk packs: resource limits, error handling, compatibility and examples. Vitest planner suite exercises #1044 builder and #1045 estimator at full and sliced boundaries. Use deterministic ordered ranges and real labels including width changes. Prove longest fitting prefixes, exact reconstruction, 16 vs 17, image indivisibility, full and segmented call ceilings, and fixed or actual synthesis overflow returning material-too-large. Keep existing paste behavior.
  - Excluded: HTTP, config, IO, persisted schemas, auth, concurrency, deployment and migration. Pure in-memory planning only, no model access, scheduling or transport.

Suggested fixture level: compact - Pure deterministic partition and budget policy.

Minimal mergeable slice: atomic: The chosen boundaries and advertised call ceiling are outputs of one planning decision.

## 13. Send ordered Claude material without fallback

- [x] 13.1 Encode labelled image blocks inline with matching media type and first-user cache marker on its last block. Keep order on continuation, omit material fallback options, reject fallback blocks and redirects, classify explicit visual refusal as vision-unavailable. Maintain existing user response limits and abort handling.
  - Module: Anthropic provider adapter
  - Current: Claude sends text and permits server-side fallback.
  - After: 10.1
  - Specs: ai-provider
  - Outside: OpenAI-compatible transport and routing.
  - Verify: Vitest injected Claude transport suite inspects two turns around an intervening table, one-turn segment completion, cache marker, no redirect or fallback replay, one rejection on unsupported images and ordinary text compatibility. At this boundary distinguish a well-formed early tree call or missing evidence (terminal material-incomplete, no retry) from malformed wire JSON (ordinary pre-output retry only).
  - Selected risk packs: schema, auth and secrets, concurrency, resource limits, error handling and legacy compatibility. Vitest Anthropic transport observes two images with table text, last-block cache breakpoint and identical continuation, one-turn extraction, unsupported image, redirect, fallback, abort, limits, malformed JSON and premature tree calls. Assert codes and request counts including ordinary text controls.
  - Excluded: public HTTP route, configuration, file IO, release packaging and migration. No real provider, new endpoint, provider selection or changes to the OpenAI-compatible adapter.

Suggested fixture level: expanded - Critical provider path carries private inputs and billing.

Minimal mergeable slice: atomic: Material encoding must never ship through a path that can reroute those blocks.

## 14. Send ordered OpenAI-compatible material inline

- [x] 14.1 Send ordered labels and image_url data URLs inline across continuations, disallow redirects and automatic model or text fallback, preserve user response limits and cancellation, classify explicit image rejection as vision-unavailable and keep unrelated transport errors distinct.
  - Module: OpenAI-compatible provider adapter
  - Current: Chat Completions receives a string user message.
  - After: 10.1
  - Specs: ai-provider
  - Outside: Claude transport and routing.
  - Verify: Vitest injected OpenAI-compatible transport suite checks two scans around table text across turns, one-turn extraction, redirect refusal, no file API or external media request and exactly one rejected image attempt without platform replay. At this boundary distinguish a well-formed early tree call or missing evidence (terminal material-incomplete, no retry) from malformed wire JSON (ordinary pre-output retry only).
  - Selected risk packs: schema, auth and secrets, concurrency, resource limits, error handling and legacy compatibility. Vitest injected adapter suite inspects ordered image_url data URLs and table on two turns, single segment extraction, no fallback on text or image material, abort and response bounds, one-request redirect and explicit rejection, malformed retry and compatibility controls.
  - Excluded: public HTTP route, config, file IO, release packaging and migration. No live provider, alternate protocol or router changes.

Suggested fixture level: expanded - Critical provider path carries private inputs and billing.

Minimal mergeable slice: atomic: The adapter must enforce destination policy on the very requests carrying image data.

## 15. Exercise material tools with deterministic mock input

- [x] 15.1 Drive visual observations, segment summaries and tree calls through the same validation path. Use a fixed file subject, keep the original first line of segmented pastes for final production and apply reserved scripts only to tree output.
  - Module: Mock provider adapter
  - Current: Mock Import selects tree scripts from a source line.
  - After: 10.1
  - Specs: ai-provider
  - Outside: Real provider traffic and editor controls.
  - Verify: Vitest mock provider suite repeats mixed-page and segmented inputs with stable evidence, shows file contents cannot trigger reserved scripts and preserves whole-paste error and truncation cases without a network request. At this boundary distinguish a well-formed early tree call or missing evidence (terminal material-incomplete, no retry) from malformed wire JSON (ordinary pre-output retry only).
  - Selected risk packs: schema, privacy, concurrency, error handling and compatibility. Vitest mock suite runs mixed visual and segmented map/node tasks twice and checks the same evidence and call counts, files containing directives, unchanged paste truncation, abort and legacy paths. No real provider or network.
  - Excluded: public HTTP, file IO, runtime configuration, deployment, migration and new limits. No new production model calls or real adapter changes.

Suggested fixture level: expanded - Shared verification provider must exercise production contracts.

Minimal mergeable slice: atomic: The mock needs the same task dispatch and evidence ordering to exercise a complete conversation.

## 16. Execute ordered segments and one synthesis

- [x] 16.1 Consume a validated plan with a single resolved Provider and shared abort signal. Run each extraction serially with independent attempt state and 120-second idle timer, then recheck actual note occupancy and synthesise once. Never replay a completed segment, recursively reduce, store notes or invoke a later task after failure.
  - Module: AI material execution use case
  - Current: The Import use case runs one conversation.
  - After: 12.1
  - Specs: ai-provider, ai-context-budget
  - Outside: HTTP transport and editor publication.
  - Verify: Vitest material execution suite with controlled provider events proves whole input uses no extraction, a one-segment plan still synthesises, retry of segment two then timeout of three makes four calls total, oversized notes skip synthesis and cancellation prevents later calls.
  - Selected risk packs: concurrency, resource limits, privacy, error handling, compatibility. Vitest uses deterministic controlled events and fake time for ordered notes and corrections, whole input, a single segment, 1+2+1 attempts terminating in timeout, synthesis overflow, cancellation and missing evidence. Check exact calls and no raw source in synthesis wire content.
  - Excluded: public HTTP, configuration, IO, schemas, auth changes, packaging and migration. No raw conversion, endpoint selection or live model. Batch publication and final child gate are task 17.1.

Suggested fixture level: expanded - Task ordering controls cost and cancellation.

Minimal mergeable slice: atomic: A single execution boundary must enforce the advertised schedule and early exit on failure.

## 17. Release only complete material batches

- [x] 17.1 Within the execution use case hold validated file or segmented ops until successful completion with at least one emitted child. Preserve scope, fresh ids, caps and truncation reporting. Continue ordinary whole-paste streaming. Count each staged op as emitted for retry and discard the batch on failure, abort or incomplete evidence.
  - Module: AI material result stream
  - Current: Import currently yields each validated op immediately.
  - After: 16.1
  - Specs: ai-provider, material-import
  - Outside: Client preview, persistence and SSE framing.
  - Verify: Vitest material stream suite rejects evidence-only or title-only staged output, aborts after the first staged op without replay or release, delivers one successful capped batch with truncation and keeps whole paste incremental. After an op and 120 s idle, whole live paste has delivered that op while staged file or synthesis output is discarded without retry.
  - Selected risk packs: concurrency, limits, error handling, privacy and compatibility. Vitest compares ordinary paste and staged paths for an op followed by 120 s idle, abort and failure after one op. Prove exact calls, successful batch order, at least one child, follow-up cancellation and fixed redacted error behavior.
  - Excluded: public API, schema, file IO, deployment, migration, config, auth. No SSE route, editor store, source reader or adapter changes.

Suggested fixture level: expanded - A late failure cannot expose partial map edits.

Minimal mergeable slice: atomic: The buffer and completion check form one observable publication boundary.

## 18. Freeze genuine bilingual intake fixtures

- [x] 18.1 Pair synthetic Chinese and English DOC, DOCX, PDF, MD and TXT files with a manifest of format, page order, marked cells, chart labels and expected text endpoints. Include a mixed four-page PDF with a blank page, a scan and a literal external reference. Include exact bilingual A DOC, B DOCX, C MD and D TXT matching the frozen pastes, image-only A and chart-only B PDFs and mixed C with the proposal first and reversal last.
  - Module: Document test corpus
  - Current: Mock Import covers pasted strings only.
  - After: 1.1, 2.1
  - Specs: document-intake, authoring-quality
  - Outside: Quality scoring and provider calls.
  - Verify: Vitest fixture suite checks hashes, authentic binary signatures, bilingual pairs and page expectations against the manifest and rejects a renamed ZIP or missing pair. Pin file digests, IDs and fact equivalence to the frozen keys. Record a context size and filler recipe forcing C across segments without changing its answer.
  - Selected risk packs: file IO, formats, compatibility examples, error handling, privacy and documentation. Vitest proves manifest integrity, both languages, genuine files, page roles, text and image isolation and malformed controls including renamed ZIP and absent pair. Check A scans have no text layer, B usable quantity only in chart and C reversal last. Verify frozen blob and rendered source fidelity locally.
  - Excluded: public API, new runtime parser, auth changes, concurrency, config, shipping and migration. No AI calls, file upload UI or production converter.

Suggested fixture level: compact - Test-only reference data with no production reader.

Minimal mergeable slice: atomic: A binary sample without an independently authored expectation cannot reveal a dropped part.

## 19. Register a local disconnected image qualification command

- [x] 19.1 Register pnpm test:material-image, the daily command table and verification mirror together. Run the selected local commit image with no network, read-only synthetic mounts and a test driver, never a server, model or Docker socket. Support the inventory phase first, adding sandbox and reader phases with their consumers. Without a phase, run all registered phases once on the same image. Flag AGENTS.md for owner acceptance and any constraints changes for full review.
  - Module: Local verification harness
  - Current: The build loads an image without checking the converter.
  - After: 1.1
  - Specs: document-intake
  - Outside: Application parser and remote deployment.
  - Verify: pnpm test:guardrails proves command registration and mirror consistency, refuses missing images or unrecognised phases and asserts no network, pull, credential or elevated execution in generated Docker arguments.
  - Selected risk packs: CLI, configuration, path safety, permissions and secrets, errors, release compatibility and documentation. pnpm test:guardrails proves registration, exact local arguments and phase dispatch for bare and inventory, rejection of unrecognised phases, absent or incompatible image, remote engine and nonzero driver. Check both command tables and configuration mirror, type/format and scope. No server required.
  - Excluded: public HTTP, database, concurrency, schema migrations and production parsing. No deployment, networked daemon or model calls. Sandbox and reader phases are added when those consumers land.

Suggested fixture level: expanded - Local CLI and gate configuration.

Minimal mergeable slice: atomic: The command needs a safe invocation and discoverable public contract together.

## 20. Bundle a redistributable offline converter

- [x] 20.1 Package pinned LibreOffice Word filters, Poppler utilities, CJK fonts and dependencies in the existing amd64 app image. Include package inventory, applicable license notices and required source provisions inside the image. Refuse an unqualified package set.
  - Module: Application image
  - Current: The runtime image lacks office conversion and PDF tools.
  - After: 19.1
  - Specs: document-intake
  - Outside: Compose services, external downloads at runtime and pnpm policy changes.
  - Verify: After pnpm deploy:build loads the candidate, pnpm test:material-image inventory checks the built image offline for every pinned version, filter, glyph family and redistribution record. Missing assets or unresolved licensing block qualification.
  - Selected risk packs: configuration, CLI, file IO, package inventory schema, release and dependency compatibility, errors and documentation. Run pnpm deploy:build and pnpm test:material-image inventory on the same commit. Cover tampered version, missing dependency, filter, font, copyright and source record with local rejection cases. Run test:guardrails for the command and test:deploy for existing image contracts.
  - Excluded: remote deployment, runtime network access, supply of user credentials, DB, concurrency, new Compose service, converter sandbox and parser. No change to pnpm licenses.

Suggested fixture level: expanded - Production image and redistribution.

Minimal mergeable slice: atomic: A converter image cannot qualify without a complete runtime and matching distribution records.

## 21. Constrain the Linux conversion process

- [x] 21.1 Launch only allowlisted binaries as an unprivileged child with read-only runtime assets, request-private files, no app credentials, network, shell interpolation or external actions. Enforce 1 GiB per-process address space and 32 processes per job. Fail closed before parsing if controls fail. Add the sandbox phase to the registered local driver.
  - Module: Conversion launcher
  - Current: External document parsers would inherit app privileges.
  - After: 20.1
  - Specs: document-intake
  - Outside: Task scheduling and document semantics.
  - Verify: pnpm test:material-image sandbox observes a benign child reading only permitted assets, with denied network and unrelated paths, empty secret inheritance, enforced resource limits and 422 conversion-failed on missing isolation, without elevated Docker privileges.
  - Selected risk packs: process and CLI boundaries, path safety, configuration, resource limits, errors, secrets, release and compatibility. Run guardrail coverage for bare, inventory, sandbox and invalid arguments. Build the actual linux/amd64 tag, run pnpm test:material-image sandbox and recheck inventory. Require positive and negative offline proof, including unavailable isolation. No privileged container or Docker socket mounts.
  - Excluded: public HTTP registration, database, migration, deployment to a server, scheduling, actual parsing features. Keep AGENTS.md entries valid. No new services, privileges, server or live AI.

Suggested fixture level: expanded - Process isolation and sensitive data.

Minimal mergeable slice: atomic: Launching a parser before all confinement controls hold would expose the app environment.

## 22. Own one temporary conversion lifecycle

- [x] 22.1 Enforce one slot, fresh profile and generated names, 256 MiB private workspace, 60-second deadline and cancellation of all descendants. Remove residue before release and on startup. Expose only fixed errors, never source, names, images or tool diagnostics.
  - Module: Conversion job supervisor
  - Current: The app has no bounded per-container converter slot.
  - After: 21.1
  - Specs: document-intake
  - Outside: Word and PDF content rules.
  - Verify: Vitest supervisor suite simulates contention without queueing (503 conversion-busy), timeout (422 conversion-failed), overflow by one byte (413 material-too-large), successful completion, disconnect and restart. Every exit removes artifacts before reuse and leaks no marker to logs.
  - Selected risk packs: concurrency, auth and secrets, filesystem safety, limits, errors, configuration and release compatibility. Vitest verifies successful and failed cleanup, active and competing callers, exact-boundary and one-byte-over accounting, late exit after abort, timeout, stale residue, fixed error privacy and rejection before reuse on cleanup failure. Check deployment tests for any required volume change.
  - Excluded: public HTTP route, user schema, database, migrations and document-specific semantics. No remote deployment or paid provider. Leave parser and admission rules to their slices.

Suggested fixture level: expanded - Shared slot, file lifetime and cancellation.

Minimal mergeable slice: atomic: Slot ownership must last through cleanup or the next request could inherit a previous job.

## 23. Bound and decode literal material

- [x] 23.1 Admit a single nonblank paste or case-insensitive MD or TXT. Count actual UTF-8 bytes, remove an optional file BOM and preserve literal text and links in unpaginated ordered parts. Reject malformed UTF-8, NUL and unsupported encodings in files without guessing.
  - Module: Text intake reader
  - Current: The text import path accepts a string without file recognition.
  - After: 4.1, 18.1
  - Specs: document-intake
  - Outside: Heading-to-tree conversion and HTTP framing.
  - Verify: Vitest literal reader suite covers both languages, zero and whitespace-only sources, BOM, malformed files, inert links, 1 MiB paste, 20 MiB file and 2 MiB extracted limits with one-byte overflows. Assert fixed 400, 413 and 422 outcomes without prefixes. Require 422 for malformed encoding or NUL in MD/TXT, 400 for blank text or file, 413 for excess bytes.
  - Selected risk packs: schema and byte units, untrusted filenames, resource limits, ordering, privacy and errors. Vitest: bilingual literal input and inert links round trip. Empty or blank inputs and invalid paste yield 400 invalid-material, unsupported extension, malformed or NUL files yield 422 unsupported-material. Exercise exact and +1 byte at 1 MiB paste, 20 MiB raw file and 2 MiB extracted. Overflow gives 413 material-too-large before decoding at the raw limit.
  - Excluded: HTTP admission and duplicate fields belong to 31.1, full format routing to 29.1. No filesystem, shared state, release, configuration, auth, CLI, persistence or direct JSON change.

Suggested fixture level: expanded - Untrusted bytes and parser limits.

Minimal mergeable slice: atomic: Decoding without enforcing the byte and text bounds could return an invalid partial source.

## 24. Validate binary Word containers

- [x] 24.1 Inspect bounded compound-file Word streams under isolation. Accept genuine DOC regardless of generic MIME. Reject wrong containers, encryption, macros, malformed chains and path escapes before office execution.
  - Module: DOC reader
  - Current: A suffix cannot establish that an upload is a Word 97–2003 document.
  - After: 18.1, 22.1
  - Specs: document-intake
  - Outside: DOCX and page rendering.
  - Verify: Vitest DOC reader suite admits the genuine uppercase sample, rejects renamed DOCX, encrypted and macro content as unsupported-material, and refuses damaged recognized input as conversion-failed without opening a converter.
  - Selected risk packs: binary format, filesystem safety, process isolation, resource limits, privacy, errors and image packaging. Vitest: at exactly 20 MiB continue DOC validation, at one byte over return 413 material-too-large before parsing or Office. Admit real bilingual DOC (uppercase name, generic MIME independent), reject renamed DOCX, unrelated compound data, protected or macro content, traversal and damaged chains with fixed errors before Office. Run supervisor regression tests, native compile checks and deployment checks for image wiring.
  - Excluded: no HTTP or file picker (29.1 owns final extension routing), shared state change, migration, auth change, DOCX validation (25.1), or rendering (26.1–28.1).

Suggested fixture level: expanded - Untrusted binary format.

Minimal mergeable slice: atomic: The container and Word stream checks jointly distinguish DOC from unrelated compound files.

## 25. Admit bounded WordprocessingML packages

- [x] 25.1 Check the Word main document and package structure in isolation. Reject macros, encryption, escaping names and links. Count expanded bytes while reading entries, independently of declared sizes.
  - Module: DOCX reader
  - Current: ZIP headers and media types alone cannot validate Word inputs.
  - After: 18.1, 22.1
  - Specs: document-intake
  - Outside: DOC and Word rendering.
  - Verify: Vitest DOCX reader suite covers a genuine generic-MIME package, non-Word ZIP, paths outside the workspace, protected packages and damage. Exactly 2,048 entries and 128 MiB expanded pass those checks, the next entry or actual byte returns 413 without a partial package.
  - Selected risk packs: untrusted archive paths and links, XML and ZIP formats, resource limits, confidentiality, errors, native dependencies and packaging. Vitest: real bilingual DOCX under generic MIME passes, non-Word ZIP, traversal, links, missing main part and damage stop before Office. Macro and encrypted packages each give 422 unsupported-material without calling Office. Marked malformed XML gives 422 conversion-failed with no source, entry names or diagnostics in either output stream or supervisor error. Check exact and +1 at 20 MiB raw, 2,048 entries and 128 MiB total actual expansion including underreported sizes. Verify supervisor and DOC regressions, native build, docs and deployment wiring.
  - Excluded: no HTTP or filename routing (29.1), shared state, auth, migration or rendering change. Preserve existing DOC checks and launcher policy.

Suggested fixture level: expanded - Archive expansion and path safety.

Minimal mergeable slice: atomic: Inspecting package contents without expansion controls would expose unbounded input before admission.

## 26. Read complete PDF page text and tables

- [x] 26.1 In isolation check PDF content, encryption, physical page count and every page. Consume Poppler coordinates in reading orientation, retain recoverable paragraph, row, header and cell boundaries and flag uncertain order. Keep one-based blank page positions and bound aggregate text.
  - Module: PDF page reader
  - Current: There is no ordered paginated text reader.
  - After: 18.1, 22.1
  - Specs: document-intake
  - Outside: Image creation and Word conversion.
  - Verify: Vitest PDF page suite checks bilingual order, marked cells and blank pages, rejects protected or mismatched files, and discards earlier output on a damaged final page. Accept 100 pages and 2 MiB text, refuse the first excess with 413.
  - Selected risk packs: PDF format and page ordering, filesystem and process isolation, UTF-8 units, resource limits, confidentiality, error propagation and compatibility. Vitest: bilingual paragraphs, header and marked cells, rotation, ambiguous columns, retained blank pages, repeatability, damaged last page after valid text, wrong signature and encryption, abort and error redaction. Check exact and +1 byte at 20 MiB upload and 2 MiB aggregate text, 100 vs 101 pages. Excess returns 413 material-too-large. Recheck supervisor and native wiring if affected.
  - Excluded: no HTTP or UI, user auth, persistence, external OCR, image creation (27.1), Word conversion (28.1) or change to the shared slot policy.

Suggested fixture level: expanded - Document decoding and output limits.

Minimal mergeable slice: atomic: Page identity must survive text extraction for tables and blank pages to retain their source position.

## 27. Retain visual pages in reading order

- [x] 27.1 Use one full-page PNG or JPEG after any extractable text on each page with tables, raster content, graphics, scans or ambiguous classification. Preserve orientation and aspect ratio at 1600 pixels on the long edge. Skip proven blank pages and number parts from one.
  - Module: PDF evidence renderer
  - Current: Text extraction alone loses figures and scans.
  - After: 26.1
  - Specs: document-intake
  - Outside: External OCR and remote resources.
  - Verify: Vitest rendering suite compares all four ordered mixed-PDF parts across repeated conversions, including a scan without text. Check linear text alone, uncertain content, unreadable final render and exact 100-visual and 32 MiB pre-base64 bounds versus overflow, with no partial result.
  - Selected risk packs: image format and units, page order, filesystem and process isolation, resource limits, errors, privacy and release compatibility. Vitest: repeat T, TI, blank, scan as IDs 1–4 on pages 1,2,2,4. Include reliable text, rotated scan, vector on text, uncertain, table-only, blank, cancellation, late damage (422 conversion-failed with no details), 100 vs 101 visuals and 32 MiB vs one extra byte (413). Check native and image wiring where affected.
  - Excluded: no Word conversion, HTTP surface, user auth changes, OCR, model traffic, persistence, remote assets or UI.

Suggested fixture level: expanded - Binary rendering and memory bounds.

Minimal mergeable slice: atomic: Selection and placement of each rendered page determine whether the same page is omitted or counted twice.

## 28. Convert both admitted Word formats to PDF

- [x] 28.1 Use the confined LibreOffice converter with fixed fonts, locale, private profile and disabled active content and link updates. Hand the resulting PDF to the same page reader and renderer. Require a complete reproducible result.
  - Module: Office conversion adapter
  - Current: The PDF path cannot consume Word binaries.
  - After: 24.1, 25.1, 27.1
  - Specs: document-intake
  - Outside: Native file submission, PDF extraction rules and alternate conversion services.
  - Verify: Vitest office adapter suite routes both Word formats through the shared PDF path with the correct filter, rejects missing output and incomplete conversion with 422 conversion-failed and never returns a partial tree or raw diagnostic.
  - Selected risk packs: format compatibility, process isolation, path and profile safety, ordering, limits, confidentiality and failure handling. Vitest exercises both formats repeatedly through the shared path, fixed filter and private profile, complete ordered material, source rejection and overflow, missing, partial or invalid output, abort and late damage without prefix or leaked diagnostics. Accept a valid intermediate PDF larger than 20 MiB with an admitted source and workspace within 256 MiB. Workspace overflow returns 413 material-too-large with cleanup. Verify relevant native wiring and run offline smoke with the candidate when changed.
  - Excluded: no HTTP, auth change, persistence, external converter, native model upload, or new PDF reading policy.

Suggested fixture level: expanded - Untrusted conversion process and output handling.

Minimal mergeable slice: atomic: Both validated inputs share one conversion boundary and exactly one downstream PDF reader.

## 29. Expose a complete ordered material reader

- [x] 29.1 Route one paste or one file through the admitted reader by case-insensitive final extension and verified content. Reject unsupported or mixed input and stop at 20 MiB file or 1 MiB paste before buffering excess. Return complete ordered parts and measured totals for plan and run. Propagate cancellation and fixed errors.
  - Module: AI intake adapter
  - Current: The application port needs one concrete source-to-parts implementation.
  - After: 23.1, 27.1, 28.1
  - Specs: document-intake
  - Outside: Multipart control, model invocation and consent.
  - Verify: Vitest application-port contract suite verifies stable identities, byte totals, pages and visual counts on repeated reads of each format, blank and unknown input, streamed overflow, late damage and abort. No prefix, user text or filename escapes on failure. Treat binary input as opaque up to the format reader and verify 400 blank versus 422 malformed text files.
  - Selected risk packs: schema and byte units, untrusted filenames, streaming limits, ordering and cancellation, privacy, error propagation and compatibility. Vitest: repeat paste and all five file formats with stable IDs, source format, original bytes, physical pages, visual count and extracted UTF-8 textBytes including tables. Verify BOM and binary content, blank, unknown, mixed, malformed, abort, busy and late failure. Exact 1 MiB paste or 20 MiB file passes admission. One additional streamed byte returns 413 and stops before reading more or converting.
  - Excluded: multipart framing and auth belong to 31.1 and later HTTP slices. No model, consent, CLI, configuration, persistence, release or new filesystem paths.

Suggested fixture level: expanded - Parser dispatch and shared application boundary.

Minimal mergeable slice: atomic: A single dispatch contract prevents planning and execution from admitting different contents.

## 30. Prove real conversion without network access

- [x] 30.1 Provide a repeatable local disconnected rehearsal using the candidate app image and real reader with synthetic fixtures mounted only for the test. Record the candidate and results in the Epic. Block release on missing runtime assets, unstable conversion, unsafe execution or unreadable evidence. Add the reader phase using a test-only launcher for the compiled production intake port in the candidate image. Mount only the matching driver and synthetic corpus read-only. No HTTP route or host parser.
  - Module: Offline conversion rehearsal
  - Current: Injected reader tests cannot establish production-image fidelity or isolation.
  - After: 29.1
  - Specs: document-intake
  - Outside: Live inference, server deployment and authenticated HTTP flows.
  - Verify: After pnpm deploy:build, pnpm test:material-image reader runs the real intake port twice on all five formats, confirms identical ordered evidence and readable Chinese table and chart labels, no link fetch, macros or secret exposure, and empty workspaces after abort, timeout and restart. No host office tools or privileged access.
  - Selected risk packs: CLI and image configuration, filesystem mounts, process isolation, credentials, output identity, timeout and restart, release packaging and documentation. Run guardrails and deployment tests for bare and named phases, invalid or missing inputs and failed driver. Build with pnpm deploy:build, run pnpm test:material-image reader twice per fixture internally plus inventory and sandbox on the same disconnected candidate. Require expected text, readable bilingual visuals, identical order and content, no leaked markers or remaining jobs after completion, abort, timeout and restart.
  - Excluded: no HTTP, real user material, model, server, migrations, privileged mode, external tools on the host, production control surface or new deployment access.

Suggested fixture level: expanded - Real image qualification and transient data isolation.

Minimal mergeable slice: atomic: The release claim requires the actual packaged tools and application reader to operate together offline.

## 31. Bound multipart admission and validate the outline

- [x] 31.1 Add the streaming multipart reader for control and a single source, checking actual and declared body, part limits, exact fields, target, duplicate IDs, strict UTF-8 and cancellation without exposing raw errors. Decode control and paste only, treating file bytes as opaque. Measure compact canonical run control with plan echo and the projected multipart length before consent.
  - Module: Material request reader
  - Current: The import reader accepts strict JSON only.
  - After: 1.1
  - Specs: material-import, document-intake
  - Outside: Session and converter invocation.
  - Verify: Vitest request reader suite accepts exact limits and deep valid roots, refuses overflow by one, duplicates, malformed boundaries, missing or mixed sources and invalid node scopes without buffering excess bytes. Assert 400 for invalid UTF-8, NUL or blank paste and malformed control, preserving opaque file bytes for 422 handling downstream.
  - Selected risk packs: public request schema, filename handling, byte limits, ordering and cancellation, privacy, errors, JSON compatibility. Vitest: exact and one byte over declared and streamed 22 MiB body, 1 MiB paste/control, 20 MiB file and both projected limits. Excess gives 413 material-too-large with limit=control for control overflow. Missing media boundary gives 415, malformed framing, duplicate IDs, mixed sources, malformed control and paste give 400. Check opaque MD/TXT, full echo, deep valid/invalid targets and JSON Import regressions. A browser form preserves 会议.DOC and binary bytes. Marked malformed or failed streams reveal no filename, content or diagnostics. Abort while stalled stops pulls, releases the lock and returns no prefix or private reason.
  - Excluded: no file system, auth, converter, binding verification, provider, published route, database, CLI or deployment change. Session and HTTP publication follow in 33.1–35.1.

Suggested fixture level: expanded - Untrusted body and public schema.

Minimal mergeable slice: atomic: One framing parser must enforce both byte consumption and source cardinality.

## 32. Bind consent to a private provider snapshot

- [x] 32.1 Project destination kind, safe origin and model from the actual resolved configuration. Bind the echoed plan to session, effective credentials, endpoint, source and part identities, outline, scope and five-minute expiry under D3. Recheck before run, retaining no original or credentials beyond request scope.
  - Module: AI service resolution
  - Current: The service factory resolves a model but issues no plan identity.
  - After: 1.1
  - Specs: material-import
  - Outside: Multipart parsing and conversion.
  - Verify: Vitest consent suite proves same-input acceptance before expiry, rejection at expiry or after restart, same-origin path or key rotation, equal-length file substitution, owner change and altered cost, with no private fields in output.
  - Selected risk packs: session and credential confidentiality, destination selection, plan identity and expiry, compatibility, schema and errors. Vitest: same inputs at issuance and +299999 ms pass, +300000 ms and restart fail. Reject changed session, owner, same-origin path, key, provider, scope, target, outline, equal-size source, changed part/order or counts and altered costs as stale. Verify destination redaction, deep outlines, provider precedence and unavailable states with zero live calls. Run existing service tests and scoped coverage.
  - Excluded: no HTTP publication, new client flow, converter, credential persistence, new config or provider invocation. Existing account and provider contracts stay in force.

Suggested fixture level: expanded - Identity and confidential settings.

Minimal mergeable slice: atomic: Public disclosure and private identity must be tested together to detect incomplete binding.

## 33. Prepare a material plan without sending a model request

- [x] 33.1 Combine input reader, isolated extraction, resolved service and planner into the no-store plan response. Account for a single segment plus synthesis, exact call ceilings and plan-time failures, returning no material to the client.
  - Module: Material application orchestration
  - Current: Direct JSON Import starts without a consent response.
  - After: 31.1, 32.1, 29.1, 12.1
  - Specs: material-import, ai-context-budget
  - Outside: Run streaming and browser presentation.
  - Verify: Vitest plan handler suite proves zero model calls, correct counts and cost for whole and segmented sources, rejects conversion, unavailable settings and impossible budgets without retained artifacts. Exact projected run control and framing limits pass, one byte over either gives 413 before consent. Control overflow identifies limit=control.
  - Selected risk packs: public schema, resource and call limits, selection and session privacy, errors, cancellation and compatibility. Vitest covers map and node, whole paste and visual files, single and multiple segments, 200 no-store disclosure and zero provider calls. Reject malformed input, unavailable service or settings (503), conversion failures, cancellation and impossible budgets without a plan. Use marked source text, filename, endpoint and session. All successes and failures are no-store with neither private markers nor underlying diagnostics in the response or logs. Projected control and body pass at 1 and 22 MiB, excess by one gives 413 with limit=control only on control overflow. Verify JSON Import regressions.
  - Excluded: no public route, session middleware, persistence, new filesystem rules, run streaming, UI or live provider work.

Suggested fixture level: expanded - Untrusted source and provider boundary.

Minimal mergeable slice: atomic: A plan is observable only after extraction, budgeting and disclosure agree.

## 34. Confirm and stream a bound material run

- [x] 34.1 Recompute intake and plan for run, reject stale or expired consent before provider contact. Emit Import SSE with fixed errors, stage file and segmented output until success and cancel all work on disconnect. Keep whole-paste streaming and private diagnostics.
  - Module: Material HTTP handler
  - Current: AI streams have no confirmed preparation phase.
  - After: 33.1, 13.1, 14.1, 15.1, 17.1
  - Specs: material-import, ai-provider
  - Outside: Route publication and editor state.
  - Verify: Vitest handler suite checks 409 without calls, one terminal outcome, unsupported modality, failed middle segment with zero ops, prompt cancellation, no raw markers in errors or logs and no direct JSON regression.
  - Selected risk packs: billing and consent, stream ordering, cancellation, resource limits, session confidentiality, errors and compatibility. Vitest: changed material, owner or service, edited costs and expired binding return no-store 409 before calls. Confirmed run gives 200 SSE with ops and one done including truncation. Check whole paste progress, file and single/multi-segment success, unsupported images, missing evidence, middle failure, timeout, both disconnect paths, no private markers in errors or logs and JSON Import/Chat regressions. After successful extraction, oversized synthesis notes must yield one material-too-large SSE error, zero ops, no synthesis call and no retry. Use only mock or recorded providers.
  - Excluded: no new route, OpenAPI publication (35.1), browser state or live provider work.

Suggested fixture level: expanded - Billing, stream state and cancellation.

Minimal mergeable slice: atomic: Consent and stream admission must be exercised together to exclude a pre-check call.

## 35. Publish the authenticated material endpoint and contract

- [x] 35.1 Expose POST /api/ai/material with plan and run on the same route. Enforce media type, session, mandatory matching binding and cross-site refusal before body. Publish OpenAPI, snapshot, Hurl and key-route registration atomically per AGENTS.md. Cover no-store and every documented error. Include plan echo size, strategy, encoding errors by part and limit=control in the published schemas and fixtures.
  - Module: Material public API
  - Current: No authenticated multipart material endpoint is published.
  - After: 34.1, 30.1
  - Specs: material-import
  - Outside: Provider changes, deployment and UI.
  - Verify: pnpm smoke on the mock verification server exercises 415, 401, 403, 400, 413, valid plan, changed and expired binding refusal where deterministic, successful run and terminal failures. Require the repository API gates alongside this smoke path.
  - Selected risk packs: public API, origin and session security, credentials and privacy, request and event schemas, errors, byte and call limits, compatibility, documentation and release. Vitest: same-origin reverse proxy succeeds. With valid credentials and binding, cross-site even with forged forwarded headers returns 403 before body. Cross-origin OPTIONS returns 403 without CORS. Missing or wrong binding gives 401 before body while existing JSON callers may omit it. Cover unreadable body on admission failures, successful plan and confirmed run, 409 mismatch/expiry, 400/413 including control limit, 422 format and conversion, 503 busy or unavailable, safe 500, terminal failures and no-store. Run pnpm test:integration, pnpm smoke (415, 401, 403, 400, 413, valid plan, deterministic stale, SSE success and error), pnpm test:contract and pnpm test:guardrails. Record exits and evidence for each, plus docs and strict spec checks.
  - Excluded: no provider changes, deployment or editor UI. No paid traffic or real material.

Suggested fixture level: expanded - Public authentication boundary and schema.

Minimal mergeable slice: atomic: Publishing a route without its required registration, smoke and schema would leave an invalid API release.

## 36. Accept optional layout on the map envelope

- [x] 36.1 Extend MindMap and parseMindMap with optional layout LR, TB or BOTH. Preserve absence without rewriting a map. Keep node fields strict.
  - Module: MindMap domain reader
  - Current: The strict schema-1 parser has no direction field.
  - After: 1.1
  - Specs: map-persistence
  - Outside: Preference writes and extra TreeOps.
  - Verify: Vitest map parser suite reads all three values and old maps unchanged and rejects null, wrong case, unknown direction, node layout and duplicate IDs.
  - Selected risk packs: persisted schema, legacy compatibility, validation errors and field ownership. Vitest parses old maps without inserting layout, round-trips each explicit value and rejects null, undefined, numbers, wrong case, unknown direction, layout on primary, nested or floating nodes and duplicate IDs across trees. Verify affected consumers and types.
  - Excluded: no preference writes, TreeOp, UI rendering, migration, auth, dependencies or new endpoint. Published schema follows in 37.1, repository proof in 38.1.

Suggested fixture level: expanded - Persisted schema compatibility.

Minimal mergeable slice: atomic: An optional field must be accepted by both the type and the single runtime reader.

## 37. Publish the map layout wire contract

- [x] 37.1 Expose the optional string enum on the shared schema-1 map used by save, read and restore. Refresh the contract snapshot and retain the invalid-map error contract.
  - Module: Map HTTP schema
  - Current: The published map shape omits layout.
  - After: 36.1
  - Specs: map-persistence, map-versions
  - Outside: New endpoints, nodes and version payload fields.
  - Verify: pnpm test:contract verifies the shared map shape allows omission and exactly LR, TB and BOTH, with no change to node shape or schema version.
  - Selected risk packs: public schema, field ownership, backwards compatibility, documentation and errors. Run pnpm test:contract for exact optional enum, schema number 1, unchanged strict nodes and version fields, GET/PUT/restore references and invalid-map. Require byte-identical snapshot, current domain regression tests and documentation checks.
  - Excluded: no change to routes, runtime behavior, auth, limits, persistence logic, node or version fields. PostgreSQL evidence is 38.1.

Suggested fixture level: expanded - Public map schema.

Minimal mergeable slice: atomic: The published field and recorded snapshot constitute one wire contract.

## 38. Prove map preference isolation and restore on PostgreSQL

- [x] 38.1 Exercise the real repository with two owners. Preserve layout through save, rename and restore. Keep incoming updatedAt on save and rename, stamp a fresh server time on restore. Retain roots-only comparison and existing version window without migration.
  - Module: Account map repository
  - Current: The JSONB store compares roots for snapshots but has no layout regression proof.
  - After: 36.1
  - Specs: map-versions, map-persistence
  - Outside: Editor undo and UI.
  - Verify: pnpm test:integration proves layout plus title alone takes no snapshot, a mixed roots write a minute later still snapshots previous roots, restore preserves BOTH or absence, and another owner cannot read or change the preference. Verify restore response, subsequent GET and list order reflect the fresh server timestamp.
  - Selected risk packs: owner isolation, persisted JSON, timestamps, version ordering and retention, compatibility and failure behavior. pnpm test:integration on real local PostgreSQL 16 proves no version for layout-only or layout plus rename. A mixed roots and layout save one minute later still snapshots the overwritten roots. Preserve the 10-minute rule and 20-version retention, confirm restore for BOTH and absence, verify list order and isolation for two users. Run contract and type checks.
  - Excluded: no migration, new route, browser UI, editor undo or added runtime preference logic.

Suggested fixture level: expanded - RLS and snapshot retention.

Minimal mergeable slice: atomic: Only a full save-to-restore sequence detects accidental consumption of the version window.

## 39. Save an effective direction outside undo history

- [x] 39.1 Set effective layout through the existing metadata and ordered autosave path. Default omission to LR. Preserve selection, collapse, undo and redo. Block changes under existing editor locks and handle the 1 MiB save bound.
  - Module: Editor map state
  - Current: The application saves title metadata without a layout action.
  - After: 36.1
  - Specs: map-persistence
  - Outside: Rendering and menu placement.
  - Verify: Vitest editor store suite proves identical choices do nothing, switching twice 200 ms apart saves only the last value after 500 ms, retry retains it and tree undo/redo never reverts it.
  - Selected risk packs: shared editor state, locks and ordering, persisted compatibility, byte limits, errors and retry. Vitest: omitted LR and same explicit choices do nothing. Two switches 200 ms apart save only the latest 500 ms after the second. Preserve selection and collapse. Undo, switch and redo without restoring stale metadata. Check no map and locked states, outstanding writes, retry with current layout and the 1 MiB save boundary including one byte over. Verify affected consumers and existing autosave tests.
  - Excluded: no selector, viewport, geometry, route change or new TreeOp. Gesture and menu-owned locks follow in 45.1 and 48.1.

Suggested fixture level: expanded - Shared editor state and ordered writes.

Minimal mergeable slice: atomic: The action and persistence notification must agree on what constitutes a change.

## 40. Lay out measured trees from top to bottom

- [x] 40.1 Extend layoutForest with TB, preserving LR defaults. Compute downward positions and facing-edge orientation using measured width and height or the wrapping estimate, per visible tree.
  - Module: Map forest geometry
  - Current: The shared layout function accepts only LR.
  - After: 36.1
  - Specs: canvas-layout
  - Outside: Bilateral sides and UI rendering.
  - Verify: Vitest forest layout suite places unequal siblings left to right, leaves upright wrapped titles clear at every depth, hides collapsed descendants and fixes primary and floating anchors with deterministic LR results.
  - Selected risk packs: geometry and order, shared layout schema, compatibility, invalid sizes and resource bounds. Vitest compares deterministic LR, TB with uneven measurements, wrapped CJK and Latin text, collapsed subtrees, incomplete measurements, custom gap, facing edges, bounds and negative floating anchors. In TB invalid measurements use the wrapped estimate and non-finite floating anchors fail. Confirm input unchanged and exercise existing consumers. Check geometry and size bounds here. Task 72.1 owns the 500-node production performance walk.
  - Excluded: no selector, UI rendering, bilateral placement, persistence, auth, network or new packages. Canvas, drag and exports consume the projection in later slices.

Suggested fixture level: compact - Pure coordinate calculation.

Minimal mergeable slice: atomic: One axis projection needs both measured dimensions to prevent overlap.

## 41. Alternate outward branches from each root

- [x] 41.1 Extend the shared projection to BOTH. Send one-based odd children right and even left, retain the side at depth, restart at each floating root and preserve forest traversal order.
  - Module: Map forest geometry
  - Current: A tree advances on one axis in one direction.
  - After: 40.1
  - Specs: canvas-layout
  - Outside: User side assignment and inter-tree collision avoidance.
  - Verify: Vitest forest layout suite checks A/C right and B/D left, mirrored child edges, edit and undo reindexing, collapse stability, no overlap within one tree and fixed anchors when trees overlap.
  - Selected risk packs: shared geometry, branch ordering, compatibility, bounds and invalid input. Vitest checks alternating siblings, descendants and facing sides, repeated roots and fixed anchors, collapsed siblings/roots, odd and single-child cases, invalid measurements and non-finite anchors, deterministic order and bounds, deletion and undo, LR/TB and downstream regressions.
  - Excluded: no UI, persistence, user-assigned sides, inter-tree collision avoidance or external dependencies. Task 72.1 owns production performance.

Suggested fixture level: compact - Pure branch projection.

Minimal mergeable slice: atomic: Root partition and descendant orientation are one invariant of the measured forest.

## 42. Orient canvas edges and collapse controls

- [x] 42.1 Consume the map direction and shared edge orientation. Connect facing midpoints with correct handles on both sides of a root. Keep one exterior collapse control below in TB, outward on bilateral branches and right on LR and bilateral roots.
  - Module: Canvas node rendering
  - Current: React Flow uses fixed left and right handles and an LR layout.
  - After: 41.1
  - Specs: canvas-layout, canvas-editing
  - Outside: Fitting the viewport and exporting images.
  - Verify: Vitest canvas render suite checks measured incoming and outgoing handle sides for mixed depths, control placement, collapse counts, unchanged selection and logical keyboard navigation across all directions.
  - Selected risk packs: shared renderer, measurement and ordering, interactions, accessibility and compatibility. Vitest covers measured incoming and outgoing edges, both root handles, control position and counts, selection, collapse and keyboard navigation in LR, TB and BOTH. Playwright loads saved layouts and checks visible edges and controls in the actual DOM with screenshots and zero console errors. Run affected layout and canvas suites and pnpm e2e.
  - Excluded: no selector, viewport fitting (43.1), drag order (44.1), gesture lifecycle (45.1), image export or network calls.

Suggested fixture level: expanded - Shared canvas renderer.

Minimal mergeable slice: atomic: Endpoint assignment and control placement must use the same per-node projection.

## 43. Fit visible trees once after a direction change

- [x] 43.1 Reuse padded measured fitting after an effective change. Preserve motion preferences and supersede pending fits on another switch, manual pan or zoom, map replacement or unmount.
  - Module: Canvas viewport lifecycle
  - Current: Measured auto-fit is tied to opening a map.
  - After: 42.1
  - Specs: canvas-layout
  - Outside: Changing stored positions or zoom metadata.
  - Verify: Vitest viewport lifecycle suite centres visible bounds with 25–100% clamps, cancels late measurements after navigation and ignores same-choice selection and ordinary edits.
  - Selected risk packs: measurement timing, cancellation, geometry bounds, shared state, compatibility and motion preferences. Vitest checks centre, padding, normal zoom and both limits with all visible trees, one fit per effective change, rapid supersession, cancellation by manual navigation, replacement and unmount, no fit on ordinary edits, LR omission or same choice. Verify motion and opening regressions. Playwright plus screenshot and zero console errors for the canvas.
  - Excluded: no stored positions or viewport metadata, direction menu (48.1), drag ranking, export or external services.

Suggested fixture level: expanded - Concurrent measurement callbacks.

Minimal mergeable slice: atomic: The trigger and cancellation token jointly prevent delayed viewport jumps.

## 44. Order dragged members by active projection

- [x] 44.1 Rank normalised top-most members by x then y in TB and y then x in LR and BOTH, breaking ties by forest preorder. Reuse this order for append and detach with current measured boxes.
  - Module: Map group drop planning
  - Current: A captured group uses y then x in every case.
  - After: 41.1
  - Specs: canvas-editing
  - Outside: Pointer event lifecycle.
  - Verify: Vitest drop suite checks conflicting axes, exact ties with reversed selection, offsets on detach, left-branch reattachment, illegal targets and one undo restoring original indices.
  - Selected risk packs: ordering, measured coordinates, refusal and compatibility. Vitest compares reversed selection and coincident top-lefts, contrasting x/y and secondary axes across LR, omission, TB and BOTH. Keep topmost selection in forest preorder for ties. Verify identical order on append and detach, measured hit tests, pointer offsets, mirrored branch moves, illegal targets and one grouped undo restoring original indices. Preserve current drag snapshot and TreeOp contracts.
  - Excluded: no new state, schema, network, auth, resource limits or persistence. Pointer and touch lifecycle follow in 45.1.

Suggested fixture level: compact - Pure drop ordering.

Minimal mergeable slice: atomic: Both outcomes consume the same captured order and cannot independently redefine it.

## 45. Cancel gestures on superseded geometry

- [x] 45.1 Bind the pointer and touch gesture to the captured map and projection. Refuse switching during a live drag and cancel stale release on replacement or reflow without dispatch.
  - Module: Canvas drag lifecycle
  - Current: Existing gesture cancellation has no direction-switch coverage.
  - After: 42.1, 44.1
  - Specs: canvas-editing
  - Outside: Reordering algorithm and new shortcuts.
  - Verify: Vitest canvas gesture suite proves a late pointer or touch end changes neither map nor history and a subsequent valid gesture still works.
  - Selected risk packs: gesture ownership, ordering and stale events, cancellation, interaction compatibility and errors. Vitest covers live refusal, stale stop on replacement and reflow for pointer and touch, cancellation, teardown, new valid gesture and one undo. Exercise normal and refused drops, absence of stale save or history and direction switch after release. Playwright verifies drag and touch with screenshot evidence and no console errors. Run pnpm e2e.
  - Excluded: no new shortcuts, menu design, drop algorithm, schema or persistence changes. Selector presentation follows in 48.1.

Suggested fixture level: expanded - Gesture ownership and stale release.

Minimal mergeable slice: atomic: Capture and release checks must refer to the same gesture for cancellation to be observable.

## 46. Use oriented expanded geometry for image export

- [x] 46.1 Feed the unsaved map direction and fully expanded sizes through the existing ACL. Return oriented edge geometry for SVG and its PNG source. Use midpoint control coordinates along the advancing axis and preserve anchored bounds.
  - Module: Export image projection
  - Current: The read-only ACL supplies LR and the SVG serializer always curves horizontally.
  - After: 41.1
  - Specs: map-export, canvas-layout
  - Outside: Changing raster scales or structural order.
  - Verify: Vitest image export suite checks horizontal, mirrored and vertical cubic endpoints and controls, padded negative bounds, hidden descendants, overlapping trees and an unmodified input map.
  - Selected risk packs: export schema and order, coordinate units, image compatibility, confidentiality, geometry errors and resource bounds. Vitest checks exact horizontal, left and vertical cubic paths, sizes, 24 px padding, negative anchors and overlapping expanded roots, omitted LR parity, invalid measurement and unchanged input. Verify PNG consumes the same SVG, existing size limits and absence of notes and controls. Run affected export and layout suites.
  - Excluded: no raster scale changes, diagram repositioning, structural exports, model, new API or persisted data. Browser switch and download walk follows at 50.1.

Suggested fixture level: expanded - Image format and ACL contract.

Minimal mergeable slice: atomic: Returning new positions without matching path endpoints would publish disconnected images.

## 47. Prove structural export order stays stable

- [x] 47.1 Add a shared Markdown and OPML contract fixture with interleaved bilateral children, notes, collapsed descendants and floating roots. Assert identical bytes for omission, LR, TB and BOTH.
  - Module: Structural export contract
  - Current: Existing text exports have no cross-direction equality case.
  - After: 36.1
  - Specs: map-export
  - Outside: Image geometry and layout metadata in emitted text.
  - Verify: Vitest structural export suite compares each format byte-for-byte to its original tree-order expectation for the same forest in all directions.
  - Selected risk packs: public file formats, ordering, compatibility and encoding. Vitest asserts full UTF-8 byte equality for both formats against fixed expectations in each direction and rejects a controlled reordered or incomplete comparison. Run existing structural suites, typecheck and boundaries.
  - Excluded: no image geometry, runtime change, network, storage, auth or new dependency. Existing error handling is unchanged.

Suggested fixture level: expanded - Published file compatibility.

Minimal mergeable slice: atomic: Only comparisons against the identical input in every direction detect side-based regrouping.

## 48. Expose the saved layout selector in the editor

- [x] 48.1 Add 视图与操作 after 版本 at 640 px and above and immediately before 导出 and 版本 inside 更多 below it. Wire mutually exclusive LR, TB and BOTH choices, active mark, focus return and busy guards. Keep layout available without AI. Sync the published LR-only limitation. Update both exact user and admin overflow menu assertions and desktop geometry checks in the same cutover.
  - Module: Responsive editor menu
  - Current: No layout selector exists in either header.
  - After: 37.1, 38.1, 39.1, 43.1, 45.1, 46.1, 47.1
  - Specs: editor-chrome, map-persistence, canvas-layout
  - Outside: Other menu actions and new layout modes.
  - Verify: pnpm e2e proves exact ordinary and administrator menu order at 390 px with 视图与操作 immediately before the final 导出 and 版本, keyboard focus return, geometry at 640 and 1280 px, busy guards and AI-unavailable access to manual layouts.
  - Selected risk packs: public UI, focus and keyboard access, responsive geometry, editor busy state, persistence compatibility and documentation. Vitest and Playwright verify exact order, active states for all layouts, keyboard operation, Escape and focus return on both widths, busy and unavailable cases, saved direction and unchanged prior controls. Run pnpm e2e with screenshots at 390, 640 and 1280, no unexpected console errors, docs and affected coverage.
  - Excluded: no regeneration action yet (65.1), new layout algorithms, new route or AI calls. Cross-browser persistence and real export walks follow in 49.1 and 50.1.

Suggested fixture level: expanded - Public editor command and shared state.

Minimal mergeable slice: atomic: Both widths share one selector that must never enable an unavailable projection.

## 49. Walk layout persistence across browsers

- [x] 49.1 Add a mock-provider Playwright walk from an old map through measured relayout, autosave, reload in another browser context, a content edit and version restore. Include a second map as control.
  - Module: Editor layout browser acceptance
  - Current: No browser test exercises a persisted direction.
  - After: 48.1
  - Specs: map-persistence, map-versions, canvas-layout, editor-chrome
  - Outside: Image download and performance profiling.
  - Verify: pnpm e2e shows the second client sees BOTH, a separate map stays LR, restoring an earlier tree retains BOTH, no layout-only snapshot appears, and screenshots cover both widths with no new console errors.
  - Selected risk packs: cross-client isolation, ordering, saved state, restore, UI compatibility, timing and evidence privacy. pnpm e2e with mock: old LR to BOTH, saved geometry in an independent browser, second map unchanged LR, zero layout-only snapshots, real content edit creates a version, restore retains BOTH and the earlier roots on subsequent read. Inspect narrow and desktop screenshots and require zero unexpected browser errors.
  - Excluded: no production edits, image download checks, performance claims or real models. Account isolation at repository level was covered by 38.1.

Suggested fixture level: expanded - Persistent state across sessions.

Minimal mergeable slice: atomic: The evidence depends on observing one saved preference from another independently opened client.

## 50. Verify image downloads follow unsaved direction

- [x] 50.1 Exercise SVG and PNG downloads immediately after switching direction with a collapsed branch and floating tree. Compare oriented node positions and visible descendants to the expanded fixture.
  - Module: Editor export browser acceptance
  - Current: Existing download coverage lacks a layout switch before save.
  - After: 48.1
  - Specs: map-export
  - Outside: Changing the export format or benchmark.
  - Verify: pnpm e2e confirms both downloads include a hidden left descendant in BOTH and place it below its parent in TB before save completion, with screenshot evidence and no new console errors.
  - Selected risk packs: file IO, coordinate units, pending writes and ordering, format compatibility, resource cleanup and error visibility. pnpm e2e with mock: hold saves after switching from LR. In BOTH assert A and C right, B left, hidden D further left. In TB assert A, B, C below the root in order and D below B. Check both images for each direction with floating tree and bounds, verify the editor still hides D and saves resume. Inspect screenshots and require no unexpected browser errors.
  - Excluded: test-only, no changes to production, format, benchmark, authentication, packaging or configuration.

Suggested fixture level: expanded - Downloaded files and unsaved state.

Minimal mergeable slice: atomic: The paired downloads must use the same transient editor state to reveal disagreement.

## 51. Plan one material source through AiSource

- [x] 51.1 Extend AiSource with typed material planning and a cancellable multipart plan request carrying one file or unchanged UTF-8 paste, session binding, scope, target, title and outline. Validate the entire no-store plan response before disclosure. Validate strategy even for one segment. Require preflight of the echoed run control size, refuse an impossible run before consent.
  - Module: Map HTTP planning adapter
  - Current: Editor imports use a single JSON request.
  - After: 35.1
  - Specs: material-import, text-import
  - Outside: Run stream and server parsing.
  - Verify: Vitest HTTP adapter suite verifies both scopes, exact paste line breaks, omitted notes, layout and positions, no simultaneous sources, boundary limits, malformed plans, aborted reads and no implicit run.
  - Selected risk packs: multipart encoding and byte limits, session privacy, response schema and consistency, cancellation, error propagation and JSON compatibility. Vitest at HttpAiSource with map and node, file and mixed-newline paste. Reject dual or missing sources and invalid target. Cover inclusive 1 MiB paste/control, 20 MiB file and 22 MiB body ceilings and overflow, especially echoed run control. Reject malformed and mismatched plans, missing binding, redirects and aborted reads without a second fetch. Run existing JSON adapter tests, typecheck and boundaries.
  - Excluded: no run stream, model traffic, server behavior changes, UI cutover, storage, release or configuration. Retain direct JSON Import.

Suggested fixture level: expanded - Authenticated file transfer.

Minimal mergeable slice: atomic: Encoding and response validation form one plan exchange.

## 52. Run exactly the confirmed material plan

- [ ] 52.1 Echo the full plan and same source and target in a single bound multipart run. Reuse the SSE reader for validated ops and one terminal outcome, propagating material codes and abort without retry or redirects. Serialize compact canonical run control and preserve framing length across the two submissions.
  - Module: Map HTTP streaming adapter
  - Current: A JSON import carries neither source identity nor consent.
  - After: 51.1
  - Specs: material-import, text-import
  - Outside: Confirmation UI and model orchestration.
  - Verify: Vitest HTTP adapter suite verifies unchanged plan and bytes, stale 409, 401, 403, 415, material SSE faults, malformed events, missing done and cancellation all terminate without a second request.

Suggested fixture level: expanded - Stream and credential boundary.

Minimal mergeable slice: atomic: The run is correct only if the confirmed input and terminal stream belong to one request.

## 53. Reserve the editor through disclosure

- [ ] 53.1 Reserve the captured visit, account, target, revision and source through prepare and consent. Reject competing edits or AI, release on cancel, change, failure or unavailable status and transfer once to the ordinary AI lock on explicit confirmation.
  - Module: Editor import admission
  - Current: The store gates only an active import session.
  - After: 52.1
  - Specs: text-import, material-import
  - Outside: Transport and visual controls.
  - Verify: Vitest controlled AiSource store suite covers stale or late plans, pagehide, changed owner or target, repeated submit and confirmation, cancellation, lock release and a single run with header Stop state.

Suggested fixture level: expanded - Concurrent edits and private sources.

Minimal mergeable slice: atomic: Reservation and handoff need a single owner across cancellation and double submission.

## 54. Publish complete material batches as one edit

- [ ] 54.1 Stage file and segmented runs through the reducer. On successful done measure the full UTF-8 save envelope including pending title, timestamp, layout and retained trees. Commit through one import group, preserve cap warnings, and leave ordinary whole pastes streaming.
  - Module: Editor import session
  - Current: Pasted ops become live as they arrive.
  - After: 53.1, 36.1
  - Specs: text-import, material-import, map-persistence
  - Outside: Replacement previews and provider segmentation.
  - Verify: Vitest import-session suite accepts 1048576 bytes, rejects 1048577, checks map rename versus custom title, node append and expansion, exact undo and redo, deferred autosave, and no mutation on failed, interrupted or stale batches while stopped whole pastes keep applied ops.

Suggested fixture level: expanded - Atomic history and saveability.

Minimal mergeable slice: atomic: The projected envelope and reversible group must describe exactly the same tree before publication.

## 55. Explain material failures without resubmission

- [ ] 55.1 Map every material admission and terminal error to the Chinese recovery action in text-import, including excessive projected save size. Preserve existing expiry, unavailable and interrupted-paste treatment.
  - Module: Editor import notices
  - Current: Import notices know only shared JSON and streaming failures.
  - After: 52.1
  - Specs: text-import, material-import
  - Outside: Settings changes and automatic retries.
  - Verify: Vitest notice suite checks every typed code, stale consent, conversion and visual failures, 403 and 415, preserving shared notices and excluding raw diagnostics or source markers. 413 limit=control advises reducing the outline rather than the source.

Suggested fixture level: compact - Local error presentation.

Minimal mergeable slice: atomic: One exhaustive notice mapping closes the new error union.

## 56. Choose one file or paste in the shared input

- [ ] 56.1 Provide one reusable accessible selector for DOC, DOCX, MD, PDF and TXT or unrestricted paste. Display the active filename and remove action, preserve the draft on picker cancellation and block empty or unavailable submission without uploading on selection.
  - Module: Material source control
  - Current: The two forms only accept text.
  - After: 1.1
  - Specs: text-import, document-intake
  - Outside: Conversion and consent.
  - Verify: Vitest component suite checks each format, blank input, picker cancel, switching and removing a file, keyboard operation, disabled state and exactly one active source with no request on selection.

Suggested fixture level: expanded - Local file ownership.

Minimal mergeable slice: atomic: Picker, removal and paste must share the same mutually exclusive selection state.

## 57. Present material disclosure and cancellation

- [ ] 57.1 Display plan destination, scope, outline inclusion, source range, format, size, visual count and need, strategy, segment and maximum call counts. Require explicit consent. Cover waiting, cancel and failure within one modal focus boundary.
  - Module: Material confirmation control
  - Current: Submitting text previously started inference immediately.
  - After: 51.1, 55.1
  - Specs: material-import, text-import
  - Outside: Form composition and binding generation.
  - Verify: Vitest component suite verifies all fields, extra time and cost warning even for a segmented strategy with one segment, non-composing Escape, IME, duplicate confirmation and no run on dismissal.

Suggested fixture level: expanded - Consent controls data disclosure.

Minimal mergeable slice: atomic: The displayed disclosure and confirm action must use the same immutable plan.

## 58. Switch both editor imports to confirmed material

- [ ] 58.1 Cut both entries over together to the shared selector, plan, consent and confirmed run. Preserve topic defaults, right-click targeting, keyboard focus, busy and unavailable states. Remove obsolete editor JSON calls, retain the direct server API, synchronise existing import walks, narrow-header and chat drawer run holds with this cutover.
  - Module: Editor import composition
  - Current: The empty form and right-click dialog directly invoke text import.
  - After: 54.1, 56.1, 57.1
  - Specs: topic-generation, text-import, material-import
  - Outside: API behavior, new model traffic and standalone regression additions.
  - Verify: pnpm e2e on the integration head proves both entries disclose before run, return focus on cancel, retain whole-paste Stop, undo and save, and keep narrow drawer and header controls working with run held after planning. Collect screenshots and zero unexpected errors.

Suggested fixture level: expanded - Shared editor entry and caller migration.

Minimal mergeable slice: atomic: One cutover removes the old client and updates dependent walks without exposing two incompatible submission protocols.

## 59. Verify the opt-in visit under mock after consent

- [ ] 59.1 Migrate the entire opt-in platform caller from direct JSON to one plan, visible confirmation and one whole material run. Update response waits and exact request lists, retaining Generate, Grow and Chat counts. Pin the plan versus run response accounting in the migrated visit. Verify a single whole-paste run after confirmation with the same timing, save and session evidence. Treat unexpected segmentation as a stop before AI submission.
  - Module: Platform live acceptance harness
  - Current: The live walk counted one JSON import response.
  - After: 58.1
  - Specs: material-import, text-import
  - Outside: Paid invocations, retry loops and user-provider mode changes.
  - Verify: AI_PROVIDER=mock pnpm e2e:live completes one Generate, one Expand, one Import and one Chat with a non-billable plan, no compaction or extra run and unchanged topic thresholds.

Suggested fixture level: expanded - Paid run-size guard.

Minimal mergeable slice: atomic: Plan and run must be counted within the same opt-in walkthrough.

## 60. Exercise material consent and rollback in the browser

- [ ] 60.1 Exercise a single supported text file through empty and floating-node scopes with the mock, including picker cancellation, target focus, rejected consent, stale and unsupported responses, interrupted delivery and persisted success.
  - Module: Material Playwright walk
  - Current: The browser walks cover pasted text only.
  - After: 58.1
  - Specs: material-import, text-import
  - Outside: Offline converter qualification and owner quality scoring.
  - Verify: pnpm verify-ui "M7 material" proves one confirmed run, cancellation with no model work, no partial save after interrupted staged delivery, one undo, reload with no persisted source, screenshots and zero unexpected errors at 390 and 1440 px.

Suggested fixture level: compact - Isolated browser regression evidence.

Minimal mergeable slice: atomic: One visit compares cancelled and successful delivery against the same stored map.

## 61. Confine reusable material to one editor visit

- [ ] 61.1 Keep only the latest explicitly consented paste or file in visit memory. Require fresh planning on reuse and clear the source and all pending drafts on map or account change, logout, expiry, pagehide or unmount.
  - Module: Editor source lifetime
  - Current: No material can be reused for another request.
  - After: 58.1
  - Specs: tree-regeneration, material-import
  - Outside: Saved document fields, logging and source libraries.
  - Verify: Vitest editor lifecycle suite verifies replacement only on consent, cancellation preserves the previous selection for reuse, no history or persistence payload contains it and every exit clears references even on restored browser visits.

Suggested fixture level: expanded - Private cross-session data.

Minimal mergeable slice: atomic: Retention and purge must launch together to avoid leaking other users’ material.

## 62. Build a detached main-tree candidate

- [ ] 62.1 Use the exclusive session lock and an isolated primary root with the existing Generate or fresh map-scope material flow. Capture ownership and revision. Stage validated ops without exposing them to history, saves, export or undo-and-retry. Only complete untruncated candidates with children are eligible.
  - Module: Editor regeneration session
  - Current: Generate and Import publish to the live map.
  - After: 61.1, 54.1
  - Specs: tree-regeneration, topic-generation, text-import
  - Outside: Replacing live roots or rendering the preview.
  - Verify: Vitest controlled AiSource suite verifies detached input without old branches, topic and material titles, fresh consent on reuse, concurrent actions blocked, pending saves allowed and empty, invalid, stale, stopped, late, truncated or interrupted output discarded with no live edits. A timed-out paste preview drops the entire draft after the 120 s idle limit.

Suggested fixture level: expanded - Asynchronous isolation.

Minimal mergeable slice: atomic: The attempt identity must cover admission through terminal validation to exclude late callbacks.

## 63. Commit a confirmed main tree reversibly

- [ ] 63.1 Recheck candidate, account, visit, map, root and content revision. Validate retained IDs and projected save size. Apply update_node and replace_children in one group, expand and select the root, retain identity, notes, colour, floating trees, title, layout and chat. Use normal autosave and retry.
  - Module: Editor replacement history
  - Current: The reducer can update nodes and replace children but no preview commits them together.
  - After: 62.1, 36.1
  - Specs: tree-regeneration, text-import, map-persistence
  - Outside: Candidate generation and modal controls.
  - Verify: Vitest editor history suite covers double confirmation, intervening edits or restore, collisions, failed second op and oversized saves without redo loss, exact undo including collapse, identical redo IDs without inference and successful save retry. An ordinary empty map may be named, but replacement retains 新导图 even after set_title, undo and reload.

Suggested fixture level: expanded - Potential loss of hand edits.

Minimal mergeable slice: atomic: Preflight and reversible publication are one indivisible permission to mutate the primary tree.

## 64. Render the source and candidate dialogs

- [ ] 64.1 Offer the unshortened editable primary text with trimmed 1–200 UTF-16 validation, reusable or new material and fresh disclosure. Close the input on run. Display the entire scrollable read-only candidate with manual-loss warning, cancel first and explicit replace. Trap focus and shield canvas shortcuts.
  - Module: Regeneration dialog flow
  - Current: Only the creation form accepts a topic.
  - After: 56.1, 57.1, 62.1
  - Specs: tree-regeneration, topic-generation
  - Outside: Header invocation and reducer logic.
  - Verify: Vitest dialog suite covers 0, 1, 200 and 201 code units, source reuse, complete hierarchy, outside press, IME, Escape, disabled stale replacement and initial cancel focus.

Suggested fixture level: expanded - Confirmation protects user changes.

Minimal mergeable slice: atomic: Source and result are mutually exclusive states of one modal owner.

## 65. Expose regeneration through the shared menu

- [ ] 65.1 Add 重新生成 after the layout choices at both widths. Connect source, header Stop, preview, dismissal and replacement to the same editor visit. Respect busy and unavailable guards while preserving manual layout. Restore focus to the invoker on dismiss and canvas on success. Disable regeneration while a narrow chat or note drawer is open. If a drawer opens mid-attempt, defer a ready preview until both drawers close and revalidate it.
  - Module: Editor action composition
  - Current: The layout menu has no regeneration entry.
  - After: 48.1, 63.1, 64.1
  - Specs: tree-regeneration, editor-chrome, topic-generation
  - Outside: Changing layout semantics, additional AI modes and source storage.
  - Verify: pnpm verify-ui "M7 regeneration menu" proves keyboard access at 390 and 640 px, title prefill despite child selection, blocked competing operations, AI unavailable behavior, Stop and no late modal, cancel focus, explicit replacement and canvas focus with screenshots and zero unexpected errors. Test keyboard focus, draft preservation and Stop with each narrow drawer.

Suggested fixture level: expanded - Shared action and focus boundary.

Minimal mergeable slice: atomic: An exposed menu command requires the full discard and confirm paths to be reachable.

## 66. Prove the replacement lifecycle across reload

- [ ] 66.1 Use mock topic, paste and file candidates to prove isolated preview, fresh reuse consent, stale rejection, cancellation, guarded replacement, exact tree undo and redo and persistence across reopening a populated map.
  - Module: Regeneration Playwright walk
  - Current: Browser tests cover ordinary generation and direct imports only.
  - After: 65.1
  - Specs: tree-regeneration, material-import
  - Outside: Production, paid models and cross-feature owner sign-off.
  - Verify: pnpm verify-ui "M7 replacement lifecycle" checks the old map before confirmation, retained root and floating content, history without duplicate AI calls, unchanged chat and layout, persisted confirmed result, no reuse after reload, screenshots and zero unexpected errors. Exercise both drawers before and during regeneration, deferred and invalidated previews and 新导图 retention on set_title.

Suggested fixture level: compact - End-to-end regression evidence.

Minimal mergeable slice: atomic: One stored map across the visit boundary proves both durable content and transient source lifetime.

## 67. Walk a combined authoring journey

- [ ] 67.1 Author the combined Playwright case. Exercise an authenticated synthetic file-to-map journey on one candidate through node append, all layouts, second browser, four exports, discard, replacement, undo, save and version restore. Cover failed or interrupted import, stale preview and unsupported images with a mock provider.
  - Module: Editor cross-feature acceptance
  - Current: Per-feature browser tests cannot reveal interactions between layout, batch import and replacement.
  - After: 49.1, 50.1, 60.1, 66.1
  - Specs: authoring-quality, material-import, tree-regeneration, map-export
  - Outside: QA scoring, remote deployments and paid calls.
  - Verify: pnpm e2e shows stable saved preferences, preserved floating nodes, tree order and history, complete cancellation and no new console or page errors. Reference screenshots in the Epic.

Suggested fixture level: expanded - Multiple stateful editor surfaces.

Minimal mergeable slice: atomic: Only a continuous user journey proves preservation across transitions.

## 68. Publish the authoring guide and regression checks

- [ ] 68.1 Align README, product and technical guides, context glossary, offline operator limits and regression checklist with accepted contracts. Preserve direct JSON semantics and mark current privacy, segmentation, model and conversion limitations. Include one bilingual quality procedure. Preserve unrelated decisions and scope.
  - Module: Product documentation
  - Current: The release describes LR-only editing and paste-only input without regeneration.
  - After: 48.1, 58.1, 65.1
  - Specs: editor-chrome, document-intake, material-import, tree-regeneration, authoring-quality
  - Outside: Changes to policy thresholds, code and rollout.
  - Verify: One documentation walkthrough traces each entry, limits and recovery action to the delta and regression ID, verifies no stale LR-only, no-regeneration or paste-only claim for the new release and checks links with pnpm docs:check.

Suggested fixture level: none - User and operator documentation.

Minimal mergeable slice: atomic: One published workflow needs consistent controls and limits in every reader-facing reference.

## 69. Freeze the joint acceptance revision

- [ ] 69.1 After all candidate code, documentation and test-writing tasks merge, record a single clean commit SHA and its image tag, fixture IDs and model settings without secrets. Re-pin after any candidate change and rerun all stale gates.
  - Module: Release evidence manifest
  - Current: Per-slice checks may refer to different revisions.
  - After: 3.1, 5.1, 59.1, 67.1, 68.1
  - Specs: authoring-quality
  - Outside: Product fixes and exercising the gates.
  - Verify: One manual Epic audit traces every prerequisite to a merged commit on the pinned revision. It rejects missing evidence owners, mismatched fixture IDs or a moving branch reference.

Suggested fixture level: none - Evidence manifest.

Minimal mergeable slice: atomic: All acceptance paths need the same immutable candidate identity.

## 70. Rehearse offline ingestion on the frozen candidate

- [ ] 70.1 Build the frozen revision locally and repeat the registered inventory, sandbox and reader checks using its real production intake and isolated fixtures. Publish revision and results only.
  - Module: Offline release evidence
  - Current: The early converter qualification can predate the integrated editor.
  - After: 69.1, 30.1
  - Specs: document-intake, authoring-quality
  - Outside: Deployments, paid inference and product changes.
  - Verify: One disconnected image walkthrough runs pnpm test:material-image against the pinned image across all three phases. Reject stale images, lost page evidence or incomplete cleanup.

Suggested fixture level: none - Evidence-only image walk.

Minimal mergeable slice: atomic: The same artifact must pass isolation and conversion together.

## 71. Record the integrated editor walk at the pinned revision

- [ ] 71.1 Run the combined authenticated browser journey on the frozen candidate under mock, including interruptions, direction persistence, export, discard, undo and restore. Attach redacted screenshot paths and console results.
  - Module: Release browser evidence
  - Current: The authoring case was developed before release freeze.
  - After: 69.1
  - Specs: authoring-quality
  - Outside: Changing the test or paying for a live call.
  - Verify: pnpm e2e at the pinned commit includes the combined case, passes without unexpected errors and records screenshots attributable to this revision.

Suggested fixture level: none - Recorded evidence only.

Minimal mergeable slice: atomic: A continuous editor walk cannot combine evidence from separate revisions.

## 72. Profile dragging in all three layouts

- [ ] 72.1 Record a Chrome DevTools Performance walk on the same local production build and generated 500-node map, dragging one leaf for two seconds per direction. Attach per-layout timings to Runtime evidence at the frozen candidate. File any optimisation separately and requalify a changed candidate.
  - Module: Canvas performance acceptance
  - Current: Production drag evidence covers LR only.
  - After: 69.1
  - Specs: canvas-layout
  - Outside: Development-mode substitutes or looser timing limits.
  - Verify: Manual Chrome production profile shows median frame time at most 16.7 ms and p95 at most 33 ms separately for LR, TB and BOTH. A missing trace or threshold miss blocks sign-off.

Suggested fixture level: none - Evidence-only manual acceptance.

Minimal mergeable slice: atomic: Comparable frame timings require the same fixture, build and recording procedure.

## 73. Compare blinded topic and material results

- [ ] 73.1 Owner only. Use the frozen rubric and matched model/settings to blind the release baseline and candidate topics, pasted texts and equivalent files. Score before revealing sides. Record anonymised counts, exceptions and evidence in the Epic. No agent billing permission.
  - Module: Owner quality acceptance
  - Current: Shape checks do not establish semantic improvement.
  - After: 3.1, 5.1, 60.1, 66.1, 69.1, 18.1
  - Specs: authoring-quality
  - Outside: Changing the rubric after generation, user data and UI changes.
  - Verify: One owner scoring session proves each group wins more than loses with no invented key fact, no missing pair and the lower candidate material score per pair. Failure blocks acceptance.

Suggested fixture level: none - Owner evidence only.

Minimal mergeable slice: atomic: Independent group verdicts need the same frozen comparison session.

## 74. Verify visual fidelity and final corrections

- [ ] 74.1 Owner only. Run both languages of chart B and scanned A plus the mixed segmented correction fixture on the same candidate. Record expected and observed facts by fixture ID only.
  - Module: Owner material acceptance
  - Current: Text comparisons cannot prove scanned content or late reversals were understood.
  - After: 30.1, 60.1, 69.1, 18.1
  - Specs: authoring-quality, document-intake
  - Outside: External automation, paid agent runs and bulk scoring.
  - Verify: One owner evidence walk verifies 50 L usable, one disconnected tank, 12 May, west entrance only, Mei and week 6, with no invented agreement. Missing visual evidence fails the gate.

Suggested fixture level: none - Owner checks facts manually.

Minimal mergeable slice: atomic: The visual reference and ordered correction check require the same complete-input acceptance walk.

## 75. Reconfirm topic latency with the existing live case

- [ ] 75.1 Owner runs the established opt-in local live case on the candidate within decision 0039 and records timings and protocol in the Epic. Preserve one generation, one expand, one import and one chat turn.
  - Module: Owner latency acceptance
  - Current: Content work could miss the existing Generate latency gates.
  - After: 5.1, 59.1, 66.1, 69.1
  - Specs: authoring-quality, topic-generation
  - Outside: New paid modes, bulk calls and cost authorisation for agents.
  - Verify: One owner pnpm e2e:live run reports first node strictly below 8 seconds, completion strictly below 15 seconds and depth two below root. Preserve the rest of that walk.

Suggested fixture level: none - Owner evidence only.

Minimal mergeable slice: atomic: Both timing gates use one generation on the same editor path.

## 76. Accept and archive M7 together

- [ ] 76.1 Require owner sign-off with matching candidate evidence for the full offline conversion, browser journey, per-layout performance, live latency, blind and visual trials. Reject any stale gate and require a new freeze plus repeat evidence on the new SHA if the candidate changes. Use pnpm test:material-image for offline proof. Resolve release blockers, move approved decisions and archive this one change, preserving all prior scenarios.
  - Module: OpenSpec closeout
  - Current: M7 has one shared release gate.
  - After: 72.1, 70.1, 71.1, 73.1, 74.1, 75.1
  - Specs: authoring-quality
  - Outside: Shipping to servers or certifying missing evidence.
  - Verify: One archive rehearsal verifies linked evidence at the same revision, every child complete except closeout, no release blocker, implemented records and openspec validate --specs --strict after archive. Mark Epic complete only after merge.

Suggested fixture level: none - Documentation and lifecycle only.

Minimal mergeable slice: atomic: One milestone must not close independently by workstream.
