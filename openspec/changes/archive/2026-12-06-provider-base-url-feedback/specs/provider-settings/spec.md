## ADDED Requirements

### Requirement: Base URL rejection message states the whole rule

When the settings form rejects a Base URL before Test or Save, it SHALL show `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment` for every rejection cause: a missing or non-http(s) scheme, a value that is not a parseable URL, more than 2048 code units, leading or trailing whitespace, a control character, a query or a fragment. It SHALL send no request and keep every entered value.

#### Scenario: Scheme-less, unparseable or over-long Base URL

- **WHEN** a user presses Test or Save with Base URL `localhost:11434/v1`, with `http://localhost:99999/v1`, or with an `https://` URL of 2049 code units
- **THEN** the form shows `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment`, sends no Test or Save request, and keeps every entered value
