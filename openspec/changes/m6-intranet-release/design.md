## Context

MindSprout has never been deployed. Everything that names a deployment says "before the first deployment" (verified 2026-12-11):

- TECH §2 and README name Vercel with a hosted Postgres. No `Dockerfile` or `.dockerignore` exists; `docker-compose.yml` holds one service, the local Postgres.
- `next.config.ts` sets no `output`; `pnpm start` is `next start --port 3000`.
- The repository patches Next.js's native package. `pnpm.overrides` pins `@next/swc-linux-x64-gnu` to a release tarball, `scripts/native-installed.mjs` runs on install and fails closed on any target other than darwin-arm64 and linux-x64 glibc, and `docs/engineering/native-hmr.md` qualifies Linux on Ubuntu 24.04 (glibc 2.39) only. Alpine and arm64 Linux are not supported.
- `scripts/db-migrate.mjs` connects with `MIGRATION_DATABASE_URL`, imports only Node built-ins and `postgres`, and reads `db/migrations` relative to the working directory.
- The session cookie is `Secure` exactly when `NODE_ENV` is `production` (`account-services.ts`), so a production server must be reached over HTTPS. The mock provider is refused in production (`env.ts`).
- `src/proxy.ts` reads no forwarded header; redirects are relative.
- The rules forbid what the owner now wants: "deploy to production" under "What agents may not do", the environment tier "prod none" (`constraints.yaml` `environments.prod: "none"`, `docs/engineering/agent-operating-rules.md`), and the `CONTEXT.md` invariant "No production deploy … by an agent".
- `CONTEXT.md`, TECH §8 and README state that SSRF protection for user base URLs is required before the first deployment (decisions 0044, 0046, 0053).
- The rules file is over a limit of the write guard that checks it (`.claude/hooks/instruction-guard/`): 307 bytes per line and 32 768 bytes per file. Twelve lines of its daily commands table are 320 bytes or more, and the file is 31 455 bytes, about 1.3 KB under the file limit. While it is over, the guard refuses any shell command that names the file and accepts a file edit only when the result is within the limits or closer to them.

The owner's Stage 1 grill (2026-12-11) fixed the target: one amd64 server on the company intranet with no internet access; images are built on the development machine; agents deploy, but only on the owner's order and only by the runbook; SSRF protection and login throttling are not built.

## Goals / Non-Goals

**Goals:**

- A production stack of three containers (app, Postgres, Caddy) that runs on a server without internet access, served over HTTPS with Caddy's internal CA.
- Deploy scripts that build on the development machine, carry the images over SSH, back up before migrating, migrate, start and check health.
- A production secrets file on the server that scripts write and nobody prints.
- Rules that say what an agent may do in production, replacing "nothing".
- The SSRF precondition, login throttling, CI deployment and scheduled backups recorded as not built.
- A regression checklist of every M1–M6 feature, walked once locally and once, as a no-AI subset, on the intranet.
- A first deployment, gated on the owner.

**Non-Goals:**

- SSRF protection for user base URLs. The owner decided on 2026-12-11 that it is not built, now or later.
- Login throttling. Revive when the app is reachable from the internet.
- A deploy-on-merge pipeline, or an image build in CI. Revive when manual deployments become a burden or a deployment is blocked by a build that rotted unnoticed.
- Scheduled or off-site backups. Revive after a data incident or when the data is worth it.
- A staging environment, more than one server, zero-downtime restarts or log shipping.
- Metrics. Revive when the intranet deployment has a problem its logs cannot explain.
- Public certificates. Revive when the app gets a public name.
- Deleting accounts, including the smoke accounts a deployment leaves behind.
- Any change to application behaviour under `src/`.

## Decisions

### D1. Topology

- One Docker Compose project on the server, in `/opt/mindsprout` unless the target configuration says otherwise, with three services:
  - `app`: the MindSprout image, `next start` on port 3000, not published;
  - `db`: Postgres 16, not published, data in a named volume;
  - `proxy`: Caddy, the only service that publishes ports (80 and 443), its data in a named volume.
