## ADDED Requirements

### Requirement: The native harness warms the setup routes once, before its first page

The native HMR harness (`scripts/native-hmr.mjs`, both `restored-lifecycle` and `source-change`) SHALL, in its first server lifecycle only, after it registers the probe user and before the first page is created, request `/` and then `/maps/warmup` once each through the browser context's request client, carrying the probe user's session (`warmup` is the literal that `e2e/support/route-warmup.ts` uses; map ids are 21-character nanoids, so it matches no stored map). Each request SHALL be sent without following redirects and with an explicit 30000 ms timeout (server-startup scale, not the 5000 ms readiness budget), and SHALL answer 200. Any other answer, a timeout or a transport failure SHALL fail the run before any page is created, naming the path and, when there is one, the status. The failure message SHALL be fixed text built only from the path and status; it SHALL NOT include the thrown error, its message or a `cause`. The harness SHALL record each request's fixed path literal, status and rounded elapsed milliseconds in `result.json`, and SHALL NOT add them to the `public-create-evidence` projection or `safe/summary.json`.

- The warm-up moves the two routes' first compile out of the setup navigations' five-second readiness budget. The budget, the readiness assertions and the measured navigations are otherwise unchanged (decision 0065).
- The warm-up is part of qualification ordering in every invocation (installed or candidate, with or without `--profile`); a profiled invocation therefore adds no warm-up beyond the default one. The warm-up adds no public-create observer channel, listener or HTTP request inside the public-create attempt.
- A restarted server lifecycle SHALL NOT be warmed: before the retained browser reconnects, the only request it serves is the health route ("Retained session restores cached resource producers").
- The first editor navigation after a source change is measured unchanged: the retained editor compiles the route before the source change, with or without the warm-up.

#### Scenario: Setup's first editor visit does not pay the cold compile

- **WHEN** the harness starts its first server and registers the probe user
- **THEN** it requests `/` and then `/maps/warmup`, each answering 200 unredirected, before the first page is created, and records each request's path, status and elapsed milliseconds in `result.json`

#### Scenario: A warm-up request that does not answer 200 fails the run

- **WHEN** a warm-up request answers with a redirect or an error status, times out, or fails in transport
- **THEN** the run fails before any page is created with a fixed message naming the path and, when there is one, the status, and no text of the thrown error

#### Scenario: Restarted lifecycles are not warmed

- **WHEN** a `restored-lifecycle` trial restarts the server
- **THEN** no warm-up request is sent, and the health route is the first request the restarted server serves
