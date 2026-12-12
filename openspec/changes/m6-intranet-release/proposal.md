## Why

MindSprout has never run anywhere but a developer's machine. PRD §8 ends M6 with a release, and the owner's Stage 1 grill (2026-12-11) fixed what that release is: one server on the company intranet, with no internet access, deployed by an agent on the owner's order. Today that cannot happen:

- There is no image, no production stack and no deployment procedure; TECH §2 still names Vercel.
- The rules forbid an agent to deploy or to touch production at all.
- `CONTEXT.md`, TECH §8 and README make SSRF protection a hard precondition of any deployment; the owner has decided it is not built.
- Nothing checks the whole product end to end before a release.

This is the third of the three M6 changes, after `m6-ui-foundation` and `m6-export-and-history`.

## What Changes

- **Production stack.** A `linux/amd64` image of the app on Ubuntu 24.04, and a Compose project of app, Postgres 16 and Caddy. Caddy serves HTTPS with its internal CA; only Caddy publishes ports; each container gets only its own keys of the secrets file, and only from that file: a variable of the calling shell reaches no container.
- **Deploy scripts.** `pnpm deploy:preflight`, `deploy:secrets`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:ca`, `deploy:status`: build on the development machine, carry images over SSH, check the environment, dump before migrating, migrate, start, check health. `pnpm test:deploy` tests them against a local directory.
- **Production secrets.** One file on the server that the scripts write; random values are generated there in fixed formats; the owner's values reach the script without entering the agent's session, and the owner's own terminal comes after the agent's `init`; no script prints a value.
- **Rules.** **BREAKING** for the operating rules: an agent may deploy to production on the owner's order in that session, by the runbook and scripts only. The rules file, `CONTEXT.md`, `constraints.yaml` and the engineering docs change together; the rules file is first brought under its write guard's limits.
- **Preconditions recorded as not built.** SSRF protection (no revive condition, by the owner's decision), login throttling, CI deployment, scheduled backups. Metrics are proposed as not built: a default the owner rules on when accepting the record (design Open Questions). Every statement of the old preconditions is removed or rewritten.
- **Runbook and regression.** `docs/engineering/deployment.md`; `docs/regression-checklist.md` with every M1–M6 feature, walked once locally with `agent-browser` and once, as a no-AI subset, on the intranet.
- **First deployment.** Gated on the owner's preconditions and order; the owner registers the administrator before the address is shared; ends with the owner's acceptance. A later deployment is accepted by `pnpm deploy:status`.

## Capabilities

### New Capabilities

- `production-deployment`: the image, the stack, HTTPS, the database roles, the dump before migration, the secrets file and the deploy scripts.
- `deployment-authorisation`: what an agent may and may not do in production, and where the rule is stated.
- `release-regression`: the regression checklist, the two walks and what a failed item means.

### Modified Capabilities

None. No requirement in `openspec/specs/` states SSRF protection or another first-deployment precondition; the statements this change makes false are in documents, rules and decision records (design D9a).

## Impact

- **Code:** no change to application behaviour under `src/`. One comment there, in `src/instrumentation.ts`, states the metrics deferral; its D9a task rewrites it and changes no code line. New: `Dockerfile`, `.dockerignore`, `deploy/`, `scripts/deploy/`, `package.json` scripts.
- **Critical Paths:** `constraints.yaml` (the production tier, the metrics downgrade and the verification mirror) and `.github/workflows/ci.yml` (one step that runs `pnpm test:deploy`), each with `pnpm test:guardrails` evidence.
- **Rules and docs:** the rules file (owner accepts each edit), `CONTEXT.md`, `docs/engineering/agent-operating-rules.md`, `docs/engineering/enforcement-index.md`, `docs/engineering/database.md`, PRD §8, TECH §2 and §8, README; two new documents; four decision records.
- **Dependencies:** no package. Docker images of Postgres and Caddy, pinned by digest and loaded on the server under local tags.
- **Order:** the local regression walk and the first deployment wait for `m6-ui-foundation` (Epic #659) and `m6-export-and-history` (Epic #711) to archive. This change archives last. `m6-ui-foundation` issues #662 and #704 are blocked on this change's task 1.2, which slims the rules file.
- **Owner:** supplies the server's SSH destination and site address, Docker on the server and a deployment directory the SSH user can write, and the intranet model's endpoint and key; rules on the metrics default; orders the deployment; registers the administrator; accepts it.
