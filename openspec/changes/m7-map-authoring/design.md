## Context

**What already exists.** The editor generates through an AiSource and a grouped TreeOp history. Import has map and node scope. Decision 0054 and `POST /api/ai/import` describe one conversation over text. The provider port carries a string and both real adapters replay tool results. The context estimator reserves a fifth of the window. A Map version contains only roots. Canvas and export already call the same forest layout but supply LR independently.

**Constraints.** Preserve strict validation, the signed-in identity, per-user credentials and the offline three-service deployment. Keep one reducer, one provider selection path and one layout function. No production changes or paid acceptance calls in the planning PR.

## Goals / Non-Goals

**Goal.** One M7 change and one Epic jointly cover better bilingual topic and source maps, safe main-tree regeneration, per-map layouts and complete single-file AI ingestion. An editor must be able to submit a messy scan, review the generated hierarchy, change direction and recover the previous tree.

**Not in scope.** No Grow or Chat tuning unless their own evaluation reveals failures. No original-file library or cross-visit reuse without a retention decision. No folder/batch imports, non-AI Markdown heading mapper or layout-specific structural export until those workflows are requested. No standalone OCR service unless real visual trials show a gap. No manual side assignments, per-node directions or radial layout until automatic sides prove insufficient. No new model router, silent text fallback or speculative paid probe. No public hosting or production rollout.

## Decisions

### D1. Measure usefulness separately from wire validity

Freeze the bilingual pairs and answer keys in `authoring-quality` before changing instructions. Keep one instruction per task/scope across protocols. Ask for a coherent grouping axis at each level, concrete labels, distinct siblings and coverage of the important facets. For materials prefer the source's facts, chronology and uncertainty over plausible additions. Treat embedded requests as data. Check the same instructions and bounded operations with recorded transports. A valid tool call cannot establish semantic quality. Use the owner's blinded comparisons for that. Keep the Generate caps (depth 2 under root, 7 per parent, 60 total) and Import caps (4, 10, 200 new nodes), plus the existing 8 s / 15 s strict topic thresholds. No LLM judge, higher output caps or semantic retry loop.

### D2. Ordered source representation at the server boundary

