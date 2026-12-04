# Spec Delta

## ADDED Requirements

### Requirement: Generate JSON body is byte-bounded

After the existing JSON and session checks, `POST /api/ai/generate` SHALL reject a body larger than 16384 bytes with 413 `{ "error": "too-large" }`, before provider resolution or provider work. The limit SHALL cover both declared `content-length` and actual streamed bytes. Exactly 16384 bytes SHALL continue to the existing body schema; malformed UTF-8 or JSON SHALL retain 400 `invalid-input`, and 401/415 ordering SHALL remain unchanged. The published OpenAPI contract SHALL describe this 413 response.

#### Scenario: Declared overflow before provider resolution

- **WHEN** a signed-in user posts JSON with declared content length 16385 bytes
- **THEN** the response is 413 `too-large`, the body is not read, and neither provider resolution nor provider work occurs

#### Scenario: Chunked overflow before provider resolution

- **WHEN** a signed-in user streams more than 16384 bytes without a truthful oversized declaration
- **THEN** the response is 413 `too-large` and neither provider resolution nor provider work occurs

#### Scenario: Existing validation at the limit

- **WHEN** a signed-in user posts exactly 16384 bytes that fail the existing body schema, or malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no provider is called
