# Spec Delta

## ADDED Requirements

### Requirement: Authentication JSON bodies are byte-bounded

`POST /api/auth/register` and `POST /api/auth/login` SHALL reject a JSON body larger than 16384 bytes with 413 `{ "error": "too-large" }`. The limit SHALL apply to both a declared `content-length` and the actual bytes read when the declaration is absent, malformed or smaller. Rejection SHALL occur before account, database, session or password work. A body of exactly 16384 bytes SHALL continue to the existing parser, and malformed UTF-8 or JSON SHALL retain 400 `invalid-input`; unsupported media types retain their existing 415 precedence.

#### Scenario: Declared overflow

- **WHEN** either authentication route receives a JSON request whose declared content length is 16385 bytes
- **THEN** it answers 413 `too-large` without reading the body or invoking account/database/session work

#### Scenario: Streamed overflow

- **WHEN** either authentication route receives a body whose actual streamed bytes exceed 16384 without a truthful oversized declaration
- **THEN** it stops reading at the overflow and answers 413 `too-large` without account/database/session work

#### Scenario: Limit and encoding compatibility

- **WHEN** a body is exactly 16384 bytes but otherwise invalid, or contains malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no account or session is created