- The compose file and the Caddyfile live in `deploy/` in the repository and are copied to the server by the deploy scripts. The local `docker-compose.yml` is unchanged.
- `app` waits for `db` to be healthy; `proxy` waits for `app` to be healthy. Every service restarts unless stopped.
- Alternative rejected: Vercel with a hosted database (TECH §2). The server has no internet access and the data stays on the intranet.

### D2. The image

- One `Dockerfile` at the repository root, for `linux/amd64` only, on Ubuntu 24.04, the one Linux base the native package is qualified on. Node and pnpm are the versions `.tool-versions` pins.
- The build stage installs with the frozen lockfile and runs `pnpm build`. The runtime stage holds the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs` and what `next start` needs; it runs as a non-root user and declares a health check on `/api/healthz`.
- A production install with lifecycle scripts disabled is followed by `pnpm native:installed`, as `native-hmr.md` requires.
- `.dockerignore` keeps `.env*`, `.git`, `node_modules`, `.next`, test output and `deploy/target.conf` out of the build context. The fallback build path of "Not yet specified" hands the host-built `.next` to the build as a second, named build context; `.dockerignore` is the same on both paths.
- The image is `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. The build refuses a working tree for which `git status --porcelain` prints anything: a modified tracked file or an untracked file that is not ignored.
- `next.config.ts` is unchanged; no standalone output.
- Postgres and Caddy are the official images, pinned by digest in `deploy/compose.yaml`.

### D3. Build on the development machine, load on the server

- The server has no internet access. Every image is built or pulled on the development machine for `linux/amd64`, written with `docker save`, sent over SSH and loaded with `docker load`.
- The server needs Docker Engine with the compose plugin before the first deployment. That is a precondition the preflight checks, not something a script installs.
- A deployment keeps the previous app image on the server, so the previous tag can be started again.

### D4. HTTPS

- Caddy serves the site address from the target configuration with `tls internal`: its own local CA signs the certificate. Port 80 redirects to 443. No HSTS header, so a browser that does not yet trust the CA can still proceed.
- When the site address is an IP address, the Caddyfile sets it as the default SNI, because clients send none.
- Caddy proxies to `app:3000` and adds nothing the app reads. Event streams pass through unbuffered, which is Caddy's behaviour for `text/event-stream`.
- Users trust the CA once: `pnpm deploy:ca <file>` copies Caddy's root certificate, which is public, to the development machine, and the runbook says how to install it on a client. Until then the browser warns.

### D5. Database, migration and backup

- Two roles, as `docs/engineering/database.md` already requires: the owner role runs migrations (`MIGRATION_DATABASE_URL`); the app connects as `mindsprout_app` (`DATABASE_URL`), which migration `0001` creates without login. After the migrations of every deployment, `deploy:up` sets that role's login and password from the secrets file, which is idempotent; the password never appears in a command line or a log.
- **Every deployment that migrates is preceded by a dump.** Before running migrations, the deployment writes a `pg_dump` in custom format to `backups/` under the deployment directory, named `<UTC time as yyyymmddThhmmssZ>-<tag being deployed>.dump`. The dump is skipped only when the database holds no `schema_migrations` table, which is the first deployment. The newest 5 dumps are kept.
- Migrations run in a one-off container of the new image before the new `app` starts. If the dump or a migration fails, the deployment stops and the running version keeps running.
- No scheduled backup, no off-site copy.
- Restoring a dump, dropping, truncating and rolling a migration back are not deployment steps. The runbook describes the restore; an agent runs it only when the owner orders exactly that in the session.

### D6. The production secrets file

- One file on the server, `<deployment directory>/secrets.env`, mode 600, read by Compose as the services' environment. It holds these keys and no other; a command that names another key is refused:
  - written by `init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV=production`, `LOG_LEVEL=info`;
  - written by `set`: `ADMIN_USERNAME`, `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS`, `LOG_LEVEL`.
