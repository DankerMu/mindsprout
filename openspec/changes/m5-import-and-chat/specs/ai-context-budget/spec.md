## Purpose

Keep Import and Chat requests within the configured context length of the model that serves them: measure a request's occupancy from a calibrated text estimate, compact a chat that does not fit by summarising its history and hiding notes, and refuse with a fixed error what still does not fit.

## ADDED Requirements

### Requirement: The context length is configured with the model

Every resolved AI service SHALL carry a context length in tokens:

- the platform provider, including the mock, SHALL use `AI_CONTEXT_TOKENS`, a positive integer, or 500 000 when it is unset or empty;
- a user provider configuration SHALL use its optional context length setting (`provider-settings`), or 500 000 when none is stored.

A user-source request SHALL ignore `AI_CONTEXT_TOKENS`, and a platform-source request SHALL ignore every user setting. A value of `AI_CONTEXT_TOKENS` that is not a positive integer SHALL fail environment validation at server start, naming `AI_CONTEXT_TOKENS` (`api-failure-diagnostics`).

#### Scenario: Platform default

- **WHEN** `AI_CONTEXT_TOKENS` is unset or empty and a platform-source chat is checked
- **THEN** its context length is 500 000

#### Scenario: Platform value

- **WHEN** `AI_PROVIDER=mock` and `AI_CONTEXT_TOKENS=200000`
- **THEN** every Import and Chat request is checked against a context length of 200 000

#### Scenario: Invalid platform value

- **WHEN** the server starts with `AI_CONTEXT_TOKENS` set to `0`, `-5`, `1.5` or `abc`
- **THEN** environment validation fails and its report names `AI_CONTEXT_TOKENS` without its value

#### Scenario: User setting used

- **WHEN** the platform provider is not `mock`, `AI_CONTEXT_TOKENS=200000`, and a user whose configuration stores a context length of 128000 sends a chat message
- **THEN** the request is checked against a context length of 128 000

#### Scenario: User without a setting

- **WHEN** a user-source request is served by a configuration with no stored context length
- **THEN** it is checked against a context length of 500 000, whatever `AI_CONTEXT_TOKENS` is

### Requirement: Occupancy is estimated from the request text

The estimate of a text SHALL be the number of its non-ASCII UTF-16 code units × 1.5 plus the number of its ASCII code units ÷ 3, rounded up once after the sum. The estimate of a request SHALL be computed once over the whole text it sends to the model, its instruction, its prior messages and its user message together, and rounded up once. Tool definitions SHALL NOT be part of the estimate.

#### Scenario: ASCII text

- **WHEN** the text `abcd` is estimated
- **THEN** the estimate is 2

#### Scenario: CJK text

- **WHEN** the text `你好` is estimated
- **THEN** the estimate is 3

#### Scenario: Mixed text rounds once

- **WHEN** the text `a你` is estimated
- **THEN** the estimate is 2

#### Scenario: Surrogate pair

- **WHEN** the text `😀` is estimated
- **THEN** the estimate is 3, counting its two code units

### Requirement: Chat occupancy is calibrated by the map's last reported usage

A chat request's occupancy SHALL be its estimate multiplied by a ratio, rounded up. The ratio SHALL come from the latest stored turn of the same map that has both a reported input token count and a recorded estimate: the reported count divided by the estimate, clamped to the range 0.25 to 4. A turn missing either number SHALL be skipped. Without such a turn the ratio SHALL be 1. An Import request SHALL always use the ratio 1.

#### Scenario: Calibrated ratio

- **WHEN** the latest stored turn of the map recorded an estimate of 1000 and reported 3000 input tokens
- **THEN** the ratio of the next chat request is 3

#### Scenario: Ratio clamped high

- **WHEN** the latest stored turn recorded an estimate of 1000 and reported 10000 input tokens
- **THEN** the ratio is 4

#### Scenario: Ratio clamped low

- **WHEN** the latest stored turn recorded an estimate of 1000 and reported 100 input tokens
- **THEN** the ratio is 0.25

#### Scenario: Provider reports no usage

- **WHEN** every stored turn of the map was served by a provider that reports no usage
- **THEN** the ratio of the next chat request is 1

#### Scenario: Turn without usage is skipped

- **WHEN** the map's latest turn has no reported input tokens, and an earlier turn recorded an estimate of 1000 and reported 2000
- **THEN** the ratio of the next chat request is 2

#### Scenario: No calibrated turn

- **WHEN** the map has no stored turn with both numbers, including after its history was cleared
- **THEN** the ratio is 1

### Requirement: A request fits within four fifths of the context length

A request SHALL fit when its occupancy is at most the context length × 0.8, rounded down. The remaining fifth is left for the model's output.

#### Scenario: Exactly at the bound

- **WHEN** the context length is 1000 and a request's occupancy is 800
- **THEN** the request fits

#### Scenario: One token over

- **WHEN** the context length is 1000 and a request's occupancy is 801
- **THEN** the request does not fit

#### Scenario: Bound rounds down

- **WHEN** the context length is 1001 and a request's occupancy is 801
- **THEN** the request does not fit

### Requirement: Each chat turn records its estimate and reported usage