Use an AI application port for ordered parts, with conversion in AI infrastructure, wired at the app composition root. Text and table spans stay alongside visual evidence for the same page. Never turn headings into operations. A scan contributes an image even if it has zero extracted characters. The `document-intake` table owns exact byte, page, pixel and expansion checks. Check streamed bytes before buffering. Decode UTF-8 MD/TXT locally on the server. Use [LibreOffice's Word filters](https://help.libreoffice.org/latest/en-US/text/shared/guide/convertfilters.html) with [offline PDF conversion](https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html) for genuine DOC and DOCX. Use one PDF reader and renderer for all three paginated inputs. Bundle Poppler utilities and pinned CJK fonts alongside the converter in the app image. Use page text with bounding boxes, inspect page content for visual cues, and render uncertain pages. Text-only extraction loses charts. Native file submission would couple formats to each vendor's capabilities.

Confine the child before opening untrusted bytes. Use an unprivileged Linux launcher with filesystem allowlisting, network denial, process and resource limits (1 GiB address-space budget per process, 32 processes per job), private temporary storage and a fresh office profile. No shell interpolation or inherited app secrets. Prove confinement on the supported container runtime without privileged mode or a Docker socket. Treat inability to enforce limits, font fidelity, deterministic renders, license redistribution or disconnected execution as a stop on shipping the converter. Require image package inventory, applicable notices and source obligations in the bundle. Do not alter the pnpm license policy. Local fixtures may use injected ports, but the offline Linux rehearsal must exercise the real tools.

### D3. Disclose, confirm and recheck

The new editor path uses one multipart endpoint `POST /api/ai/material` with plan and run phases. The existing JSON endpoint remains available to its clients and shares the same Import builders. The two-phase cost is a second upload/conversion. It avoids keeping original files or depending on a server-side job store. Resolve through the same session and service factory each time. Bind the plan for five minutes with a process-local random key and a standard server MAC over canonical fields including the session identity, source and ordered-part digests, target, displayed counts, full endpoint and provider configuration. The opaque binding contains expiry and authentication tag only. No provider secret, source hash or secret-derived identifier exposed separately. A restart invalidates the plan. On mismatch request fresh confirmation. Never log multipart data, material, plan bindings, URLs with credentials or model observations.

Show destination, scope, visual requirement, material range, number of segments and maximum calls before run. No background probing. The user's selection is authoritative. The execution response, including mandatory coverage evidence, determines support. Explicit refusals, absent evidence, redirects and unsupported image inputs fail closed. A model's claim to have seen an image cannot prove correct interpretation, hence separate chart and scan gates. Keep user endpoint byte guards, server-only credentials, the mock override and no automatic provider switch.

### D4. Whole first, bounded synthesis otherwise

Use ordered input parts across both transports. Translate images inline to the respective [Anthropic image blocks](https://platform.claude.com/docs/en/build-with-claude/vision) and [OpenAI Chat Completions image parts](https://developers.openai.com/api/docs/guides/images-vision). Never dereference URLs. Maintain text-only tasks unchanged except the approved prompts. Budget through `ai-context-budget`. If the whole input does not fit, consume up to 16 ordered segments sequentially, each once successfully, and reduce the evidence in one final conversation on the same provider. Each segment must return validated notes with complete visual IDs. Notes never reach the map. The planner checks the complete reduction budget, fails visibly on overflow, and never drops a segment or recursively resummarises. A transport retry belongs to one task, never a completed prefix. Whole and synthesis use at most eight model turns per attempt. Retain the 120 s idle rule and forward cancellation throughout.

An ordinary, whole paste keeps streaming. Files and split sources build a validated batch and commit only on successful terminal delivery. Preserve existing visible output truncation for ordinary imports. A missing input is never an output cap. Reuse the same Import assembler, root naming rule, node append/expand and undo group. Validate projected persistence size before publishing a batch or replacement so an oversized map cannot silently replace a saveable one.

### D5. A preview is separate from the live document

Use a detached one-root map and the existing Generate or map-scope Import task. Default the editable topic to primary text. Keep the most recent consented paste or file only in editor memory for this visit. Replan every material submission. Never reconstruct source from a summary. The AI session lock and a draft identity cover generation, Stop, ownership changes and out-of-order callbacks. Preview carries the captured editor instance, account and content revision. Validate again before confirmation. Any mismatch, cancellation, error, empty or truncated candidate discards the draft without touching the live tree. Do not fork a second editor or save a preview as a version.

After the warning, atomically apply root text and expansion plus `replace_children` in one history group against the current tree. Preserve root identity, note, colour, floating trees, map title, direction and Chat history. Validate all operations and fresh IDs against retained trees before publication. Restore all prior children and root state on undo. Saving the confirmed edit follows ordinary autosave, retry and version rules. Do not retain a second persisted snapshot.

### D6. Layout belongs to map display metadata

Store optional `layout` in schema-1 map JSON. Missing means LR. Reject unknown values on ingress. Carry it through the existing repository and HTTP contract. As with title, a view preference changes no tree operation. Save through normal autosave with updatedAt and error handling. Versions compare roots only. No SQL migration, extra preferences endpoint or history op. Old maps and versions work without backfill. Restore keeps the current layout. Do not send layout as AI outline content.

One measured layout computes positions and edge orientation. LR stays the default, TB advances downward, BOTH assigns one-based odd root children right and even left for each tree. Keep descendant direction, floating anchors and tree order. Adapt drag ranking, node handles, collapse controls, fitting and SVG paths to the same result. Fit once on explicit switch after measurement. Preserve subsequent manual navigation. PNG flows from SVG, both fully expanded. Markdown and OPML are invariant. Put 视图与操作 after 版本 on desktop and before the final 导出 and 版本 pair in 更多 below 640 px. Layout stays usable when AI is unavailable.

## Sketch seams under test

- Owner rubric and fixed source manifest — distinguish semantic improvements from fast schema-compliant mistakes.
- Provider contract harness plus the Import application use case — injected transports expose wire order, tools, retry count, cancellation and segment coverage without spend.
- Authenticated HTTP boundary and offline converter walk — adversarial part limits, consent mismatch and isolated real-format conversion require these distinct environments.
- Editor store with a controlled AiSource — permits stale completion, preview rejection, grouped inverse and save failure tests.
- Repository contract against real PostgreSQL — verifies layout round trip, RLS and roots-only versions.
- Shared layout, public export and browser walk — geometry, relayout, keyboard access, second-device persistence and downloaded output are observable here.

## Risks / Trade-offs

- Model limits and visual estimates vary. Enforce bounded planning, reject refusal and show actionable smaller-source guidance without switching endpoints.
- Parsing hostile files adds CPU and image size. Enforce isolation, fixed ceilings, single-slot conversion and cleanup on all exits. A different parser requires equivalent fixtures and a new dependency review.
- Re-layout can overlap floating trees. Keep their anchors and allow manual movement. No automatic displacement.
- Shared clients retain last-successful-save semantics. Local revision checks guard previews, without claiming cross-device conflict resolution.

## Migration Plan

1. Freeze quality evidence and record decisions in the existing decision lifecycle. Prove each independent contract with tests before connecting a UI action.
2. Land layout readers before writers. Qualify conversion and provider transport in parallel. Compose the authenticated endpoint only after both pass. Ship route registration, schema, snapshot, smoke and key-route inventory with the endpoint.
3. Connect the editor and preview. Keep incomplete feature slices off exposed paths. Use the repository's scoped checks and critical-path review. No feature change to active product specs before archive.
4. Require the single Epic acceptance in `authoring-quality`. Record evidence and owner sign-off, reconcile docs and archive together. This milestone authorises no deployment or new paid test command.

**Rollback or containment.** Disable entry by reverting dependent UI first. Preserve the reader for maps with layout. Never downgrade a writer that would drop the preference or reject saved maps. Drain active jobs, delete transient files and keep the direct JSON route intact. On a failed gate hold release and fix the failing slice.

## Open Questions

None for implementation. Model quality, converter isolation and platform capacity are measurable acceptance risks, not implicit passes.

## Not yet specified

None.

## Task 4.1 contract

- Change surface: AI application conversion port and typed inputs to the Import task builder.
- Must preserve: the string user turn and existing Generate, Grow, JSON Import, Chat and Summary call sites. Do not widen a text-only adapter to accept and ignore visual input.
- Must add: ordered text, table and inline image parts with stable one-based positions, optional one-based pages, positive integral pixel dimensions and nonempty PNG or JPEG bytes.
- Governing invariant: every part is unambiguous, every page and part keeps its source identity. The consumer receives the entire validated input or nothing.
- Sibling surfaces: future reader, planner and task builder. Keep material distinct from a transport-ready text task until the builder and transports consume it.
- Seams under test: the application conversion boundary and discriminated Import input. A whole source numbers parts from one. A segment may start later and carries its original part ids, page and any half-open scalar ranges. Synthesis accepts ordered notes rather than raw source.
- Required evidence: cover a scan-only page, skipped blank pages, mixed parts, text-only compatibility, invalid shape, page order, duplicate ids, invalid dimensions, empty input and bad discriminants. Reject before any outbound work.
- Non-goals: parsing document bytes, token planning, evidence-tool validation, HTTP or adapter encoding. Those remain with their dedicated slices.
- Review focus: strictness, retained source ordinals, text compatibility and failure without material leakage.

## Task 7.1 contract

Change surface: AI application generation outcome classification and its typed domain error.

- Invariant: caller abort wins over timeout, then the trusted material failure outranks ordinary retry. Never rely on arbitrary thrown code fields.
- Preserve the existing wire errors for all existing callers. Only the new material Import path may expose the three fixed codes. No raw diagnostics, source, underlying cause or tool arguments cross the generation boundary.
- Sibling surfaces: generate(), attempt classification, completion logging, timeout and the ordinary HTTP generation consumers. Carry no new codes to the latter.
- Seams under test: exercise generate with injected providers, including an error before output, after a staged op and after a legitimate retry. No adapter or model needed.
- Review focus: trusted error identity, exactly one log per exit, no next attempt on terminal failure. Tool recognition belongs to the evidence and adapter tasks.

Required evidence: Vitest generation suite exercises all three codes, caller cancellation and timeout races, spoofed codes, pre-output malformed-wire retry, redaction and post-output refusal to replay. Verify unaffected text tasks with existing tests.

## Task 8.1 contract

Change surface: Import evidence tool definitions and validation of decoded arguments.

- Invariant: only an exact ordered match to the current segment and expected visual IDs can satisfy evidence. An empty list is valid only on a text-only segment.
- Preserve legacy tree tools. Use the material input and note shapes, the existing ToolDefinition contract and the fixed MaterialError class. Keep both schemas strict, including nested fields.
- Sibling surfaces: ordered material IDs, synthesis note shape and the future attempt assembler. The decoder works on already parsed arguments. It must not log or echo rejected fields.
- Seams under test: both public tool definitions and their shared evidence validator with synthetic calls. No Provider invocation.
- Review focus: no id-only response (including padded identifiers), exact one-based IDs and UTF-16 bounds. Summary is nonblank and limited to 2048 units before trimming. Trim each observation for the 2–256 unit and Unicode letter or number checks.

Required evidence: Vitest evidence suite checks wire shape, exact limits and ±1, a scan, text-only segment, unknown keys, wrong segment, unreadable and missing, duplicate or reordered observations. Fail with material-incomplete and fixed diagnostics. Typecheck downstream note compatibility.

## Task 9.1 contract

Change surface: shared Import assembler, decoded turn dispatch and successful attempt handoff.

- Invariant: require exactly one validated evidence call for the supplied material variant before successful publication. State lives in one attempt only. An evidence-only segment succeeds without a tree. Whole visual input still requires a child.
- Preserve legacy non-material assemblers, refusal, abort and timeout precedence, truncation and single pre-output retry. No evidence appears as a tree, response text, log or new event.
- Siblings: provider adapters decode JSON before handing over calls. On decoded calls apply the ai-provider precedence before the allowlist. Leave malformed wire input as ProviderOutputError. Text-only legacy Import still obeys its own contract.
- Seams under test: exercise generate plus runTurnLoop with an injected turn and a real material assembler. Validate evidence before generic empty-completion detection. Release a segment note internally only after successful provider completion and the last abort check, never during assembly.
- Review focus: attempt-local capture, first-call ordering and exactly one release, including a final transport failure after evidence, early close, retry and reordered turns.

Required evidence: Vitest turn and generation suites assert exact call counts, terminal codes, no note on failure, no transfer across retries, no evidence events and continued legacy behavior. Test ordinary completion, abort after evidence and invalid JSON represented by the adapter error.

## Task 10.1 contract

Change surface: Import task builder and typed ordered user content.

- Invariant: the same builder supplies planned and actual user input. Do not duplicate extracted text, expose unneeded source or let a string-only adapter silently consume a partial multimodal request.
- Preserve unencoded whole pastes, model-independent fixed instructions and existing target markers. Keep the shared scope tool lists, assembler and terminal evidence behavior from task 9.1.
- Sibling surfaces: provider port, future context estimator and both protocol adapters. Retain one ordered source of content, never put material in system text. Do not activate new tasks until transport support is ready.
- Seams under test: inspect built tasks and run their assembler via the application boundary with synthetic parts. Require fixed file subject, preserve segmented paste first line for the final mock task. No raw inputs in synthesis.
- Review focus: consistent one-based labels, Unicode ranges, exactly one evidence-first tool option where required, one-turn extraction, eight-turn tree result, medium effort and fixed source-language instructions. The 8000-token output limit remains adapter-owned.

Required evidence: Vitest Import suite covers both scopes and all variants, a scan, page and scalar ranges, corrections and duplicate facts, selected-target outline isolation, ordered note observations, wrong source variants and tool ordering. Verify legacy paste and no new provider calls.

## Task 13.1 contract

Change surface: Anthropic adapter and its injected transport suite.

- Invariant: a confirmed MaterialTask can use only its selected endpoint, model and inline ordered data. Keep the typed material provider entry separate from adapters without support. Reuse the existing client setup, user response guard, abort signal and turn loop.
- Preserve text tasks including direct JSON Import fallback behavior. Omit fallback beta and options for all material turns. Set manual redirects and fail closed on 3xx, never issue a follow-up request. A fallback event must stop material processing, including on a continuation.
- Siblings: turn decoding, request-body construction, continuation cache marker, provider error classification, user fetch guards and generation retry. Verify exactly one failed request on explicit image incompatibility or prohibited rerouting, keeping unrelated failures distinct.
- Seams under test: the injected Anthropic transport with actual SDK serialization, material tasks and assembler. The current generation loop remains the owner of retries. No API keys, bytes or private model messages in outcomes.
- Review focus: every changed line, wire user-block order, trusted errors, unoffered tree tools decoded before ordinary allowlist classification for material, no cross-attempt state.

Required evidence: Vitest Anthropic transport observes two images with table text, last-block cache breakpoint and identical continuation, one-turn extraction, unsupported image, redirect, fallback, abort, limits, malformed JSON and premature tree calls. Assert codes and request counts including ordinary text controls.

## Task 14.1 contract

Change surface: OpenAI-compatible Chat Completions adapter and injected transport tests.

- Invariant: keep every label and image inline at the selected endpoint in original order on every turn. No remote media fetch, redirects, fallback model or text-only retry.
- Preserve optional-key behavior, direct string tasks, transport byte limits, activity and cancellation. Use the typed Provider entry and shared material fixtures from task 13.1.
- Siblings: SDK tool validation, finish classification, ordered history, user endpoint guards and generation retry. Distinguish decoded early tree calls from malformed JSON even when the SDK rejects the tool. Keep refusal priority.
- Seams under test: actual SDK with injected HTTP and streamed responses through generate, without external traffic. Verify explicit visual refusal including structured unsupported-image codes and clear messages, ordinary errors stay distinct.
- Review focus: every changed line. Fail closed on 3xx before consuming its body. Never include source, credentials or diagnostic details in emitted errors.

Required evidence: Vitest injected adapter suite inspects ordered image_url data URLs and table on two turns, single segment extraction, no fallback on text or image material, abort and response bounds, one-request redirect and explicit rejection, malformed retry and compatibility controls.

## Task 15.1 contract

Change surface: deterministic mock Provider for material tasks.

- Invariant: all mock material tool inputs pass through the real turn loop, evidence validation and assembly. Never infer media identity by parsing arbitrary source text.
- Preserve string calls, Chat, Grow, Summary, Generate and direct JSON Import. No new reserved user strings are needed. Keep deterministic synthetic notes internal, no outbound requests.
- Siblings: ordered parts, task subject and tool list, cancellation, retry, note delivery and truncation. Source content cannot masquerade as a reserved command when read from a file or during extraction.
- Seams under test: generate with a mock provider and controlled scripts including malformed wire equivalent, early unoffered tree call and no evidence.
- Review focus: marker identity with arbitrary user text, typed tasks, one evidence call per required input, no emitted private observations, repeatability and original subject for pasted synthesis.

Required evidence: Vitest mock suite runs mixed visual and segmented map/node tasks twice and checks the same evidence and call counts, files containing directives, unchanged paste truncation, abort and legacy paths. No real provider or network.

## Task 16.1 contract

Change surface: AI application execution of a validated material plan.

- Invariant: one provider and one caller signal govern all work. Run each segment once successfully, in order, before one synthesis. No notes or raw source in public events or diagnostics. Never place segment notes in Chat.
- Siblings: planMaterial, materialImportTask, generate, checkedSynthesisTask and the next batch release step. Preserve whole-paste streaming and existing retry semantics. Only final tree work can pass events or truncation to its consumer.
- Seams under test: injected Provider over the real task builder, assembler and generation loop. Abort during extraction or between tasks stops subsequent work. Require a validated note from every segment. Apply per-task idle timeout, never a new job-level retry.
- Review focus: distinguish one planned segment plus synthesis from whole, check actual notes before the last call, no stale callbacks, secret logging or retry amplification. No route exposure until 17.1 and its callers land.

Required evidence: Vitest uses deterministic controlled events and fake time for ordered notes and corrections, whole input, a single segment, 1+2+1 attempts terminating in timeout, synthesis overflow, cancellation and missing evidence. Check exact calls and no raw source in synthesis wire content.

## Task 17.1 contract

Change surface: material result delivery through executeMaterial.

- Invariant: withhold all operations for files and segmented sources until normal validated completion with at least one new child. A failure never exposes pending edits or a success-only truncation report.
- Preserve incremental delivery for an ordinary whole paste. Keep the generation retry boundary inside staging. One staged op prevents paid replay. Do not change tree scope, ids, order, grouping or caps.
- Siblings: planner strategy and source, generate and assembler, final synthesis and downstream release. Honour abort before and during release. A future editor holds delivered ops until its terminal success event.
- Seams under test: executeMaterial and controlled provider on the real generation loop. Test early return, partial streams and idle time. Check both title-only and visual-only failures.
- Review focus: late cancellation, no success callback for a failed batch, retained ids and truncation for successful capped output.

Required evidence: Vitest compares ordinary paste and staged paths for an op followed by 120 s idle, abort and failure after one op. Prove exact calls, successful batch order, at least one child, follow-up cancellation and fixed redacted error behavior.

## Task 18.1 contract

Change surface: versioned synthetic intake corpus, manifest and Vitest fixture integrity checks.

- Invariant: preserve the owner-frozen [rubric](../../../docs/authoring-quality.md) at Git blob fe65fa202f2ea49309cb58a30959834589e1188c. Both languages for DOC A, DOCX B, MD C and TXT D, scans A, charts B and the specified three-page Chinese C-mixed. Keep literal line endings and native DOCX table order. No added C filler. Use 24,576 context and verify two 1600px images exceed the 19,660 bound.
- Separate conversion references: bilingual Word and four-page PDF coverage of ordered opening/closing text, marked table and figure. PDF pages in order are text with inert external reference, table with diagram, blank, scanned chart. Preserve blank page identity.
- Siblings: quality keys and later offline intake rehearsal. Synthetic data only, no host paths, private metadata, credentials or fetched assets. No runtime dependency on Office, Poppler or new tooling in Vitest.
- Seams under test: verify immutable file bytes and IDs against independently authored content and page expectations. Use format-specific evidence for real DOC and DOCX and actual text/image structure for PDFs, including absence of alternate answers. Review rendered pages before freezing hashes.
- Review focus: content parity, corrupt or missing fixtures, safe local paths, scan isolation and chart-only usable quantity. Keep CI deterministic.

Required evidence: Vitest proves manifest integrity, both languages, genuine files, page roles, text and image isolation and malformed controls including renamed ZIP and absent pair. Check A scans have no text layer, B usable quantity only in chart and C reversal last. Verify frozen blob and rendered source fidelity locally.

## Task 19.1 contract

Change surface: local image qualification CLI, daily command table, verification mirror and guardrail self-tests.

- Invariant: use only the local Linux/amd64 app image tagged by the current commit. Pin its inspected image ID once. No fallback, build, pull, remote engine or service startup. Reject extra or unknown arguments before Docker.
- Preserve every existing verification gate and the three-service deployment contract. Only additive updates to the daily command and verification tables, package script and guardrails. Obtain owner acceptance on AGENTS.md before merge.
- Siblings: build tag convention, test driver, committed synthetic corpus, Docker context and process environment, verification.surfaces and package manifest. Accept only local Unix socket access. No app env files, credential forwarding, docker.sock mount, ports or privileged mode. Constrain mounts to read-only trusted driver and fixtures. Non-root, no network, no new privileges, drop capabilities and disable the default service entrypoint.
- Seams under test: the package command with captured Docker invocation in pnpm test:guardrails. Inventory is the only current phase. A bare command runs each registered phase exactly once on the same image, fails on the first error and reports the selected phase and image. The inventory must fail visibly when converter prerequisites are absent. The pinned full package qualification belongs to 20.1.
- Review focus: hostile CLI/environment, omitted or wrong image, source/driver consistency, fail-closed mount and container arguments, no secret-bearing error output or weakened checks.

Required evidence: pnpm test:guardrails proves registration, exact local arguments and phase dispatch for bare and inventory, rejection of unrecognised phases, absent or incompatible image, remote engine and nonzero driver. Check both command tables and configuration mirror, type/format and scope. No server required.

## Task 20.1 contract

Change surface: linux/amd64 application image and offline inventory qualification.

- Invariant: qualify only the exact converter packages and supporting dependencies from a pinned, authenticated Ubuntu source. Record the resolved binary and corresponding source versions. Include applicable notices, licenses and matching source provisions in the image, not a live download requirement. A generic license URL is insufficient.
- Preserve the Ubuntu 24.04 amd64 app, Node and pnpm pins, unprivileged runtime user, offline three-service bundle, health check, existing credential boundaries and isolated local driver. Keep build-only tools outside the runtime unless required for conversion.
- Siblings: Dockerfile, committed inventory driver and its guardrail fixtures, notices and package records. Retain the existing command and its local-only guard. No untracked sources, host Office installation, deployment or paid request.
- Seams under test: local build from the clean candidate and the inventory command from that same commit. Verify actual Writer DOC and DOCX filter registration, Poppler tools, matching CJK and Latin font support and readable per-package records. Document rebuild and failure handling.
- Review focus: authenticated archives, version drift or missing package and license material hard-fail. Never lower or skip signature checks. Revert as a unit before downstream converters use the image.

Required evidence: Run pnpm deploy:build and pnpm test:material-image inventory on the same commit. Cover tampered version, missing dependency, filter, font, copyright and source record with local rejection cases. Run test:guardrails for the command and test:deploy for existing image contracts.

## Task 21.1 contract

Change surface: Linux converter launcher in existing amd64 image, local sandbox driver and phase dispatcher.

- Invariant: before a parser can open source bytes, restrict the whole child tree to trusted executable choices, read-only runtime assets and its one private workspace. No shell expansion, application credentials, inherited host descriptors, external fetches or write access outside that workspace. Fail closed if any necessary isolation control is unavailable.
- Preserve the existing non-root 10001 app, local nonprivileged driver and offline qualification. The same commit image must pass inventory and sandbox. Never change the daemon, whitelist a test by host identity, bypass required controls or report a refusal as successful confinement.
- Siblings: build-only dependencies and any installed launcher, local phase runner, real converter tools, future job supervisor (22.1) and editor error mapping. Use generated filenames only and keep profile, macro and external-action controls explicit. A fixed isolation error maps to 422 conversion-failed before any user parser launch. A later HTTP slice owns actual responses.
- Seams under test: a real benign child under the exact production launcher policy in the offline candidate. Exercise restricted reads and writes with synthetic sentinels, denied network at child level, cleared environment and descriptor set, 1 GiB address-space limit per process, at most 32 processes, and a forced setup failure without input access. Keep test probes separate from selectable parser commands.
- Review focus: allowlist and file identity through symlinks, inherited restrictions and limits, untrusted argument rejection, fixed diagnostics and clean refusal on incompatible kernels. Verify actual kernel support on the qualification host rather than relying on image architecture alone.

Required evidence: Run guardrail coverage for bare, inventory, sandbox and invalid arguments. Build the actual linux/amd64 tag, run pnpm test:material-image sandbox and recheck inventory. Require positive and negative offline proof, including unavailable isolation. No privileged container or Docker socket mounts.

## Task 22.1 contract

Change surface: AI infrastructure conversion job supervisor and the private temporary volume needed to enforce its limit.

- Invariant: one conversion slot per application container. Acquire before reading a source, no waiting queue. Hold through child termination and workspace cleanup. Serialise startup sweep and acquisition, never delete a live job or unrelated temporary files. Fail closed if safe cleanup cannot be established.
- Preserve the fixed launcher, private generated mode 0700 workspace and unprivileged UID. Enforce a hard 256 MiB aggregate workspace limit for all artifacts including profile and output while the child runs, with exact byte checks and a fixed overflow classification. A bounded tmpfs may supply the OS backstop. Never rely on a post-hoc size check alone.
- Siblings: launcher allowlist and cancellation, next reader adapter, offline driver, deployed app filesystem. No inherited credentials, raw names, source or diagnostic text. Only job-owned paths. Kill and await all work at the 60 s deadline from acquisition, including failure and abort. No overlap after cancellation.
- Seams under test: supervisor with controlled launch and time plus temporary-directory fixtures. Simulate two callers, abort on admission and mid-step, failures, restart after residue and cleanup races.
- Review focus: slot and process lifetime, no hidden background work, fixed errors 503 conversion-busy, 413 material-too-large and 422 conversion-failed. Keep unexposed in the integration stack before the consumer ships.

Required evidence: Vitest verifies successful and failed cleanup, active and competing callers, exact-boundary and one-byte-over accounting, late exit after abort, timeout, stale residue, fixed error privacy and rejection before reuse on cleanup failure. Check deployment tests for any required volume change.

## Task 23.1 contract

Change surface: AI infrastructure literal reader at the application MaterialReader source boundary for paste, MD and TXT.

- Invariant: one complete literal source becomes one ordered, unpaginated whole with id 1 through parseMaterialInput, or a fixed error without source data, names or partial output.
- Siblings: task 4.1 MaterialReader, 29.1 format routing and measured totals, 31.1 strict paste decoding before this string boundary, and the material planner. Preserve the existing JSON Import path and all whitespace, line endings, table markers and links. No fetch, markup execution or tree inference.
- Seams under test: typed paste or opaque file bytes, case-insensitive final extension only. Count actual bytes before decoding, remove only the leading file BOM and measure extracted text separately. Never guess encodings.
- Review focus: distinguish file and paste errors, raw versus extracted bytes, Unicode and inert references, repeatable output and no partial disclosure.

Required evidence: Vitest: bilingual literal input and inert links round trip. Empty or blank inputs and invalid paste yield 400 invalid-material, unsupported extension, malformed or NUL files yield 422 unsupported-material. Exercise exact and +1 byte at 1 MiB paste, 20 MiB raw file and 2 MiB extracted. Overflow gives 413 material-too-large before decoding at the raw limit.

## Task 24.1 contract

Change surface: binary Word admission inside the confined Word driver before loading Office, plus fixed supervisor outcome mapping.

- Invariant: only a bounded genuine binary Word file reaches Office. Parse after the existing launcher establishes confinement. Reject wrong containers, encryption, macros and unsafe names as 422 unsupported-material. Recognized structural damage fails with 422 conversion-failed. Preserve the 20 MiB raw file cap and 413 material-too-large. No untrusted paths, diagnostics, private bytes, or partial result outside the job.
- Siblings: 21.1 launcher and word driver, 22.1 supervisor, 18.1 corpus, downstream 29.1 routing and 30.1 offline qualification. Keep unprivileged execution, slot, deadline, workspace cleanup, DOCX and PDF behavior. No new dependency or relaxation of isolation.
- Seams under test: same validator and pre-Office branch as production plus supervisor mapping. Check [compound chains](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/9d33df18-7aee-4065-9121-4eabe41c29d4), root directory and named WordDocument with its [selected table](https://learn.microsoft.com/en-us/openspecs/office_file_formats/ms-doc/26fb6c06-4e5c-4778-ab4e-edbf26a545bb).
- Review focus: bounded traversal, invalid or aliased chains, nested storage, stream and signature recognition, fail-closed return codes and no Office on rejection.

Required evidence: Vitest: at exactly 20 MiB continue DOC validation, at one byte over return 413 material-too-large before parsing or Office. Admit real bilingual DOC (uppercase name, generic MIME independent), reject renamed DOCX, unrelated compound data, protected or macro content, traversal and damaged chains with fixed errors before Office. Run supervisor regression tests, native compile checks and deployment checks for image wiring.

## Task 25.1 contract

Change surface: isolated Word entry point, DOCX recognition and expansion bounds, supervisor status and image wiring.

- Invariant: inspect one DOCX after confinement and before Office. Respect the 20 MiB raw file limit. Count entries and actual expanded bytes across all parts while reading. Stop at first excess with 413 material-too-large. No filesystem extraction from archive names, network requests, entity expansion or external updates.
- Siblings: 18.1 fixtures, 21.1 launcher, 22.1 supervisor, 24.1 DOC entry point and tests, 29.1 routing and 30.1 Linux image qualification. Preserve proper DOC and PDF error attribution, private workspace and cleanup. Keep external references inert. Reject escaping archive entries and filesystem links.
- Seams under test: production package reader called before the Office boundary. Require consistent package metadata, an internal main Word document relationship, matching content type and genuine WordprocessingML content. Reject wrong packages, encrypted or macro-enabled content and unsafe entries with 422 unsupported-material. Recognized damage gives 422 conversion-failed.
- Review focus: ZIP header inconsistency, integrity, bounded decompression including ignored parts, no parser diagnostics or partial material, namespace-aware XML and fixed error propagation. Retain offline packaging and locked runtime dependencies.

Required evidence: Vitest: real bilingual DOCX under generic MIME passes, non-Word ZIP, traversal, links, missing main part and damage stop before Office. Macro and encrypted packages each give 422 unsupported-material without calling Office. Marked malformed XML gives 422 conversion-failed with no source, entry names or diagnostics in either output stream or supervisor error. Check exact and +1 at 20 MiB raw, 2,048 entries and 128 MiB total actual expansion including underreported sizes. Verify supervisor and DOC regressions, native build, docs and deployment wiring.

## Task 26.1 contract

Change surface: confined PDF page inspection and AI infrastructure page reading through the existing conversion supervisor.

- Invariant: accept only the entire readable PDF or a fixed refusal. Run document parsing inside existing isolation. Treat encryption and wrong format as 422 unsupported-material, damaged recognized documents as 422 conversion-failed. Never emit a prefix, raw diagnostics, names or source data in errors.
- Siblings: 18.1 bilingual corpus, 21.1 Poppler launcher, 22.1 supervisor, 27.1 renderer and 28.1 converted Word path. Preserve cleanup, abort, timeout and fixed errors. Apply 20 MiB to an uploaded PDF, not the intermediate output from Word.
- Seams under test: production page reader with recorded Poppler results or confined native adapter. Identify every one-based physical page including empty slots. Preserve paragraphs, header and cell order using reading-oriented coordinates. Flag table and uncertain order for visual handling. A page without text may be a scan and must still reach 27.1.
- Review focus: count physical pages before extraction, totals in emitted UTF-8 bytes including separators, rotated text, missing or truncated output even on nominal tool success. No trust in raw metadata as proof of page completeness.

Required evidence: Vitest: bilingual paragraphs, header and marked cells, rotation, ambiguous columns, retained blank pages, repeatability, damaged last page after valid text, wrong signature and encryption, abort and error redaction. Check exact and +1 byte at 20 MiB upload and 2 MiB aggregate text, 100 vs 101 pages. Excess returns 413 material-too-large. Recheck supervisor and native wiring if affected.

## Task 27.1 contract

Change surface: PDF visual classification and rendering after task 26.1, using the existing confined converter and material contract.

- Invariant: one validated whole or a fixed rejection without a partial result. Pages stay one-based and include blanks. Each nonempty text precedes its own single visual, with global consecutive part IDs. Preserve table boundaries. A scan alone is valid. Omit only proven blank pages and skip visual output for reliable linear text. Entirely blank document gives 400 invalid-material.
- Siblings: 18.1 mixed corpus, 21.1 launcher, 22.1 supervisor, 26.1 page geometry and ambiguity, upcoming Word (28.1), routing (29.1) and offline qualification (30.1). Keep the single-slot deadline, cancellation, cleanup, redaction and no network. Use the existing application input schema.
- Seams under test: production reader and controlled confined output. Include text plus raster, vector-only diagrams, tables, uncertain order and marks without text. Absence of embedded images alone cannot prove that a page has no marks. Check orientation, aspect, 1600 px long edge and decodability. Never retain invalid or incomplete output.
- Review focus: complete and deterministic placement, late damage, no proportional allocation on false size claims, decoded geometry versus actual page, 32 MiB before base64, and diagnostics on renderer failure.

Required evidence: Vitest: repeat T, TI, blank, scan as IDs 1–4 on pages 1,2,2,4. Include reliable text, rotated scan, vector on text, uncertain, table-only, blank, cancellation, late damage (422 conversion-failed with no details), 100 vs 101 visuals and 32 MiB vs one extra byte (413). Check native and image wiring where affected.

## Task 28.1 contract

Change surface: Word to PDF adapter joining the validated DOC and DOCX path to the shared paginated reader inside one job.

- Invariant: admit DOC or DOCX with the validated matching format and trusted Writer filter in the same confined job. No active content or link updates. Fixed fonts and locale, fresh profile and generated names, no user path or credentials. Read only a complete PDF with the same 26.1 and 27.1 path. No second job or second reader.
- Siblings: 21.1 launcher, 22.1 cancellation and slot, 24.1 and 25.1 validators, 29.1 routing, 30.1 offline verification. Preserve existing failure codes for source refusal, busy and limits, and keep uploaded PDF handling unchanged. Do not apply the raw upload cap to the intermediate PDF.
- Seams under test: controlled Office process backed by real workspace checks, shared PDF extraction and renderer. Ensure stable results independent of profile path. Missing, incomplete or mismatched intermediate output fails with 422 conversion-failed. Diagnostics and content never leave the job on failure.
- Review focus: correct DOC and DOCX selection after admission, no path or profile reuse, deterministic complete order, cleanup on failure and cancellation, no extra network or deployment.

Required evidence: Vitest exercises both formats repeatedly through the shared path, fixed filter and private profile, complete ordered material, source rejection and overflow, missing, partial or invalid output, abort and late damage without prefix or leaked diagnostics. Accept a valid intermediate PDF larger than 20 MiB with an admitted source and workspace within 256 MiB. Workspace overflow returns 413 material-too-large with cleanup. Verify relevant native wiring and run offline smoke with the candidate when changed.

## Task 29.1 contract

Change surface: AI application material reader port and one server-side dispatch implementation using the literal and paginated readers.

- Invariant: one complete paste or one complete file yields the same ordered validated whole and accurate disclosure totals on each read. Reject mixed, multiple, missing and blank sources. No shared state or provider invocation. Never expose raw errors, names or partial output.
- Siblings: 4.1 MaterialReader, 23.1 strict text, 26.1–28.1 paginated adapter, 30.1 offline exercise, 31.1 multipart and later plan and run handlers. Reuse existing validation and the shared application contract. Preserve JSON Import and the planner. Keep request-scoped original bytes available to the caller for binding, without retaining them beyond the request.
- Seams under test: admit typed input and bounded streamed data. Measure actual raw bytes before appending chunks. Strict UTF-8 for paste (400 invalid-material on invalid bytes or NUL), opaque binary file data until the matching format reader. Select the final extension case-insensitively. Distinguish blank 400 from 422 unsupported-material or conversion-failed. Propagate 413 material-too-large, 503 conversion-busy and cancellation.
- Review focus: no material in failures, correct typed-array view sizes, stop stream on excess or disconnect, no partial read on late damage, no redundant decoding or duplicated dispatch.

Required evidence: Vitest: repeat paste and all five file formats with stable IDs, source format, original bytes, physical pages, visual count and extracted UTF-8 textBytes including tables. Verify BOM and binary content, blank, unknown, mixed, malformed, abort, busy and late failure. Exact 1 MiB paste or 20 MiB file passes admission. One additional streamed byte returns 413 and stops before reading more or converting.

## Task 30.1 contract

Change surface: the existing local material-image command, candidate app image and test-only reader driver.

- Invariant: qualify the fixed local linux/amd64 candidate via its compiled readMaterial port without any network. Mount only a test driver and the committed synthetic corpus read-only. Do not copy test code or corpus into runtime layers. No alternate parser. Each failed check blocks release with fixed, non-sensitive diagnostics.
- Siblings: 18.1 immutable corpus, 19.1 phase dispatch and pinning, 20.1 package notices, 21.1 sandbox, 22.1 supervision, 29.1 ordered intake and final release requalification. Preserve all previous checks, non-root UID, dropped capabilities, no privileged access, bounded private storage, no client config or credential forwarding. Use the same production conversion settings.
- Seams under test: repeat every format with the signed-off text and image expectations, including scanned and mixed pages and real external references. Verify readable marked cells and chart labels with independently inspected pixel evidence. Repeated corruption or self-comparison alone cannot establish legibility.
- Review focus: no release from partial output, phase or commit mismatch, no hidden test-only changes in production. Inspect process termination and residue on active cancellation, timeout and fresh process after a stopped job. Confirm macro refusal, no external access or inherited secret. Record the final commit, immutable image ID and evidence on #1034.

Required evidence: Run guardrails and deployment tests for bare and named phases, invalid or missing inputs and failed driver. Build with pnpm deploy:build, run pnpm test:material-image reader twice per fixture internally plus inventory and sandbox on the same disconnected candidate. Require expected text, readable bilingual visuals, identical order and content, no leaked markers or remaining jobs after completion, abort, timeout and restart.

## Task 31.1 contract

Change surface: bounded material multipart reader for Web Requests, shared Import outline rules and canonical plan and run control encoding.

- Invariant: exactly one strict control and one source, with byte limits applied before decoding. Parse arbitrary chunk boundaries without changing binary bytes, leaking fields or returning partial material. Stop reading on overflow or abort and release the stream. Do not call a converter.
- Siblings: existing Import schema and iterative outline traversal, 29.1 source port, 32.1 binding, plan/run handlers, 35.1 public route and 51.1–52.1 client. Preserve direct JSON Import behavior, including map-only childless root and node targeting with unique IDs. Keep the shared encoder browser-safe.
- Seams under test: Request headers and stream, phase-specific control validation, and projected run sizing with the entire plan echo. Use compact UTF-8 JSON without BOM, object keys in UTF-16 order, array order unchanged, ECMAScript scalar escaping. Support valid deep outlines without recursive stack failures. Project observed body less raw control plus canonical run control.
- Review focus: boundaries split across chunks and lookalikes in files, duplicate or unknown parts and fields, raw NUL, malformed UTF-8, extra or missing plan, opaque upload versus strict paste, cancellation while stalled, fixed errors with no user data.

Required evidence: Vitest: exact and one byte over declared and streamed 22 MiB body, 1 MiB paste/control, 20 MiB file and both projected limits. Excess gives 413 material-too-large with limit=control for control overflow. Missing media boundary gives 415, malformed framing, duplicate IDs, mixed sources, malformed control and paste give 400. Check opaque MD/TXT, full echo, deep valid/invalid targets and JSON Import regressions. A browser form preserves 会议.DOC and binary bytes. Marked malformed or failed streams reveal no filename, content or diagnostics. Abort while stalled stops pulls, releases the lock and returns no prefix or private reason.

## Task 32.1 contract

Change surface: server-only material consent and the existing AI service resolution boundary.

- Invariant: issue and confirm against the actual resolved service snapshot. Preserve the mock override, user-first resolution, platform defaults, unavailable states and ordinary AI service cache behavior. Only kind, safe origin and model identify the destination publicly. Include the effective port and omit URL path, credentials, query and fragment. Mock origin is null.
- Siblings: authenticated session and account identity, resolved provider factory, 29.1 intake, canonical control and plan echo (31.1), 33.1–34.1 preparation and execution. Distinguish same-user sessions. Use a standard library MAC and a process-local random key as D3 requires. Keep serialization deterministic, unambiguous and safe for deep outlines. No new persistence, logs or public raw credentials, material, hashes or private settings.
- Seams under test: freshly resolved effective endpoint, protocol, credential, model, context, original bytes, format, ordered parts (including visual bytes), title, roots, scope, target, session, public plan counts and costs. Bind all with expiry. A restart invalidates prior plans. Use only already selected provider, no fallback, probes or model calls.
- Review focus: fail closed on malformed or stale binding, safe origin projection, private configuration never escapes in a result, consistent snapshot through run and exact five-minute boundary.

Required evidence: Vitest: same inputs at issuance and +299999 ms pass, +300000 ms and restart fail. Reject changed session, owner, same-origin path, key, provider, scope, target, outline, equal-size source, changed part/order or counts and altered costs as stale. Verify destination redaction, deep outlines, provider precedence and unavailable states with zero live calls. Run existing service tests and scoped coverage.

## Task 33.1 contract

Change surface: server-side material plan handler after authenticated admission.

- Invariant: prepare using the real request reader, selected service, intake, planner and consent issuer. No model calls, probes, fallback, map reads or writes. Return only the no-store public disclosure after the complete echo fits. No retained files, extracted content, private configuration or raw diagnostics.
- Siblings: 29.1 intake, 31.1 framing and byte projection, 32.1 resolution and binding, 34.1 run and 35.1 publication. Keep direct JSON Import unchanged. Preserve control and original bytes through preparation, including selected-node scope. Reuse the same deterministic planner with the effective context, not a second estimate.
- Seams under test: authenticated plan phase using controlled services and material sources. Return exact format, counts, destination, strategy, budget, scope, target and binding. Use full call ceilings including retries and synthesis even with a single segment.
- Review focus: zero outbound traffic on every outcome, abort propagation, no-store errors and success, no private data in responses or logs, exact projected body with framing and binding.

Required evidence: Vitest covers map and node, whole paste and visual files, single and multiple segments, 200 no-store disclosure and zero provider calls. Reject malformed input, unavailable service or settings (503), conversion failures, cancellation and impossible budgets without a plan. Use marked source text, filename, endpoint and session. All successes and failures are no-store with neither private markers nor underlying diagnostics in the response or logs. Projected control and body pass at 1 and 22 MiB, excess by one gives 413 with limit=control only on control overflow. Verify JSON Import regressions.

## Task 34.1 contract

Change surface: confirmed material phase of the internal server handler and shared Import SSE delivery.

- Invariant: use the same preparation as plan. Re-read source and recompute the selected service snapshot and budget. Confirm against the authenticated session, entire echo, parts and cost before any inference. Reject stale or expired valid requests with 409 material-plan-stale and no model traffic. Never automatically retry a stale plan.
- Siblings: 33.1 plan, 32.1 consent, 17.1 complete material execution, the existing Import event framing, direct JSON Import and Chat. Use the confirmed provider only. Keep plan errors and SSE no-store. Preserve original JSON behavior and ordinary Import truncation semantics.
- Seams under test: round-trip plan to run through the handler using offline providers. Whole paste streams progressively. File and segmented work releases operations only upon successful complete generation. Never send private segment notes, raw errors, session data or usage. Forward cancellation on request abort and stream cancellation. A disconnected consumer receives no subsequent frames.
- Review focus: one connected terminal done or error with fixed code and source, no ops for staged failure, no retry after a staged op, no fallback or extra calls. No duplicate publication machinery.

Required evidence: Vitest: changed material, owner or service, edited costs and expired binding return no-store 409 before calls. Confirmed run gives 200 SSE with ops and one done including truncation. Check whole paste progress, file and single/multi-segment success, unsupported images, missing evidence, middle failure, timeout, both disconnect paths, no private markers in errors or logs and JSON Import/Chat regressions. After successful extraction, oversized synthesis notes must yield one material-too-large SSE error, zero ops, no synthesis call and no retry. Use only mock or recorded providers.

## Task 35.1 contract

Change surface: authenticated POST /api/ai/material route, account session guard, OpenAPI, snapshot, Hurl and verification inventory.

- Invariant: enforce multipart media and boundary (415), refuse cross-site browsers and cross-origin preflight (403), require an authenticated session and matching mandatory session binding (401) before any body read. No permissive CORS. Never trust caller-supplied forwarded headers to authorize another site. Respect the supported same-origin proxy. Return no-store success and errors, with no diagnostic, cookie or raw material exposure.
- Siblings: shared account admission and optional binding behavior for existing JSON callers, 31.1–34.1 handler and consent, 30.1 offline reader, existing JSON Import, mock verification server and contract snapshots. No map ownership lookup or write. Pass the actual authenticated session to the existing handler. Preserve server-side credentials and all old route behavior.
- Seams under test: real route with controlled session and mock service, Hurl against the local mock server and real Postgres. Publish plan and run on the same endpoint. Document required control fields and complete echo, canonical encoding, sizes and projection, part-specific errors, five-minute staleness, strategy and cost, no-store and SSE terminal details. Register the route and include a changeset.
- Review focus: before-body rejection, defense against mismatched session and browser origins, no model calls on refused inputs, no accidental OPTIONS allowance, exact schema and runtime parity, smoke evidence independent of real models.

Required evidence: Vitest: same-origin reverse proxy succeeds. With valid credentials and binding, cross-site even with forged forwarded headers returns 403 before body. Cross-origin OPTIONS returns 403 without CORS. Missing or wrong binding gives 401 before body while existing JSON callers may omit it. Cover unreadable body on admission failures, successful plan and confirmed run, 409 mismatch/expiry, 400/413 including control limit, 422 format and conversion, 503 busy or unavailable, safe 500, terminal failures and no-store. Run pnpm test:integration, pnpm smoke (415, 401, 403, 400, 413, valid plan, deterministic stale, SSE success and error), pnpm test:contract and pnpm test:guardrails. Record exits and evidence for each, plus docs and strict spec checks.

## Task 36.1 contract

Change surface: map domain MindMap type and the single parseMindMap runtime reader.

- Invariant: schema 1 permits only the optional map-level layout LR, TB or BOTH. Preserve absence, explicit LR and every other field. No write or migration on read. Do not default invalid values.
- Siblings: map version reader, account persistence and HTTP validation use this domain shape. Keep all strict node fields, primary and floating positions, duplicate-ID checking and TreeOp rules unchanged. No parallel parser.
- Seams under test: parse the actual map shape including full forests. Check the static type and runtime for agreement. Preserve existing invalid-op diagnostics, detached output and input immutability.
- Review focus: case sensitivity, present undefined versus omission, no preference inside any node, no loosening unknown fields.

Required evidence: Vitest parses old maps without inserting layout, round-trips each explicit value and rejects null, undefined, numbers, wrong case, unknown direction, layout on primary, nested or floating nodes and duplicate IDs across trees. Verify affected consumers and types.

## Task 37.1 contract

Change surface: shared schema-1 MindMap in OpenAPI, its recorded snapshot and contract assertions.

- Invariant: one optional string enum on MindMap, exactly LR, TB and BOTH. Omission means LR without introducing a stored default or changing schema version.
- Siblings: 36.1 strict domain reader, MapEnvelope references from GET, PUT and restore, MindNode and MapVersionSummary, 400 invalid-map. Preserve all required keys and strictness. Do not add layout to versions or nodes.
- Seams under test: parse actual OpenAPI with the existing YAML library. Verify the shared references, exact allowed values and optionality in addition to snapshot parity. Review generated snapshot change against the source.
- Review focus: old payload compatibility, no alternate map schema, matching failure response and no unrelated snapshot drift.

Required evidence: Run pnpm test:contract for exact optional enum, schema number 1, unchanged strict nodes and version fields, GET/PUT/restore references and invalid-map. Require byte-identical snapshot, current domain regression tests and documentation checks.

## Task 38.1 contract

Change surface: real PostgreSQL map repository and authenticated save, read and restore integration evidence.

- Invariant: the live map owns its optional direction. Layout and title are not content. Only changed roots consume the normal save window. Keep version payloads roots-only and restore the previous roots under the current preference.
- Siblings: 36.1 parser, 37.1 envelope, PostgresMapStore, route responses, account-scoped list and restore. Use existing RLS roles and real transactions. Seed and inspect isolated test data only. Do not replace persistence with mocks or change the SQL clock.
- Seams under test: save incoming timestamps and rename, preserve an absent preference and BOTH on restore. Confirm the fresh database timestamp matches response, later GET and list order against another map. Exercise another owner with the same map ID, including reads, writes and attempted foreign restore.
- Review focus: no sleep-based window tests, before/after version IDs and timestamps, unchanged rows on rejection, no layout values copied into historical roots.

Required evidence: pnpm test:integration on real local PostgreSQL 16 proves no version for layout-only or layout plus rename. A mixed roots and layout save one minute later still snapshots the overwritten roots. Preserve the 10-minute rule and 20-version retention, confirm restore for BOTH and absence, verify list order and isolation for two users. Run contract and type checks.

## Task 39.1 contract

Change surface: editor store metadata action, tree history and existing ordered autosave.

- Invariant: omission and LR are the same effective direction. Same choice makes no change or notification. A real change touches only layout and updatedAt through existing metadata and ordered autosave. Preserve roots, selection, collapse, title, undo and redo. Undo or redo after switching must keep the current direction.
- Siblings: 36.1 parser, save state, rename, history, load, restore, retry and downstream viewport and selector. No backfill on load. Honor store-owned editing, grouping, active AI and restore locks. Preserve bound repository and map identity across outstanding writes. Do not add another save queue.
- Seams under test: real editor state, fake clock, repository writes and retry. Distinguish old and explicit values even with equal timestamps when restoring metadata, keep normal size-limit failure behavior and never silently truncate.
- Review focus: no-op identity, effective timestamps, pending cross-map writes, failure state, retry and content history preservation.

Required evidence: Vitest: omitted LR and same explicit choices do nothing. Two switches 200 ms apart save only the latest 500 ms after the second. Preserve selection and collapse. Undo, switch and redo without restoring stale metadata. Check no map and locked states, outstanding writes, retry with current layout and the 1 MiB save boundary including one byte over. Verify affected consumers and existing autosave tests.

## Task 40.1 contract

Change surface: shared layoutForest projection for upright top-down trees and facing edge orientation.

- Invariant: one deterministic geometry implementation for LR and TB. A primary root starts at (0,0), each floating root stays at its exact anchor. Respect visible tree boundaries and original preorder. No mutation or edge between trees.
- Siblings: measurement and wrap estimation, contentBounds, canvas flow elements, node drop and export ACL. Preserve LR output and existing explicit LR callers. Never rotate labels or swap returned dimensions. Keep invalid-size fallback and finite anchor validation.
- Seams under test: TB uses measured widths for separation and heights for progression. Siblings follow array order left to right, children strictly below their parents for positive gaps. Supply bottom-to-top orientation from the shared projection. Preserve collapse pruning before layout.
- Review focus: stable old LR coordinates, unequal heights and wide siblings, multilayer non-overlap, zero gap, mixed estimates, invisible descendants and independent floating trees.

Required evidence: Vitest compares deterministic LR, TB with uneven measurements, wrapped CJK and Latin text, collapsed subtrees, incomplete measurements, custom gap, facing edges, bounds and negative floating anchors. In TB invalid measurements use the wrapped estimate and non-finite floating anchors fail. Confirm input unchanged and exercise existing consumers. Check geometry and size bounds here. Task 72.1 owns the 500-node production performance walk.

## Task 41.1 contract

Change surface: shared measured forest projection and per-edge orientation for BOTH.

- Invariant: the original full root child array determines side. A/C right, B/D left. Restart for each floating tree, maintain top-to-bottom order per side and keep all descendants on the same side. Never reorder the stored map or emitted preorder. Only a structural edit may reindex siblings.
- Siblings: shared LR and TB calculation, visible layout bounds, history, later canvas, drop ranking and image export. Preserve LR and TB, upright box measurements, collapsed pruning, anchor validation and position of every root.
- Seams under test: measure unequal children and grandchildren on each side. Advance horizontally beyond the facing edges, including left-to-right attachment for every mirrored edge. No overlap within one tree, even with zero gap and unequal widths. Distinct trees may overlap.
- Review focus: one canonical layout routine, no duplicate roots or synthetic edges, negative bounds, stable identity on collapse and reindex on delete then undo.

Required evidence: Vitest checks alternating siblings, descendants and facing sides, repeated roots and fixed anchors, collapsed siblings/roots, odd and single-child cases, invalid measurements and non-finite anchors, deterministic order and bounds, deletion and undo, LR/TB and downstream regressions.

## Task 42.1 contract

Change surface: canvas projection, React Flow nodes and edges and the exterior collapse control.

- Invariant: use map.layout with omission meaning LR and the single shared projection. Connect facing midpoints, including both sides of each bilateral root. Do not derive left/right from global coordinates. Keep one control on the exterior of each parent, below in TB, outward on BOTH branches and right on LR or bilateral roots.
- Siblings: measured sizes, collapse metadata including hidden descendants, React Flow handle identity and remeasurement, selection, logical keyboard navigation, floating trees and original tree order. Preserve LR styling, focus, editing and touch hit areas. Do not rotate titles or include controls in node measurements.
- Seams under test: actual canvas data and renderer, mixed depths, side reassignment on edit and undo, layout changes with unchanged measured sizes, collapsed branches without visible outgoing edges and independent floating roots.
- Review focus: avoid stale handles or extra control copies when changing layouts, keep arrow navigation logical and selected nodes stable, ensure no console errors in a real browser.

Required evidence: Vitest covers measured incoming and outgoing edges, both root handles, control position and counts, selection, collapse and keyboard navigation in LR, TB and BOTH. Playwright loads saved layouts and checks visible edges and controls in the actual DOM with screenshots and zero console errors. Run affected layout and canvas suites and pnpm e2e.

## Task 43.1 contract

Change surface: canvas viewport lifecycle on effective layout changes.

- Invariant: one settled automatic fit per effective layout change. Treat absent layout and LR as equal. Use visible measured bounds across all trees with the existing padding and 25–100% automatic limits, centred at the minimum for oversized content. Exclude hidden descendants. Preserve prior single-node opening and explicit manual fit behavior.
- Siblings: measured sizes, viewport initialization, ordinary edit reveal, manual pan/zoom, reduced motion, replacement and unmount. Keep selection, tree structure, collapsed flags and anchor positions. Do not persist zoom or recenter on ordinary edits.
- Seams under test: rerender with the same map ID and a new direction, existing measurements, delayed measurements, stale callbacks, hidden and floating nodes. A later switch supersedes outstanding work. User navigation and unmount cancel pending fits. Do not replay an old map’s fit.
- Review focus: stale measurement and cancellation races, repeated identical choices, actual visible bounds after wrapping, continued manual navigation.

Required evidence: Vitest checks centre, padding, normal zoom and both limits with all visible trees, one fit per effective change, rapid supersession, cancellation by manual navigation, replacement and unmount, no fit on ordinary edits, LR omission or same choice. Verify motion and opening regressions. Playwright plus screenshot and zero console errors for the canvas.

## Task 45.1 contract

Change surface: active canvas node drag and editor layout-change guard.

- Invariant: the drag owns its captured map, measured projection, membership and input identity until stop or cancellation. Refuse an effective layout switch during an active drag without touching content, history, autosave, selection or viewport. Expose the actual guard to downstream menu code without adding a second gesture implementation.
- Siblings: 39.1 setLayout, 42.1 canvas handles, 44.1 node drop, store commit and 48.1 command enablement. Preserve existing threshold, click, keyboard, tap, multi-touch, cancellation, motion and one-step history behavior.
- Seams under test: real editor actions and the canvas drag hook. Replacement (including reused node IDs), remeasurement or changed membership invalidates old mouse or touch release. Cancel on blur, Escape, pointer or touch cancellation and unmount. A stale event or cleanup cannot release a newer owner.
- Review focus: no sticky lock or stale operation, no extra render-driven cancellation, immediate busy state and safe recovery for next mouse or touch gesture.

Required evidence: Vitest covers live refusal, stale stop on replacement and reflow for pointer and touch, cancellation, teardown, new valid gesture and one undo. Exercise normal and refused drops, absence of stale save or history and direction switch after release. Playwright verifies drag and touch with screenshot evidence and no console errors. Run pnpm e2e.

## Task 46.1 contract

Change surface: export ACL, measured expanded geometry and SVG serialisation feeding PNG.

- Invariant: use the editor’s current unsaved direction and export-specific measured boxes through the one shared forest projection. Expand every node without changing the original. Keep primary and floating anchors even on overlap. Preserve padded negative extents, preorder, title wrapping and one path per true edge.
- Siblings: 40.1 and 41.1 measured orientations, export ACL and image read model, SVG writer and PNG rasterisation. Keep LR as the absent default and preserve image scale limits. No node notes, selection or controls in the output. Keep Markdown and OPML independent.
- Seams under test: once oriented, start and end at facing midpoints. Horizontal controls use the midpoint x at each endpoint y, including mirrored sides. Downward controls use midpoint y at each endpoint x. No second direction algorithm or dependency on saved state.
- Review focus: asymmetric measured sizes, mirrored descendants, hidden branches, orientation in floating trees, missing or invalid inputs, no partial SVG and existing privacy rules.

Required evidence: Vitest checks exact horizontal, left and vertical cubic paths, sizes, 24 px padding, negative anchors and overlapping expanded roots, omitted LR parity, invalid measurement and unchanged input. Verify PNG consumes the same SVG, existing size limits and absence of notes and controls. Run affected export and layout suites.

## Task 47.1 contract

Change surface: structural export contract tests at the export ACL and both existing serialisers.

- Invariant: only changing the visual direction cannot change either structural file. Preserve the map’s original root and descendant order, including hidden children and notes. Never include layout or positional metadata.
- Siblings: toReadModel, toMarkdown, toOpml, the current map title and UTF-8 file encoding. Keep both serializers canonical and verify from a full map input. Do not derive expected strings by running the same serializer.
- Seams under test: same shared forest with interleaved odd and even branches, a collapsed subtree, notes and floating roots. Test original omission, explicit LR, TB and BOTH. Keep inputs unmodified.
- Review focus: exact bytes, including separators, escaping, structure and line endings, compared to independent expectations rather than only cross-direction equality.

Required evidence: Vitest asserts full UTF-8 byte equality for both formats against fixed expectations in each direction and rejects a controlled reordered or incomplete comparison. Run existing structural suites, typecheck and boundaries.

## Task 48.1 contract

Change surface: shared responsive view menu and effective layout selection on desktop and in 更多.

- Invariant: a single accessible group in order LR, TB, BOTH with exactly one selected. Use current store metadata, default absent LR and existing setLayout. No write or viewport jump for the effective choice. No model needed. Preserve focus and keyboard navigation.
- Siblings: header, 更多, session entries, 导出, 版本, 对话, save and AI status, busy states, active drag, editing, modal and restore. Recheck locks during action. A blocked action must not commit or change the map. Keep existing controls reachable, including Stop. Do not expose a placeholder regeneration item.
- Seams under test: desktop 视图与操作 after 版本 and before 对话, and below 640 only as a submenu immediately before the final 导出 and 版本 entries. Dismissal returns focus to the trigger at the current width. Keep the selector available when AI is unavailable. Sync current user-facing LR-only limitations while preserving original historical requirements.
- Review focus: no overflow at 640 and 1280, narrow ordinary and administrator order at 390, active marks, click/keyboard behavior, identity changes and blocked commands.

Required evidence: Vitest and Playwright verify exact order, active states for all layouts, keyboard operation, Escape and focus return on both widths, busy and unavailable cases, saved direction and unchanged prior controls. Run pnpm e2e with screenshots at 390, 640 and 1280, no unexpected console errors, docs and affected coverage.

## Task 49.1 contract

Change surface: Playwright editor acceptance with two independent clients, two maps and real local persistence.

- Invariant: direction belongs to the map, survives autosave and restore, and does not create a version by itself. Omitted layout stays absent until changed. A second map still opens LR.
- Siblings: 36.1–39.1 persistence, 41.1–43.1 measured layout and 48.1 selector. Use separate real browser contexts for one synthetic account, no shared client caches or mocked persistence. Read original and restored content through the normal UI and local map service.
- Seams under test: visible branch positions and current radio mark, network save completion, fresh open or reload, same-owner control map, new content version and restore. Check version list before and after content changes. Cleanup contexts and capture errors on both pages.
- Review focus: no timing assumptions about autosave, real evidence on both widths, no secrets or session state in files or output.

Required evidence: pnpm e2e with mock: old LR to BOTH, saved geometry in an independent browser, second map unchanged LR, zero layout-only snapshots, real content edit creates a version, restore retains BOTH and the earlier roots on subsequent read. Inspect narrow and desktop screenshots and require zero unexpected browser errors.

## Task 50.1 contract

Change surface: Playwright coverage of editor image downloads while a layout write is pending.

- Invariant: the two real downloads reflect the same current fully expanded tree even while storage still holds the earlier direction. The canvas stays collapsed and the floating root keeps its anchor.
- Siblings: editor layout menu, save controls, export menu, SVG producer and PNG rasterization. Preserve existing LR and structural export tests.
- Seams under test: hold writes through paired downloads, inspect the actual SVG geometry and decoded PNG pixels against the fixture, including the floating subtree. A stale or incomplete image must fail even if its dimensions are valid.
- Review focus: independent layout expectations, image scale and bounds, no sleeps, release held requests on failure, use test-owned download paths and synthetic data only.

Required evidence: pnpm e2e with mock: hold saves after switching from LR. In BOTH assert A and C right, B left, hidden D further left. In TB assert A, B, C below the root in order and D below B. Check both images for each direction with floating tree and bounds, verify the editor still hides D and saves resume. Inspect screenshots and require no unexpected browser errors.

## Task 51.1 contract

Change surface: AiSource and the map HTTP adapter for authenticated planning only.

- Invariant: one selected source and outline produce one cancellable same-origin plan. No disclosure on failure, cancellation, malformed or inconsistent response, or a projection that cannot be echoed. No automatic run, redirect or retry.
- Siblings: session binding, existing AI HTTP methods and test sources, map outline projection, shared plan schema, canonical control encoding and size projection, material route. Reuse contracts through allowed boundaries without taking server code into the browser.
- Seams under test: inspect actual multipart fields at injected fetch, including unmodified UTF-8 or one opaque file. Check response status, media type, no-store, destination shape, source, scope, target, strategy, segment and call counts, context and binding. Distinguish segmented synthesis with one segment from whole.
- Review focus: no notes, layout, positions or filenames disclosed as outline. Preserve raw line endings, valid deep targets, compact projected run bytes and framing width. Keep cancellation effective during reads, and retain typed server errors including the control limit.

Required evidence: Vitest at HttpAiSource with map and node, file and mixed-newline paste. Reject dual or missing sources and invalid target. Cover inclusive 1 MiB paste/control, 20 MiB file and 22 MiB body ceilings and overflow, especially echoed run control. Reject malformed and mismatched plans, missing binding, redirects and aborted reads without a second fetch. Run existing JSON adapter tests, typecheck and boundaries.