- `pnpm deploy:secrets init` creates the file, generates the two passwords and the encryption secret on the server, and writes the two database URLs from them there. It never replaces a value that exists: replacing `PROVIDER_KEY_ENCRYPTION_SECRET` would make every stored user key unreadable. `set` refuses every key `init` writes except `LOG_LEVEL`: the five that hold a generated value and `NODE_ENV`. Rotating a generated value is not a script's job in v1.
- `pnpm deploy:secrets set <KEY>` takes the value from a local environment variable of that name when one is set, otherwise from a prompt without echo, and sends it over SSH on standard input. A value is never an argument, never logged and never echoed.
- `pnpm deploy:secrets list` prints key names only. No script prints a value or copies the file off the server.
- The platform AI in production is an intranet model endpoint the owner supplies. DMXAPI, the owner's test provider, is not used in production; the runbook says so, and no script enforces it.
- The owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server by reading the file there by hand; the runbook says how. No script and no agent does it.
- Agents are authorised to write this file through these scripts, and to update a key when needed, under the same rule. An agent never reads the file's values.

### D7. Deploy scripts

All are `package.json` scripts and rows of the daily commands table:

| Command                 | Does                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm deploy:preflight` | Reads the target, then checks SSH, the server's architecture, Docker and Compose, free disk space and that ports 80 and 443 are free or held by this stack.                                                                                                                                                                                                                                         |
| `pnpm deploy:secrets`   | `init`, `set <KEY>`, `list` (D6).                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm deploy:build`     | Builds the app image for `linux/amd64` from a clean working tree and pulls the pinned Postgres and Caddy images.                                                                                                                                                                                                                                                                                    |
| `pnpm deploy:ship`      | Sends the images, `deploy/compose.yaml` and `deploy/Caddyfile` to the server and loads the images.                                                                                                                                                                                                                                                                                                  |
| `pnpm deploy:up`        | Deploys the tag of the development machine's current commit, or `--tag <tag>`; the image must already be on the server, which is checked before any step and before any container starts. In order: the required-key check by name, start `db` and wait for it, dump, migrate, set the app role's login, start `app` and `proxy`, wait up to 120 s for `/api/healthz` to answer `ok` through Caddy. |
| `pnpm deploy:ca <file>` | Copies Caddy's root certificate to a file on the development machine.                                                                                                                                                                                                                                                                                                                               |
| `pnpm deploy:status`    | Prints the running tag, the services' state and the health answer.                                                                                                                                                                                                                                                                                                                                  |
| `pnpm test:deploy`      | Tests the scripts against a local directory in place of the server.                                                                                                                                                                                                                                                                                                                                 |

- **Target.** `deploy/target.conf`, ignored by `.gitignore`, holds `KEY=value` lines: `DEPLOY_SSH` (the SSH destination), `DEPLOY_SITE_ADDRESS`, `DEPLOY_DIR` (default `/opt/mindsprout`) and `DEPLOY_TRANSPORT` (`ssh` by default, or `local`). `DEPLOY_SSH` and `DEPLOY_SITE_ADDRESS` are required whatever the transport. A missing file, a missing required key, an unknown key, a `DEPLOY_TRANSPORT` other than `ssh` or `local`, or a line of another shape is refused with one line. `deploy/target.conf.example` is committed. The file holds no secret.
- **Required keys.** `deploy:up` requires the seven keys `init` writes. Without `ADMIN_USERNAME` or without `AI_PROVIDER` it prints one line saying so and goes on: the app runs with no admin designation or with `AI 未配置`.
- **Preflight.** It changes nothing on the server. Free disk space means at least 10 GB on the file system of the deployment directory. The SSH and architecture checks apply to the `ssh` transport; with `local` the stack runs under emulation where the host is not amd64.
- **Transport.** Every server-side step runs through one function with two transports: `ssh`, and `local`, which runs the same step in a local directory. `local` is what the tests and the rehearsal use.
- **Failure.** Each script stops at the first failed step with a one-line reason and a non-zero exit, and prints no secret. `deploy:up` leaves the running version running when the dump or a migration fails. When the health wait runs out it exits non-zero and leaves the stack as it is; it rolls nothing back.
- **Going back.** `deploy:up --tag <previous>` runs the same steps with the previous image; a tag whose image is not on the server is refused, and nothing is pulled. It is safe only when no migration ran since; otherwise going back is a restore, which the owner orders (D5).
- Scripts are shell, like the repository's other operational scripts. They do nothing on a host other than the configured target.
- The names are `deploy:*`, not `release:*`: `release` already names the changesets workflow that versions packages.
- The Verification Matrix of the rules file and its mirror in `constraints.yaml` `verification` gain a row for the production deployment: verified with `pnpm deploy:status`, evidence the running tag and the health answer through Caddy.

