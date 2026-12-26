# Design

## Context

The existing layer 4 job runs `pnpm docs:check`. Its Markdown checks and their failure codes remain in force.

## Goals / Non-Goals

Check the application tree against the inventory and each coverage claim against the named file. Keep Hurl, browser walks, runtime routes, OpenAPI and unrelated verification settings unchanged.

## Decisions

- Use the existing documentation command so missing declarations block CI without a second command or workflow. Review alone has already missed drift.
- Read YAML and source as data. Resolve coverage only inside the intended smoke and e2e files. Do not execute a test to discover its paths.
- Expand an API wildcard to each concrete route before matching request segments. A parameter matches one nonempty segment. A literal sibling cannot prove coverage of a parameterised route.
- Recognise the smoke routes array and explicit Playwright navigation. Record the existing account-auth registration walk and the reason it is separate.
- Keep the guardrail self-test independent of the installed routes with small synthetic fixtures. The temporary worktree lacks installed dependencies. Run the installed checkout's checker on fixture data.

## Risks / Trade-offs

A static check can confirm declared requests and navigation, not that a test ran or that its assertions were useful. CI still runs smoke and e2e. Review path syntax changes together with matching rules.
