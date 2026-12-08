# Spec Delta

## MODIFIED Requirements

### Requirement: Grow emits only validated ops on the target's children

A Grow attempt SHALL judge only the first tool call its model turn delivers. Validation follows these rules:

- If that call is invalid, the attempt SHALL be invalid output.
- Once a call is accepted, every later call of the turn SHALL be ignored without being validated.
- A later call that the adapter cannot deliver as a complete tool input SHALL still make the attempt invalid output, as it does for Generate. This covers an unfinished or unparseable call and an unknown tool name.
- An attempt without any tool call SHALL be invalid output.
- Invalid output SHALL be rejected, never repaired.

Each action SHALL emit only the following ops, all of which pass the TreeOp schema:

- **`expand`:** one `add_children` on the target, without an index. It carries the call's first 7 children, each with non-empty text and a fresh server id.
- **`examples`:** the same, with at most the first 4 children.
- **`reframe`:** one `replace_children` on the target. It carries the call's first 7 children, each with non-empty text and a fresh server id.
- **`condense`:** for each kept child whose given text differs both from its current text and from that current text's exact outline-encoded form, one `update_node` setting the given text, in child order. Then one `delete_node` for each child that was not kept, in child order.
  - A call that keeps every child with unchanged text SHALL emit no op and SHALL end the attempt normally.
  - A call SHALL be invalid output if it keeps no child, names an alias that is not one of the target's children, names the same alias twice, or gives empty text.

The instructions' child counts (3–7, and 2–4 for examples) are targets for the model. The server SHALL accept any call with at least one child.

Tool argument `text` values are unencoded plain text. No action SHALL decode, repair, or rewrite them. The condense exact-encoded-echo comparison only suppresses an update and never changes emitted text.

#### Scenario: Expand truncates at seven

- **WHEN** the model's expand call offers 9 children
- **THEN** one `add_children` op on the target carries the first 7, all with fresh ids

#### Scenario: Examples truncate at four

- **WHEN** the model's examples call offers 6 children
- **THEN** one `add_children` op carries the first 4

#### Scenario: Short answer accepted

- **WHEN** the model's expand call offers one child
- **THEN** one `add_children` op carries that child and the attempt ends normally

#### Scenario: Second call ignored

- **WHEN** the model makes a valid expand call followed by a second call with an unknown field
- **THEN** only the first call's op is emitted and the attempt ends normally

#### Scenario: Invalid first call

- **WHEN** the model's first condense call keeps `c9` and its second call is valid
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

#### Scenario: Unfinished later call

- **WHEN** an OpenAI-compatible turn holds a valid expand call followed by a call whose arguments are truncated JSON
- **THEN** the attempt is invalid output, no op is emitted, and the attempt is retried once

#### Scenario: Condense ops

- **WHEN** the target has children c1, c2 and c3, and the model keeps c1 with new text and c3 unchanged
- **THEN** the attempt emits `update_node` on c1's id, then `delete_node` on c2's id, and nothing else

#### Scenario: Condense keeps everything

- **WHEN** the model keeps every child without new text
- **THEN** the attempt emits no op and ends normally, without retry

#### Scenario: Condense ignores exact outline-encoded echoes

- **WHEN** current child texts independently contain `<`, `>`, `[`, `]`, backslash, CR, or LF, and the model keeps every child with text exactly equal to that child's outline-encoded form
- **THEN** the attempt emits no `update_node` or `delete_node` and ends normally without decoding or rewriting the returned text

#### Scenario: Condense updates genuinely shortened text

- **WHEN** a child's current text is `A > B` and the model keeps that child with text `A`, which differs from both the raw and outline-encoded forms
- **THEN** the attempt emits `update_node` with text exactly `A`

#### Scenario: No tool call

- **WHEN** a Grow attempt ends without any tool call
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

### Requirement: Grow instructions state one contract per action

Each action SHALL have one fixed instruction that never varies between requests. Every Grow instruction SHALL state all of the following:

- change the map only through the tool;
- call it exactly once;
- each child is a short phrase of at most 40 characters, with no paragraphs;
- write in the language of the map;
- do not repeat a node that already exists in the outline;
- how to read the outline;
- tool `text` arguments are unencoded plain text, and copying outline text restores the original characters instead of copying outline escape sequences.

Each instruction SHALL also state its action's content rule:

- **expand:** 3–7 mutually exclusive children that break down the target.
- **reframe:** 3–7 children along a different dimension from the target's current children.
- **condense:** keep the essential children, drop redundant or overlapping ones, optionally shorten kept texts, and refer to children only by alias.
- **examples:** 2–4 concrete examples of the target.

Real adapters SHALL send the identical instruction and tool definition for the same action.

#### Scenario: Grow instruction content

- **WHEN** each Grow instruction is inspected
- **THEN** it states the shared constraints, including unencoded plain-text tool arguments, and its action's content rule

#### Scenario: Same Grow instruction for real adapters

- **WHEN** the Claude and OpenAI-compatible adapters build a `reframe` request for the same outline
- **THEN** both carry the identical instruction and tool schema, and the outline appears only in the user turn
