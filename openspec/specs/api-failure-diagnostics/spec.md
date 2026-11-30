# api-failure-diagnostics Specification

## Purpose

Safe server-side diagnostics for API route failures and an invalid environment (decision 0042): the log names the cause by error name and environment variable name, never by message or value.

## Requirements

### Requirement: API route failures log a safe, allow-listed cause

Every unexpected failure caught by an API route SHALL write exactly one `error` log entry with the route's event name, the error's name, and, when the cause is an invalid environment, the names of the invalid environment variables. The entry SHALL NOT contain the error message, stack, cause chain, request data or any environment value. The client response SHALL remain the route's generic `internal` 500.

#### Scenario: Registration fails on a misconfigured provider environment

- **WHEN** `POST /api/auth/register` fails because `AI_PROVIDER=anthropic` is set without `ANTHROPIC_API_KEY`
- **THEN** the log entry is `{ event: 'account.register.failed', errorName: 'EnvConfigError', envFields: ['ANTHROPIC_API_KEY'] }`, no environment value appears in it, and the response is `{ error: 'internal' }` with status 500

#### Scenario: An error carrying secrets

- **WHEN** a route catch receives an error whose message, cause or extra properties contain a secret or user input
- **THEN** the log entry contains only the event name and the error name

### Requirement: An invalid environment is reported at server start

On the Node.js runtime, server start SHALL validate the environment once, and SHALL log `env.invalid` with the invalid variable names when it is invalid. Validation SHALL NOT stop the server from starting. When the logger itself cannot be constructed (an invalid `LOG_LEVEL`), no `env.invalid` entry is written, and startup still continues.

#### Scenario: Boot with a missing provider key

- **WHEN** the server starts with `AI_PROVIDER=anthropic` and no `ANTHROPIC_API_KEY`
- **THEN** the boot log has one `env.invalid` entry naming `ANTHROPIC_API_KEY` without its value, and startup continues
