## MODIFIED Requirements

### Requirement: An import that does not fit is refused

A direct JSON Import request to `POST /api/ai/import` SHALL be checked once against the resolved context length with the ratio 1, after provider resolution and before any provider call. When it does not fit, the import stream SHALL end with `error` `context-too-large` and no provider call SHALL be made (`ai-import-api`). This endpoint SHALL have no compaction step. The editor’s multipart material endpoint follows “Material is planned against the selected model” instead.

#### Scenario: Import too large for the context

- **WHEN** `AI_PROVIDER=mock`, `AI_CONTEXT_TOKENS=1000`, and a direct JSON caller imports a text of 3000 CJK characters
- **THEN** the import stream ends with `error` `context-too-large` and the mock is not called

#### Scenario: Import ignores calibration

- **WHEN** the map's latest chat turn recorded a ratio above 1 and an import request's estimate is exactly at the bound
- **THEN** the import is sent to the provider

## ADDED Requirements

### Requirement: Material is planned against the selected model

For `POST /api/ai/material`, both phases SHALL use the same deterministic planner with the resolved model's context length, ratio 1 and the existing four-fifths bound. Estimate each task's initial request using “Occupancy is estimated from the request text” across its actual instruction, outline if present, all part markers and all other text in wire order. Add `1024 × ceil(width / 512) × ceil(height / 512)` for each image using its delivered pixel dimensions. This is an admission estimate. Exclude base64 bytes, chat history, provider usage and chat calibration. Never assume that a fitting request proves the provider can interpret images.

If the whole input fits, the plan SHALL use one whole Import task. Otherwise pack contiguous parts in order into segment extraction tasks, each with its own instruction, ordinal and part markers. The node outline belongs to the tree-producing task only. Take the longest prefix fitting each segment, splitting long text at Unicode scalar boundaries with its source part and half-open scalar range retained. Preserve all whitespace and table delimiters. Each image with its marker is indivisible. A split text part retains its page and part identity on every fragment. A segment SHALL consume source content. Every source scalar and image SHALL appear once across the segments.

Reject with `material-too-large` before model work if no next unit fits, a 17th segment would be required, or even the fixed synthesis instruction, target context and ordered segment labels alone cannot fit. Recheck the actual synthesis input, including the complete ordered notes and observations, before synthesis. If over budget, fail with `material-too-large` without making a synthesis call. Never trim the source, re-summarise notes, drop a segment or omit the outline to make a request fit.

#### Scenario: Mixed input exactly fits

- **WHEN** the bound is 3000 tokens, the text including instruction and all markers costs 952, and the image measures 513 by 512 pixels
- **THEN** the planner selects whole input at 3000, even if the last Chat calibration is 4
- **AND** with 953 text tokens the planner tries segmentation before any model call

#### Scenario: Segment boundaries retain evidence

- **WHEN** a long part contains a surrogate pair at a boundary followed by a scan and another page
- **THEN** concatenating the fragments reconstructs the original text, the pair stays together, the scan appears once before the next page, and repeated planning returns identical ranges

#### Scenario: Planning fails before inference

- **WHEN** a single image does not fit an empty segment, the target alone exceeds the synthesis budget, or packing requires 17 segments
- **THEN** the plan fails without contacting a provider
- **AND** exactly 16 segments pass the count check

#### Scenario: No lossy reduction

- **WHEN** the ordered notes and synthesis overhead exceed the budget by one token
- **THEN** the job fails before synthesis and no tree change is delivered
