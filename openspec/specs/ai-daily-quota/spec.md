# ai-daily-quota Specification

## Purpose

Limit platform-provider Generate and Grow usage with an atomic, RLS-isolated per-user daily ledger in the Asia/Shanghai time zone.

## Requirements

### Requirement: Platform AI requests are limited per user per day

Each signed-in user SHALL have a daily limit on AI requests served by the platform provider, including the platform mock. Every Generate or Grow request served by the platform provider SHALL count as one call. A request that would exceed the limit SHALL answer 429 with the JSON body `{ "error": "quota-exceeded" }`, and no provider SHALL be called. The limit SHALL apply to administrators too.

#### Scenario: Last call of the day

- **WHEN** the limit is 3 and a user has made 2 platform calls today
- **THEN** the next Generate request streams normally, and the user has 3 calls today

#### Scenario: Over the limit

- **WHEN** the limit is 3 and a user has made 3 platform calls today
- **THEN** a Grow request answers 429 `quota-exceeded` and no provider is called

#### Scenario: Modes share one limit

- **WHEN** the limit is 3 and a user has made 2 Generate calls and 1 Grow call today
- **THEN** the next Generate request answers 429 `quota-exceeded`

#### Scenario: Administrator

- **WHEN** an administrator is at the limit
- **THEN** their next platform request answers 429 `quota-exceeded`

### Requirement: Only admitted platform requests are counted

A request SHALL be counted only after every earlier check has passed:

1. content type (415);
2. session (401);
3. body size (413);
4. body validation (400);
5. provider resolution (503).

A request that fails any of these checks SHALL NOT be counted. A request served by the user's own provider configuration SHALL NOT be counted and SHALL NOT be refused for quota. The connection test SHALL NOT be counted.

A counted request SHALL NOT be refunded, whether it later fails, times out, is refused, or is aborted by the client. The single internal retry of a request SHALL NOT be counted again.

#### Scenario: Invalid body not counted

- **WHEN** a user posts a Generate body with a blank topic, or a Grow body whose target does not exist
- **THEN** the response is 400 and the user's count is unchanged

Under `AI_PROVIDER=mock`, every request resolves to the platform mock, so it SHALL be counted even when the user has a stored configuration.

#### Scenario: User provider not counted

- **WHEN** the platform provider is not `mock`, and a user with a usable provider configuration is at the platform limit and posts a valid Generate or Grow body
- **THEN** the request streams from the user's provider and the count is unchanged

#### Scenario: Mock counts a user with a stored configuration

- **WHEN** the platform provider is `mock` and a user with a stored configuration posts a valid Generate body
- **THEN** the request streams from the mock and the user's count increases by one

#### Scenario: Connection test not counted

- **WHEN** a user at the platform limit runs the connection test
- **THEN** the test answers as it would below the limit and the count is unchanged

#### Scenario: Failure not refunded

- **WHEN** a counted Generate request ends with `invalid-output` after two attempts
- **THEN** the user's count increased by exactly one

### Requirement: A ledger failure does not block AI

If counting a request fails, for example because the database is unavailable, the request SHALL be served as if it were under the limit, and it SHALL NOT be counted. The failure SHALL be logged at `warn` level with a fixed event name, and the log entry SHALL contain neither the request body nor any user content.

#### Scenario: Ledger unavailable at admission

- **WHEN** counting a valid platform-source Grow request throws
- **THEN** the response is 200 and streams from the provider, and one `warn` log entry records the ledger failure without the title or node texts

### Requirement: Counting is atomic per user

Concurrent requests from the same user SHALL never be counted past the limit, whatever their modes. Requests from different users SHALL NOT affect each other's counts.

#### Scenario: Concurrent last call

- **WHEN** the limit is 3, a user has 2 calls today, and a Generate and a Grow request from that user are admitted concurrently
- **THEN** exactly one of them is counted and streams, and the other answers 429 `quota-exceeded`

### Requirement: The day follows Asia/Shanghai

The day of a call SHALL be the calendar date in the Asia/Shanghai time zone at the moment it is counted. Counts SHALL start again from zero at 00:00 Asia/Shanghai.

#### Scenario: Midnight in Shanghai

- **WHEN** a user hit the limit at 23:59 Asia/Shanghai and requests again at 00:00 Asia/Shanghai
- **THEN** the new request is counted on the new day and streams

#### Scenario: UTC midnight is not a boundary

- **WHEN** a user hit the limit at 07:59 Asia/Shanghai (23:59 UTC) and requests again at 08:01 Asia/Shanghai
- **THEN** the request answers 429 `quota-exceeded`

### Requirement: The limit comes from server environment

The limit SHALL be `AI_DAILY_QUOTA`, a positive integer, with a default of 200 when the variable is unset or empty. Every nonempty value SHALL contain only ASCII digits through absolute input end and SHALL coerce to an integer of at least 1. Any other value SHALL fail environment loading with an error that names the variable and does not expose the input value.

#### Scenario: Default

- **WHEN** `AI_DAILY_QUOTA` is unset
- **THEN** the limit is 200

#### Scenario: Invalid value

- **WHEN** `AI_DAILY_QUOTA` is `0`, `-1` or `ten`
- **THEN** environment loading throws an error naming `AI_DAILY_QUOTA`

#### Scenario: Trailing line terminator

- **WHEN** `AI_DAILY_QUOTA` is `1` followed by LF, CR, U+2028, or U+2029
- **THEN** environment loading throws `EnvConfigError` whose fields contain only `AI_DAILY_QUOTA`, and neither the error message nor its serialized form exposes the raw or escaped input value

### Requirement: Usage is stored per user, day and mode under RLS

The ledger SHALL store calls per user, day and AI mode (`generate` or `grow`). It SHALL be read and written only as the signed-in user, through forced row-level security. A user SHALL never see or change another user's rows. The application role SHALL NOT own the table and SHALL have only SELECT, INSERT and UPDATE on it. Deleting a user SHALL delete that user's rows.

#### Scenario: Isolation

- **WHEN** user A has rows today and the application queries the ledger as user B
- **THEN** none of user A's rows are visible or writable

#### Scenario: Missing identity

- **WHEN** the ledger is queried with no `app.user_id` set
- **THEN** no row is visible and no row can be inserted

#### Scenario: Grants

- **WHEN** the application role's privileges on the ledger are inspected
- **THEN** they are exactly SELECT, INSERT and UPDATE, and the role does not own the table

#### Scenario: User deletion cascades

- **WHEN** a user with ledger rows is deleted
- **THEN** none of that user's ledger rows remain