### D8. What an agent may do in production

The rules change from "nothing" to this, by a decision record and edits to every place that states the old rule:

- An agent deploys to production only when the owner orders it in that session, and only by the runbook and the `deploy:*` scripts. Any `deploy:*` command that reaches the server, the read-only ones included (`deploy:preflight`, `deploy:status`, `deploy:ca`), needs the owner's order; the owner may order one of them alone. `deploy:build`, `pnpm test:deploy` and anything on the `local` transport need none.
- Within a deployment an agent may build, ship, write secrets through `deploy:secrets`, take the dump, run forward migrations, start the stack and run the smoke walk.
- An agent never runs a destructive database operation in a non-local environment (drop, truncate, restore, migration rollback) unless the owner orders that operation in the session.
- A read-only command the owner orders alone is not a step of the first deployment and does not wait for the owner's precondition checklist (D12).
- An agent never reads or prints the production secrets file, never opens an interactive shell on the server for anything the scripts do not cover, and never changes the server outside the deployment directory.
- An order covers one deployment. A later deployment needs a new order.

Places edited: the rows of D9a marked 1.3. `constraints.yaml` `environments.prod` becomes "owner-ordered deployment via pnpm deploy:* and the runbook; no other access" and its `enforced_by` names the owner's order, the deploy scripts and the rules file, not credential scoping. The enforcement index gains a row at level `review-only`. The owner's acceptance of an edit to the rules file is recorded in that pull request before the merge.

**The rules file must first fit its write guard, with room to grow.** This change adds eight rows to its commands table, one to its Verification Matrix and several sentences, about 3 KB, to a file that has 1.3 KB of room and twelve lines over the line limit. A task slims it first, by the guard's own repair rules (relocate before condensing, never drop a rule, move text intact into linked documents), to no line over 307 bytes and at most 27 000 bytes in all. The owner accepts every edit to that file before the merge. `m6-ui-foundation` issues #662 and #704 edit the same file and wait for that task too.

### D9. Preconditions recorded as not built

One decision record each, proposed first and implemented last:

1. **Intranet deployment.** D1–D7. Amends TECH §2 (no Vercel) and PRD §8 (the M6 acceptance is an intranet release, not a public launch).
2. **Agent deployment authorisation and production secrets.** D6 and D8. It amends no earlier record: the old rule was never a decision record; it lived in the rules file, `CONTEXT.md` and `constraints.yaml`, which this record now governs. Decision 0001 (agent cross-review as the code gate) is unchanged.
3. **SSRF protection is not built.** Supersedes the precondition in decisions 0044, 0046 and 0053 as far as it names SSRF. The record states the residual risk in full: any signed-in user can make the server send requests to any address the server can reach, including other intranet services. The owner accepts it because every user is a colleague on that network. The record has no revive condition, by the owner's decision; it says that an internet-facing deployment would expose the risk to outsiders.
   - The response byte bound of decision 0046 stays; it is built.
   - The provider-side spending cap of decision 0053 stays a deployment precondition when the platform key belongs to a metered provider. An intranet model endpoint has no such console; the owner's precondition checklist (D12) asks which case applies, and the runbook repeats the question.
   - Decision 0053 says to revive in-app spend control "at the first-deployment review if that cap is not enough". This is that review, and its outcome is recorded here: in-app spend control stays not built, because production's platform AI is an intranet endpoint without metered billing; revive when the platform key is a metered key and its cap proves insufficient.