When a chat turn is stored (`ai-chat-api`), it SHALL record:

- the estimate, with ratio 1, of the request actually sent to the chat provider, after any compaction;
- the input token count the provider reported for the first model turn of that request, including cached input, or nothing when the provider reported none.

#### Scenario: Usage recorded

- **WHEN** a chat turn completes with the mock provider, which reports a fixed input token count
- **THEN** the stored turn records the request's estimate and that token count

#### Scenario: No usage recorded

- **WHEN** a chat turn completes with a provider that reports no usage
- **THEN** the stored turn records the request's estimate and no input token count

### Requirement: A chat that does not fit is compacted in a fixed order

Before the chat provider call, inside the stream, the server SHALL apply these steps in order and stop at the first request that fits:

1. Build the request with every note and the model's view of the history (`chat-history`). If it fits, call the provider.
2. If the history has at least one turn after its latest summary, or any turn when it has no summary, ask the model for a summary of the previous summary, if any, and those turns. The summary's only retry SHALL be the shared provider retry (`ai-provider` "Failed attempts retry once only before the first op"); the route SHALL add none, so a summary costs at most two provider calls. If the summary fails, end the stream with `error` `summary-failed`. On success, store the summary in the history and rebuild the request, which then carries the new summary and no prior messages. If it fits, call the provider.
3. Rebuild the request with hidden notes: selected nodes keep their note text, and every other node that has a note is shown only as having a hidden note (`ai-provider` "Chat sees the whole map as an addressable outline"). The model then cannot change or clear a hidden note; such a call is invalid output (`ai-provider` "Chat emits only validated ops through four tools"). If it fits, call the provider.
4. Otherwise end the stream with `error` `context-too-large`.

A refusal in step 2 or 4 SHALL leave the map untouched and store no turn. A summary stored in step 2 SHALL stay stored when step 4 refuses. The summary request SHALL use the resolved provider, and its text SHALL never be sent to the client.

#### Scenario: Fits directly

- **WHEN** a chat request with full notes and history fits
- **THEN** no summary is requested, the history gains no summary, and the request carries every note

#### Scenario: Fit after summary

- **WHEN** a map has three stored turns and no summary, and the context length lets the request fit only without those turns
- **THEN** one summary is requested, the history gains one summary after the three turns, and the chat request carries that summary, no prior messages, and every note

#### Scenario: Summary succeeds on retry

- **WHEN** the summary's first provider call fails before emitting anything and its second succeeds
- **THEN** exactly two provider calls were made for the summary, the chat proceeds with the second call's summary, and no `summary-failed` error is sent

#### Scenario: Summary failing twice

- **WHEN** a covered turn's message is `mock:summary-fails` and the request does not fit with that turn
- **THEN** exactly two provider calls are made for the summary, the stream ends with `error` `summary-failed`, the history gains no entry and no chat provider call is made

#### Scenario: Fit only after hiding notes

- **WHEN** a map has no stored turns, one selected node with a note and two unselected nodes with notes, and the request fits only without the unselected nodes' notes
- **THEN** no summary is requested, and the request carries the selected node's note text and marks both other nodes as having a hidden note, without their text

#### Scenario: Refusal

- **WHEN** the request does not fit even with hidden notes
- **THEN** the stream ends with `error` `context-too-large`, no chat provider call is made and no turn is stored

#### Scenario: Summary kept after refusal

- **WHEN** a map has stored turns, step 2 stores a summary, and the request still does not fit with hidden notes
- **THEN** the stream ends with `error` `context-too-large`, and the history ends with that summary and no turn after it

### Requirement: A summary covers the model's view and leaves the turns stored

A summary SHALL be requested over exactly the model's view of the history (`chat-history`): the previous summary, if any, and every turn stored after it. The request itself is the Summary task (`ai-provider` "The Summary task condenses earlier conversation"). The covered turns SHALL stay stored and SHALL still be listed in the panel's view of the history; only the model's view changes.

#### Scenario: Summary input

- **WHEN** a summary is requested for a history of turns 1 to 3, summary S, and turns 4 and 5
- **THEN** the summary request carries S, turn 4 and turn 5, and none of turns 1 to 3

#### Scenario: Covered turns stay listed

- **WHEN** a summary covering turns 1 to 3 is stored and the user reads the history
- **THEN** turns 1 to 3 are still listed, followed by the summary marker

### Requirement: An import that does not fit is refused

An Import request SHALL be checked once against the resolved context length with the ratio 1, after provider resolution and before any provider call. When it does not fit, the import stream SHALL end with `error` `context-too-large` and no provider call SHALL be made (`ai-import-api`). Import SHALL have no compaction step.

#### Scenario: Import too large for the context

- **WHEN** `AI_PROVIDER=mock`, `AI_CONTEXT_TOKENS=1000`, and a user imports a text of 3000 CJK characters
- **THEN** the import stream ends with `error` `context-too-large` and the mock is not called

#### Scenario: Import ignores calibration

- **WHEN** the map's latest chat turn recorded a ratio above 1 and an import request's estimate is exactly at the bound
- **THEN** the import is sent to the provider
