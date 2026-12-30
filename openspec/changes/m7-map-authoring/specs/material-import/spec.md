## ADDED Requirements

### Requirement: Plan before any material leaves for the model

The editor SHALL use `POST /api/ai/material` for one paste or one file. Both phases require multipart/form-data with a boundary (415 `unsupported-media-type` otherwise), authenticated session and mandatory matching `x-mindsprout-session-binding` (401 `unauthenticated`). Reject cross-site browser requests (403 `forbidden`), permit no cross-origin preflight. Check these before reading bytes. All responses are no-store. No server map read or mutation is needed. Direct JSON callers of `POST /api/ai/import` retain their published contract, including refusal on context overflow.

Bound declared and streamed multipart bytes at 22 MiB, control at 1 MiB, the paste at 1 MiB UTF-8 and file at 20 MiB, inclusive. Refuse excess with 413 `material-too-large`. Require one strict UTF-8 JSON part `control` with `phase` (plan or run), `scope`, `targetId`, `title`, `roots` and, only on run, `plan` echoing the whole planning response. Apply the Import JSON outline and target rules, including unique IDs at arbitrary depth. A replacement uses a detached single childless root. Require exactly one part named `file` or nonblank `text`. Malformed multipart, invalid fields, duplicate or unknown parts and invalid target yield 400 `invalid-material`. Count raw bytes against the transport limits before decoding any part. Decode only control and paste as strict UTF-8. Reject malformed UTF-8, raw NUL or a blank value in either with 400 `invalid-material`, as for malformed control JSON. Treat file bytes as opaque until the format reader checks them under `document-intake`. A blank file gives 400, malformed UTF-8 or NUL in MD/TXT gives 422 `unsupported-material`, and any byte overflow takes precedence with 413. Resolve the current user's provider as for Generate with the same unavailable errors. Never fall back.

Planning SHALL perform local conversion and budgeting only. Return 200 JSON with:

- `destination` containing `kind` (platform, user or mock), `origin` (scheme, host and effective port only, null for mock) and `model`. Do not expose path, query, credentials or headers.
- `source` containing `format` (paste, doc, docx, md, pdf or txt), `bytes`, `pages` (zero for unpaginated), `visuals` and `textBytes` after extraction.
- `scope`, `targetId`, `strategy` (whole or segmented), `segments` (one for whole), `maxCalls` (including allowed retries), `contextTokens` and `binding` (opaque, session-bound, short lived).

Bind the full provider configuration including endpoint and credential revision, source bytes and format, outline, target, effective plan and expiry using server-side authenticated state with no retained source. Valid for five minutes from issue, expired at the boundary. A run SHALL reparse the same source and recheck the session, resolved configuration and plan before any model request. Reject changed or expired confirmations with 409 `material-plan-stale` and require fresh disclosure. Never send private material to a redirected destination. No supplementary probe or unconfirmed automatic resubmission.

Before returning a plan the server SHALL project the run control with phase `run` and the complete issued plan including its binding. Both editor and server SHALL encode the projected control as compact UTF-8 JSON without BOM or whitespace between tokens, sorting keys of every object by ascending UTF-16 code units, preserving array order and using ECMAScript JSON.stringify escaping and scalar representation. The editor SHALL keep multipart framing the same byte length across phases (including boundary width and part headers) and send the identical source bytes. The projected run body size is the observed plan body size less the received control bytes plus the projected control bytes. A projected control over 1 MiB or projected body over 22 MiB SHALL fail planning with 413 `material-too-large` before consent. For control overflow include `limit: "control"` so the editor advises reducing the map outline. Recheck actual byte limits on run. Publish these limits, encoding rules and errors in OpenAPI.

#### Scenario: The issued plan must fit its own confirmation