4. **Login throttling, CI deployment, scheduled backups and metrics are not built.** Amends decision 0023's "before the first public deployment". Each with its revive condition (Non-Goals). Metrics were "deferred until a deployment target exists" (the rules file's Observability section and a recorded downgrade in `constraints.yaml`); the target now exists, so the record restates the deferral: still not built; revive when the intranet deployment has a problem its logs cannot explain. This default was not part of the owner's grill; the owner rules on it when accepting the record.

Every statement these records make false is listed in D9a with the task that edits it. No requirement in `openspec/specs/` states the old preconditions (searched 2026-12-12), so this change modifies no existing capability.

### D9a. Statements this change makes false

Line numbers are those of `main` on 2026-12-12; a task edits the statement wherever it has moved to. "Rules file" is `AGENTS.md`.

| Statement                                                                                                                                                                                                                                                                                                      | Where                                                                                                          | Edited by    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------ |
| Agents may not deploy to production; agents may "run every script in `package.json`" (now: a `deploy:*` command that reaches the server needs the owner's order); no destructive database operation in a non-local environment (now: only on the owner's order for that operation, and the list names restore) | rules file l.242, l.246; `CONTEXT.md` l.57–58                                                                  | 1.3          |
| Environment tiers: "prod none"                                                                                                                                                                                                                                                                                 | rules file l.278; `constraints.yaml` `environments` (l.406–412), its `prod` and `enforced_by`                  | 1.3          |
| Production tier "Nothing — no access"; secrets rules name only `.env*`                                                                                                                                                                                                                                         | `docs/engineering/agent-operating-rules.md` l.21–25, l.47–48                                                   | 1.3          |
| Secrets come "from deployment platform settings"; never read `.env*`                                                                                                                                                                                                                                           | rules file l.118, l.280                                                                                        | 1.3          |
| No enforcement row for the production rule                                                                                                                                                                                                                                                                     | `docs/engineering/enforcement-index.md` rule table                                                             | 1.3          |
| SSRF protection is required before the first deployment; the spending cap is required unconditionally (now: for a metered platform key)                                                                                                                                                                        | `CONTEXT.md` l.37–38; TECH l.324, l.333–334; README l.44–45 (README keeps that the base URL is not restricted) | 1.4          |
| Login throttling is deferred to the first public deployment                                                                                                                                                                                                                                                    | TECH l.105, l.328 (README l.51 stays: it only says there is none)                                              | 1.4          |
| The deployment is Vercel with a hosted Postgres; a deployed service cannot reach a user's Ollama                                                                                                                                                                                                               | TECH l.27, l.35, l.215; README l.26, l.44                                                                      | 1.4          |
| Metrics are deferred until a deployment target exists                                                                                                                                                                                                                                                          | rules file l.236; `constraints.yaml` l.26–29                                                                   | 1.4          |
| The precondition and revive wording of decisions 0023 (l.50, login throttling), 0044, 0046 and 0053                                                                                                                                                                                                            | each record gets its amendment note when the new records are implemented; the text is not rewritten            | 5.4          |
| How to deploy: "pnpm db:migrate && pnpm build && pnpm start"; platform backup; database page intro                                                                                                                                                                                                             | `docs/engineering/database.md` l.3, l.12, l.37–61; TECH l.315; README l.64                                     | 4.1          |
| No verification row for a deployment; no `deploy:*` command                                                                                                                                                                                                                                                    | rules file Verification Matrix and daily commands table; `constraints.yaml` `verification`                     | 2.1, 3.1–3.4 |
| M6's acceptance is "可对外发布"; README's M6 line is unticked                                                                                                                                                                                                                                                  | PRD l.93; README l.38                                                                                          | 5.4          |

`docs/engineering/database.md`'s "register the owner first" passage is rewritten by `m6-export-and-history` issue #750 (`ADMIN_USERNAME`); 4.1 builds on that text. The other lines of decision 0023 that name the first deployment (OAuth, password change, the first-admin flow) are closed by `m6-export-and-history`'s accounts record.

A search that proves a statement gone covers the tracked files outside `decisions/` and `openspec/`: decision records keep their text, and archived changes and this change's own specs quote the old wording.

