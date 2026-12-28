## Why

MindSprout has never run anywhere but a developer's machine. PRD §8 ends M6 with a release. The owner's Stage 1 grill (2026-12-11) and the owner's decisions of 2026-12-12 fixed what that release is:

- production is one server on the company intranet, with no internet access, which no agent working from the development machine can reach. It is deployed on site from an offline bundle, by an agent that has the bundle and a document written for it;
- the server agents deploy to is the owner's VPS, the acceptance server, reached only through an SSH tunnel. It is deployed with the same bundle, so it proves the path production takes.

Today none of that can happen:

- There is no image, no production stack and no deployment procedure; TECH §2 still names Vercel.
- The rules forbid an agent to deploy or to touch any server at all.
- `CONTEXT.md`, TECH §8 and README make SSRF protection a hard precondition of any deployment; the owner has decided it is not built.
- Nothing checks the whole product end to end before a release.

This is the third of the three M6 changes, after `m6-ui-foundation` and `m6-export-and-history`.

## What Changes

- **Stack.** A `linux/amd64` image of the app on Ubuntu 24.04, and a Compose project of app, Postgres 16 and Caddy. Caddy serves HTTPS with its internal CA; only Caddy publishes ports, on every interface in production and on the loopback address alone on the acceptance server; each container gets only its own keys of the secrets file, and only from that file: a variable of the calling shell reaches no container.
- **Offline bundle.** One file holds the three images, the stack files, a `deploy` command and the operator's document. Its commands (`preflight`, `secrets`, `load`, `up`, `status`, `ca`) run on the server and need Docker, a shell and `curl` there, and no Node, pnpm, git, repository or network. They check the environment, dump before migrating, migrate, start and check health.
- **Commands of the development machine.** `pnpm deploy:build` and `deploy:bundle` make the bundle; `deploy:ship` copies it to the acceptance server; `deploy:preflight`, `deploy:secrets`, `deploy:load`, `deploy:up`, `deploy:status` and `deploy:ca` run the bundle command of the same name there; `deploy:tunnel` opens the SSH tunnel. `pnpm test:deploy` tests all of it against a local directory.
- **Secrets file.** One file on the server that the commands write; random values are generated there in fixed formats; a secret value reaches a command without entering an agent's conversation or a command line; no command prints one. The acceptance server's DMXAPI key is read from a variable of the development machine by name.
- **Rules.** **BREAKING** for the operating rules: an agent may deploy to production on the owner's order in that session, by the operator's document and the bundle's commands only; and to the acceptance server under the owner's standing authorisation, which ends when this change is archived. Destructive database operations stay forbidden. The rules file, `CONTEXT.md`, `constraints.yaml` and the engineering docs change together; the rules file is first brought under its write guard's limits.
- **Preconditions recorded as not built.** SSRF protection (no revive condition, by the owner's decision), login throttling, CI deployment, scheduled backups. On the acceptance server, which has a public address, these rest on the stack listening on loopback only, which `up` checks. Metrics are proposed as not built: a default the owner rules on when accepting the record (design Open Questions). Every statement of the old preconditions is removed or rewritten.
- **Documents and regression.** The operator's document, which travels in the bundle, and a runbook for the development machine; `docs/regression-checklist.md` with every M1–M6 feature, walked once locally with `agent-browser` and once, as a no-AI subset, on the acceptance server through the tunnel.
- **Acceptance deployment and hand-over.** An agent deploys the bundle to the acceptance server and walks it; the owner accepts through the tunnel; the bundle that was accepted, and its checksum, are handed over for production. The production deployment itself happens on site after M6 and is not part of this change.

## Capabilities

### New Capabilities

- `production-deployment`: the image, the stack, HTTPS, the database roles, the dump before migration, the secrets file, the offline bundle and its commands.
- `deployment-authorisation`: what an agent may and may not do in production and on the acceptance server, and where the rules are stated.
- `release-regression`: the regression checklist, the two walks and what a failed item means.

### Modified Capabilities

None. No requirement in `openspec/specs/` states SSRF protection or another first-deployment precondition; the statements this change makes false are in documents, rules and decision records (design D9a).

## Impact

- **Code:** no change to application behaviour under `src/`. One comment there, in `src/instrumentation.ts`, states the metrics deferral; its D9a task rewrites it and changes no code line. New: `Dockerfile`, `.dockerignore`, `deploy/`, `scripts/deploy/`, `package.json` scripts.
- **Critical Paths:** `constraints.yaml` (the environment tiers, the metrics downgrade and the verification mirror) and `.github/workflows/ci.yml` (one step that runs `pnpm test:deploy`), each with `pnpm test:guardrails` evidence.
- **Rules and docs:** the rules file (owner accepts each edit), `CONTEXT.md`, `docs/engineering/agent-operating-rules.md`, `docs/engineering/enforcement-index.md`, `docs/engineering/database.md`, PRD §8, TECH §2 and §8, README; three new documents; four decision records.
- **Dependencies:** no package. Docker images of Postgres and Caddy, pinned by digest and loaded on a server under local tags.
- **Privacy:** the acceptance server's SSH alias and address appear in no committed file, issue or pull request; they live in the ignored target file.
- **Order:** the local regression walk and the acceptance deployment wait for `m6-ui-foundation` (Epic #659) and `m6-export-and-history` (Epic #711) to archive. This change archives last. `m6-ui-foundation` issues #662 and #704 and `m6-export-and-history` issue #734 are blocked on this change's task 1.2, which slims the rules file.
- **Owner:** supplies the acceptance server's SSH destination, Docker on that server and a deployment directory the SSH user can write, and the DMXAPI settings with a capped key; rules on the metrics default and on the defaults of design Open Questions; accepts the deployment through the tunnel; carries the bundle to production.