- **WHEN** otherwise valid planning inputs project a run control of 1,048,576 bytes and another of 1,048,577 bytes with the same tiny paste
- **THEN** the former can be confirmed and the latter receives 413 with `limit: "control"` before consent, despite both plan requests fitting
- **AND** a projected multipart body of 23,068,672 bytes passes the total-size check while one extra byte gives 413 without model traffic

#### Scenario: Part-specific decoding

- **WHEN** invalid UTF-8 or a raw NUL occurs in control, paste or an MD/TXT upload, each in a separate valid-sized request
- **THEN** control and paste return 400 `invalid-material`, while MD/TXT return 422 `unsupported-material` and binary DOC bytes are passed unchanged to the format reader
- **AND** a blank control, paste or file returns 400 and an oversized part returns 413 before decoding

#### Scenario: An upload is not an AI submission

- **WHEN** a signed-in user plans a node import of a five-page PDF containing two visual pages
- **THEN** the response describes the node, five pages, two visuals, destination and call ceiling with zero provider traffic

#### Scenario: Form sent from another site

- **WHEN** a cross-site multipart request has a valid cookie and matching binding
- **THEN** the server rejects it before file conversion and no AI request is made

#### Scenario: Binding and limits

- **WHEN** the session binding is missing or wrong
- **THEN** the server returns 401 before reading the first part
- **WHEN** an authenticated upload omits Content-Length but exceeds a part or total ceiling by one byte
- **THEN** reading stops with 413 even if earlier parts were valid

#### Scenario: Source or destination changes

- **WHEN** equal-length source bytes are swapped, the target changes, the user changes the model endpoint at the same origin, the echoed totals change or the plan reaches five minutes
- **THEN** run returns 409 without provider traffic and the user must plan again

### Requirement: Consent covers the complete model input

Before run the editor SHALL show the destination kind, origin and model, selected scope, format, total source size, all pages or full text, visual count, whether map title and node outline are included (node only), segment count and maximum provider calls. Warn of extra latency and potential cost for every segmented strategy, including a single segment followed by synthesis. Show whether image understanding is required. Offer cancel or explicit submit. Return 413 `material-too-large` when planning cannot fit. No original file binary, local path, filename, metadata or hidden linked resource goes to the model. Supply ordered extracted material, including inline images, as data. Reject an unsupported or incomplete visual result. No text-only fallback. Use the same provider snapshot for the whole run.

#### Scenario: Long source

- **WHEN** the planner needs three segments for a selected node
- **THEN** the user sees the extra-work warning, outline disclosure and call ceiling before submitting, and cancelling causes zero model calls

#### Scenario: Missing modality

- **WHEN** a selected text-only endpoint refuses image blocks or returns no required observations
- **THEN** show the corresponding unsupported or incomplete error, preserving the map and current settings

### Requirement: Completion and failure have distinct terminal outcomes

After admission run SHALL respond with 200 SSE in the Import op/done/error format. Extend errors with `vision-unavailable`, `material-incomplete` and `material-too-large`. No private content in errors, telemetry, URLs, temporary names or logs. Abort on request cancellation or stream disconnect, release all resources on every exit. Forward ordinary whole paste ops as available. For a file or segmented run hold validated operations until every required part succeeds. A late client interruption during delivery SHALL still discard the batch. Preview clients always isolate their candidate. A complete ordinary result reaching the output cap retains the usual visible truncation warning. A missing input segment is a failure, never output truncation.

#### Scenario: Middle segment fails

- **WHEN** the second of three segments times out
- **THEN** the stream ends in one error without ops, later model work is cancelled and neither the tree nor history changes

#### Scenario: Disconnect during delivery

- **WHEN** file processing succeeds but the connection closes after the first op before done
- **THEN** no part of the candidate is committed and no automatic paid retry starts

#### Scenario: Published contract

- **WHEN** the route is registered
- **THEN** OpenAPI, snapshot, key route inventory and Hurl cover multipart admission, planning, confirmed run, stale response and terminal SSE errors using only the mock