### D10. Runbook

`docs/engineering/deployment.md`, with a `## Known Limitations` section, is the one home for how to deploy. Every `pnpm` command it names is a `package.json` script; a restore is described with native commands, because no script performs it. Its Known Limitations name the two things unproven before the first deployment (D14) until that deployment's evidence replaces them.

- preconditions on the server and the development machine;
- the first deployment, step by step, including which platform AI keys to set for an intranet model and the owner registering the account named by `ADMIN_USERNAME`;
- an upgrade; going back to the previous image; restoring a dump (owner-ordered);
- trusting Caddy's root certificate on a client, starting from `pnpm deploy:ca`;
- that DMXAPI is not a production provider, and how the owner keeps a copy of the encryption secret;
- what to check when a step fails;
- what an agent may and may not do (links to D8's homes, does not copy them).

### D11. Regression checklist and the two walks

- `docs/regression-checklist.md` lists every user-visible feature of M1–M6, one item per behaviour with its steps and the expected result, grouped by the capabilities in `openspec/specs/`. Each item is marked AI or no-AI; the no-AI items that need no seeded data form the smoke subset.
- **Local walk.** After `m6-ui-foundation` and `m6-export-and-history` have archived, an agent walks the whole checklist with `agent-browser` against the verification server (mock provider), at 1440 px width in both themes and the narrow items at 390 px. A console error fails the item it occurs in. A fixed item is walked again. Evidence goes to `.run/ui-evidence/regression/`; the result table goes in the Epic. Every failed item becomes an issue, and the first deployment waits until each is fixed or the owner waives it in the Epic.
- **Intranet walk.** After the first deployment an agent walks the smoke subset against the site address with a fresh account `smoke-<UTC time as yyyymmddThhmmssZ>` and a random password it does not store, deletes the maps it created, and checks that the served certificate chains to the root `pnpm deploy:ca` fetched. Evidence goes to `.run/ui-evidence/regression-intranet/` and the result table in the Epic; a console error fails its item. A failed item becomes an issue and is reported to the owner; the deployment stays up unless the owner orders otherwise. The account stays; MindSprout has no account deletion.
- The walks do not replace the Playwright suite; they are the deployment's acceptance evidence.
- AI on the intranet is the owner's own check in the first-deployment checklist: one generation with the intranet model, which also proves that the event stream passes through Caddy.

### D12. The first deployment

- **Owner's preconditions** (a checklist in the Epic): the SSH destination and the site address; Docker Engine with the compose plugin on the server; the intranet model's protocol, base URL, model name and key; whether the platform key is metered and, if so, that its spending cap is set; the chosen `ADMIN_USERNAME`; the order to deploy. The Epic holds ticks only, no value. The order is both the ticked item and the owner's instruction in the session that deploys.
- **Agent's steps**, in one session on that order: preflight, secrets, build, ship, up, status, then `deploy:ca` and the intranet walk.
- **Owner's acceptance:** registers the admin account, trusts the certificate, runs one generation, and ticks the Epic.
- The change archives after that, and after the two earlier M6 changes have archived. README's M6 line is ticked then.

### D13. Ownership

| Concern                          | Home                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Image                            | `Dockerfile`, `.dockerignore`                                                                                                          |
| Stack and proxy                  | `deploy/compose.yaml`, `deploy/Caddyfile`                                                                                              |
| Target (ignored) and its example | `deploy/target.conf` (a `.gitignore` entry), `deploy/target.conf.example`                                                              |
| Deploy scripts and their tests   | `scripts/deploy/`, `package.json`                                                                                                      |
| Runbook                          | `docs/engineering/deployment.md`                                                                                                       |
| Regression checklist             | `docs/regression-checklist.md`                                                                                                         |
| Production rules                 | the rules file, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md`, `docs/engineering/enforcement-index.md` |
| Records                          | `decisions/`                                                                                                                           |

### D14. Tests

- **Script tests (`pnpm test:deploy`), local transport, no Docker:** target parsing and its refusals; `secrets init` creates a mode-600 file and never replaces a value; `secrets set` and `list` put no value in standard output, standard error or an argument list; `deploy:build` refuses a dirty tree; `deploy:up` refuses when a required key is missing or the tag's image is absent, prints its note for a missing `ADMIN_USERNAME` or `AI_PROVIDER`, stops when the dump or the migration step fails, exits non-zero when the health wait runs out, and keeps 5 dumps.
- **Rehearsal, local transport, Docker:** the whole flow on the development machine with the site address `localhost` (preflight, `deploy:secrets init`, build, ship, up, `deploy:ca`, status): the image builds for `linux/amd64`, the stack starts, `/api/healthz` answers `ok` through Caddy over HTTPS with a certificate that chains to Caddy's root, sign-up and a saved map work in a browser, a second `deploy:up` writes a dump and migrates nothing. The rehearsal's output is the evidence of the tasks that build the stack.
- **CI:** `pnpm test:deploy` runs as a step of the `Unit + contract tests` job (`layer2-unit-tests`) in `.github/workflows/ci.yml`, which the required check `All checks passed` aggregates.
- **Not tested before the first deployment:** the SSH transport against the real server, and an event stream through Caddy with a real model. The preflight and the owner's generation cover them (D11, D12).

## Sketch seams under test

- One transport function with `ssh` and `local`; every server-side step goes through it.
- `secrets init | set | list` over that transport.
- The deployment steps as separate functions: preflight checks, required-key check, dump, migrate, role login, start, health wait, dump retention.
- The image: build stage, runtime stage, health check.
- The Caddyfile with a name and with an IP as the site address.
- The checklist as data the two walks read: items, AI or no-AI, smoke subset.

## Not yet specified

- **Which build path the development machine sustains.** The development machine is arm64; the image is amd64, so `pnpm build` runs under emulation. The image task builds that way first and measures it. If the emulated build fails or takes more than 30 minutes, the task builds `.next` on the host from the same clean commit and copies it into an amd64 runtime stage, and the runbook records which path is in use.
- **Whether the site address is a name or an IP.** The owner supplies it at the first deployment; D4 handles both.

## Risks / Trade-offs

- **SSRF from inside.** See D9. → Accepted by the owner; recorded in full.
- **A self-signed CA.** Every client must trust it once or click through a warning. → The runbook covers it; a public name later gets a public certificate.
- **No backup between deployments.** A disk failure loses everything since the last dump, and the dumps sit on the same disk. → The owner's decision; recorded with its revive condition.
- **Forward-only migrations.** Going back across a migration is a restore that loses newer data. → The dump before each migration; the runbook says so plainly.
- **A lost `PROVIDER_KEY_ENCRYPTION_SECRET`.** Stored user keys become unreadable. → `secrets init` never replaces it; the runbook tells the owner to keep a copy outside the server.
- **Agent on a production host.** A mistaken command can damage real data. → Owner's order per deployment, scripts only, destructive operations excluded, every step logged without secrets.
- **Emulated build.** Slow or failing under emulation. → The fallback in "Not yet specified".
- **Smoke accounts accumulate.** One per deployment. → Accepted; listed in the runbook's Known Limitations.
- **The rules file has no room.** → The slimming task comes first; `m6-ui-foundation` issues #662 and #704, which also edit that file, need it too.

## Migration Plan

1. The four proposed records and the slimmed rules file land first.
2. The rules rewrite and the removal of the SSRF precondition follow; nothing is deployed before both merge.
3. The image, the stack and the scripts land with their tests and the rehearsal's evidence; the runbook lands with the scripts it describes.
4. The checklist lands; the local walk runs after the two earlier M6 changes have archived.
5. The owner's preconditions, the first deployment, the intranet walk and the owner's acceptance.
6. The last task implements the records, edits PRD and README, and archives the change.

Rollback of this change before the first deployment is reverting its commits. After it, the stack is stopped with `docker compose down`; the data volume stays.

## Open Questions

None for the change. Two values come from the owner at the first deployment: the server's SSH destination and site address, and the intranet model's endpoint and key (D12).
