## Context

MindSprout has never been deployed. Everything that names a deployment says "before the first deployment" (verified 2026-12-11):

- TECH §2 and README name Vercel with a hosted Postgres. No `Dockerfile` or `.dockerignore` exists; `docker-compose.yml` holds one service, the local Postgres.
- `next.config.ts` sets no `output`; `pnpm start` is `next start --port 3000`.
- The repository patches Next.js's native package. `pnpm.overrides` pins `@next/swc-linux-x64-gnu` to a release tarball, `scripts/native-installed.mjs` runs on install and fails closed on any target other than darwin-arm64 and linux-x64 glibc, and `docs/engineering/native-hmr.md` qualifies Linux on Ubuntu 24.04 (glibc 2.39) only. Alpine and arm64 Linux are not supported.
- `scripts/db-migrate.mjs` connects with `MIGRATION_DATABASE_URL`, imports only Node built-ins and `postgres`, and reads `db/migrations` relative to the working directory. It skips the names `schema_migrations` already holds and ignores a recorded name it has no file for.
- `db/migrations` already holds a migration that drops a table (`0004_drop_ai_usage.sql`); the first deployment applies it.
- The session cookie is `Secure` exactly when `NODE_ENV` is `production` (`account-services.ts`), so a production server must be reached over HTTPS. The mock provider is refused in production (`env.ts`).
- `/api/healthz` only pings the database. An invalid environment is logged once at boot (`env.invalid`, `src/instrumentation.ts`) and boot continues; `loadEnv` then throws on the first account or AI request. Health alone therefore says `ok` with an invalid environment (verified 2026-12-12).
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
- A script that reads the production logs. Revive when a failed deployment could not be diagnosed from the scripts' output and the owner's own look at the logs (D7).
- Rotating a generated secret, or removing a key from the secrets file, by script.
- A smoke walk after every later deployment. A later deployment is accepted by `pnpm deploy:status` (D11).
- Public certificates. Revive when the app gets a public name.
- Deleting accounts, including the smoke account a smoke walk leaves behind.
- Any change to application behaviour under `src/`. A comment there that states a precondition this change makes false is edited by its D9a task, and no code line changes with it.

Whether metrics stay not built is not settled here: see Open Questions.

## Decisions

### D1. Topology

- One Docker Compose project on the server, in `/opt/mindsprout` unless the target configuration says otherwise, with three services:
  - `app`: the MindSprout image, `next start` on port 3000, not published;
  - `db`: Postgres 16, not published, data in a named volume;
  - `proxy`: Caddy, the only service that publishes ports (80 and 443), its data in a named volume.
- The compose file and the Caddyfile live in `deploy/` in the repository and are copied to the server by the deploy scripts. The local `docker-compose.yml` is unchanged.
- `app` waits for `db` to be healthy; `proxy` waits for `app` to be healthy. Every service restarts unless stopped.
- The one-off containers `deploy:up` runs (the environment check and the migration, D5 and D7) are not services of the compose file.
- Alternative rejected: Vercel with a hosted database (TECH §2). The server has no internet access and the data stays on the intranet.

### D2. The image

- One `Dockerfile` at the repository root, for `linux/amd64` only, on Ubuntu 24.04, the one Linux base the native package is qualified on. Node and pnpm are the versions `.tool-versions` pins.
- The build stage installs with the frozen lockfile and runs `pnpm build`. The runtime stage holds the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs`, the environment check (below) and what `next start` needs; it runs as a non-root user and declares a health check on `/api/healthz`.
- A production install with lifecycle scripts disabled is followed by `pnpm native:installed`, as `native-hmr.md` requires.
- **Environment check.** The image holds one command that runs `loadEnv` of `src/shared/env.ts` on the container's environment, prints the names of the invalid fields and no value, and exits non-zero when a field is invalid. The build stage compiles `src/shared/env.ts` to plain JavaScript with the repository's TypeScript compiler; the check edits no file under `src/` and the schema is not copied. `deploy:up` runs it before it replaces a container (D7), because health does not see an invalid environment (Context).
- `.dockerignore` keeps `.env*`, `.git`, `node_modules`, `.next`, test output and `deploy/target.conf` out of the build context. It is the same file on both build paths.
- **Build path.** The development machine is arm64 and the image is amd64, so `pnpm build` in the build stage runs under emulation.
  - The image task builds that way first and measures it. That is the emulated path.
  - If the emulated build fails or takes more than 30 minutes, the host-built path replaces it: `pnpm deploy:build` deletes `.next`, runs `pnpm build` on the host from the clean tree it has just checked, and hands that `.next` to the image build as a second, named build context, which copies it into an amd64 runtime stage. A `.next` left by another commit or by the development server therefore never reaches the image.
  - `deploy:build` implements one path, the one the measurement chose. The runbook records which path is in use and the measured time.
  - The rule is decided (the owner agreed on 2026-12-12); only the measurement's result is unknown, and it is the result of a task, not a question for the design.
- The image is `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. The build refuses a working tree for which `git status --porcelain` prints anything: a modified tracked file or an untracked file that is not ignored.
- `next.config.ts` is unchanged; no standalone output.
- Postgres and Caddy are the official images, pinned by digest in `deploy/compose.yaml` (D3).

### D3. Build on the development machine, load on the server

- The server has no internet access. Every image is built or pulled on the development machine for `linux/amd64`, written with `docker save`, sent over SSH and loaded with `docker load`.
- **The server never resolves a registry reference.** `docker load` restores a tag in every image store, but a digest reference only in some, and the server's store is not known. So the stack names all three images by a local tag:
  - `mindsprout-app:<tag>` (D2);
  - `mindsprout-postgres:sha256-<digest>` and `mindsprout-caddy:sha256-<digest>`, where `<digest>` is the 64 hexadecimal characters of the official image's digest. These two references in `deploy/compose.yaml` are the one home of the pins.
  - `pnpm deploy:build` reads the two references, pulls `postgres@sha256:<digest>` and `caddy@sha256:<digest>` from the official repositories for `linux/amd64`, which is what verifies the digest, and gives each image its local tag.
  - Every service has `pull_policy: never`: Compose starts a loaded image or fails, and never contacts a registry.
  - After loading, `deploy:ship` checks that the target's daemon lists the three tags. `deploy:up` checks them again before any other step.
- The server needs Docker Engine with the compose plugin before the first deployment, usable by the SSH user without `sudo`. That is a precondition the preflight checks, not something a script installs.
- A deployment keeps the previous app image on the server, so the previous tag can be started again.

### D4. HTTPS

- Caddy serves the site address from the target configuration with `tls internal`: its own local CA signs the certificate. Port 80 redirects to 443. No HSTS header, so a browser that does not yet trust the CA can still proceed.
- **How the address reaches Caddy.** `deploy/Caddyfile` is one committed file and is never rendered. Its site address is the placeholder `{$SITE_ADDRESS}`. `deploy/compose.yaml` gives `proxy` the variable `SITE_ADDRESS` from a Compose variable of the same name, and every script step that runs `docker compose` on the target sets that variable from `DEPLOY_SITE_ADDRESS` of the target file, after clearing the environment (D6), so a `SITE_ADDRESS` of the calling shell is never used. The address is not a secret and is not a key of the secrets file. `deploy:up`, `deploy:status` and `deploy:ca` read the same key, so they request the address Caddy serves.
- The Caddyfile always sets the site address as the default SNI. A client that connects by IP address sends no server name, and for a name the setting changes nothing, so one file serves both cases.
- Caddy proxies to `app:3000` and adds nothing the app reads. Event streams pass through unbuffered, which is Caddy's behaviour for `text/event-stream`.
- Users trust the CA once: `pnpm deploy:ca <file>` copies Caddy's root certificate, which is public, to the development machine, and the runbook says how to install it on a client. Until then the browser warns.

### D5. Database, migration and backup

- Two roles, as `docs/engineering/database.md` already requires: the owner role runs migrations (`MIGRATION_DATABASE_URL`); the app connects as `mindsprout_app` (`DATABASE_URL`), which migration `0001` creates without login. After the migrations of every deployment, `deploy:up` sets that role's login and password from the secrets file, which is idempotent; the password never appears in a command line or a log.
- **Every deployment that migrates is preceded by a dump.** Before running migrations, the deployment writes a `pg_dump` in custom format to `backups/` under the deployment directory, named `<UTC time as yyyymmddThhmmssZ>-<tag being deployed>.dump`. The dump is skipped only when the database holds no `schema_migrations` table, which is the first deployment: that database is empty. The newest 5 dumps are kept.
- Migrations run in a one-off container of the new image before the new `app` starts. That container is started on the stack's network, not as a service, and its environment holds `MIGRATION_DATABASE_URL` and no other key of the secrets file (D6). If the dump or a migration fails, the deployment stops and the running version keeps running.
- **A committed migration is a forward migration, whatever it holds.** A statement in a file under `db/migrations`, applied by the migration step of `deploy:up` after the dump, is not a destructive operation in the sense of D8, even when it drops or truncates (`0004` drops a table). Such a file reaches `db/migrations` only through a reviewed pull request on a Critical Path, and the dump precedes it; on the first deployment there is no dump because there is no data.
- **An image is never started against a schema newer than its own.** Before the dump, `deploy:up` compares `schema_migrations` with the image's `db/migrations` and refuses when the table holds a name the image lacks (D7 "Going back").
- No scheduled backup, no off-site copy.
- Restoring a dump, dropping, truncating and rolling a migration back are not deployment steps. The runbook describes the restore as a procedure the owner carries out by hand; no agent runs it.

### D6. The production secrets file

- One file on the server, `<deployment directory>/secrets.env`, mode 600. It holds these keys and no other; a command that names another key is refused:
  - written by `init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV=production`, `LOG_LEVEL=info`;
  - written by `set`: `ADMIN_USERNAME`, `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS`, `LOG_LEVEL`.
- **Each container gets only its own keys.** No service reads the file whole. `deploy/compose.yaml` lists each service's variables under `environment:`, and Compose fills them from the file, which the scripts name with `--env-file`:

  | Container                       | Keys of the file in its environment                                                                |
  | ------------------------------- | -------------------------------------------------------------------------------------------------- |
  | `db`                            | `POSTGRES_PASSWORD`                                                                                |
  | `app`                           | `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the nine keys `set` writes        |
  | the one-off migration container | `MIGRATION_DATABASE_URL`                                                                           |
  | `proxy`                         | none; it holds only `SITE_ADDRESS` (D4)                                                            |
  | no container                    | `APP_DB_PASSWORD`: the role-login step reads it on the server and passes it on standard input (D5) |

  So `app` never holds the owner role's credentials, and `proxy` never holds a model key or the encryption secret. `init` always writes four of the keys of `app`, `LOG_LEVEL` among them; the other eight are optional, and one that the file lacks reaches `app` empty, which `env.ts` reads as unset for an optional key.

- **The file is the only source of a key.** Compose fills a variable from the environment of the process that runs it before it looks in the `--env-file`. Left alone, an `OPENAI_API_KEY` or a `DATABASE_URL` of the calling shell would replace the file's value in `app`, and `AI_PROVIDER` would fill a key the file lacks. With the `local` transport that shell is the agent's, which holds such names for its own tools; over `ssh` a login profile on the server can export them. So:
  - the transport function (D7) starts every `docker` command of a server-side step with a cleared environment (`env -i`), `docker compose` and the commands that start the two one-off containers included;
  - that environment holds `PATH`, `HOME` and the `DOCKER_*` variables of the place where the command runs, and what the step sets itself: `SITE_ADDRESS` from the target file (D4), the tag being deployed, and, for a one-off container, that container's keys of the table above, read from the secrets file on the target. The step assigns such a key inside the cleared shell there; its value is never an argument of `env`, of `ssh` or of another process (D5);
  - the clearing happens where the command runs: on the server for `ssh`, in the step for `local`;
  - `deploy:build` is not covered: it builds and pulls on the development machine and starts no container of the stack.
- **Generated formats.** `pnpm deploy:secrets init` creates the file and generates on the server, from the server's random source:
  - `PROVIDER_KEY_ENCRYPTION_SECRET`: 32 random bytes as padded standard base64, 44 characters, the form `env.ts` requires;
  - `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`: 32 random bytes each as 64 lowercase hexadecimal characters, which need no escaping in a URL or in the file;
  - `DATABASE_URL` = `postgres://mindsprout_app:<APP_DB_PASSWORD>@db:5432/mindsprout` and `MIGRATION_DATABASE_URL` = `postgres://mindsprout:<POSTGRES_PASSWORD>@db:5432/mindsprout`. The owner role and the database are both named `mindsprout`; `deploy/compose.yaml` gives `db` those two names, which are not secrets.
- `init` never replaces a value that exists: replacing `PROVIDER_KEY_ENCRYPTION_SECRET` would make every stored user key unreadable. `set` refuses every key `init` writes except `LOG_LEVEL`: the five that hold a generated value and `NODE_ENV`. Rotating a generated value is not a script's job in v1, so the formats above are proven by a test, not repaired afterwards (D14).
- **Values are written literally.** Every value in the file is single-quoted, so neither Compose nor a shell expands a `$` or cuts the value at a `#`. `set` refuses an empty value and a value that holds a single quote or a line break.
- `pnpm deploy:secrets set <KEY>` takes the value from the local environment variable `DEPLOY_SECRET_<KEY>` when it is set and not empty, otherwise from a prompt without echo, and sends it over SSH on standard input. It does not read a variable under the key's bare name: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AI_PROVIDER` and the like are read by the agent's own tools and by the repository's local commands, and exporting them for a deployment would repoint those. With no such variable and no terminal to prompt on, it refuses with one line and changes nothing. A value is never an argument, never logged and never echoed.
- **`set` needs the file.** With no secrets file, or no deployment directory, `set` refuses with one line that names `pnpm deploy:secrets init`, before it reads or asks for a value, and creates neither: only `init` and `deploy:ship` create the directory (D7), and only `init` creates the file. Alternative rejected: `set` creating the file for `init` to complete, which gives a second command that creates the directory and a file that exists without its generated keys.
- **How the owner's values reach `set` in a deployment.** An agent's shell has no terminal, and a value typed into the conversation or into a command is in the session's log. So:
  - the owner exports each value as `DEPLOY_SECRET_<KEY>` in the shell that starts the agent's session, before starting it; the agent then runs `pnpm deploy:secrets set <KEY>`, a command that names the key only; or
  - the owner runs `pnpm deploy:secrets set <KEY>` in a terminal of their own and types the value at the prompt; the agent confirms the key with `pnpm deploy:secrets list`.
  - The second way comes after `init`, which the agent runs in the deployment's session: the agent adds an item to the Epic after `init`, the owner makes their `set` calls and ticks it, and only then does the agent run `list` (D12). The owner's precondition says that the values are at hand, not that a key is set.
  - The agent never writes a value into a command, never asks for one in the conversation and never prints or expands such a variable.
- **A changed key takes effect at the next `deploy:up`.** `set` changes the file only; a running container keeps the environment it was created with. `pnpm deploy:up --tag <running tag>` applies the change: it runs the same steps and recreates the containers whose environment changed. The runbook has a section for it. A key update is ordered like a deployment (D8).
- `pnpm deploy:secrets list` prints key names only. No script prints a value or copies the file off the server.
- The platform AI in production is an intranet model endpoint the owner supplies. DMXAPI, the owner's test provider, is not used in production; the runbook says so, and no script enforces it.
- The owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server by reading the file there by hand; the runbook says how. No script and no agent does it.
- Agents are authorised to write this file through these scripts, and to update a key when needed, under the same rule. An agent never reads the file's values.

### D7. Deploy scripts

All are `package.json` scripts and rows of the daily commands table:

| Command                 | Does                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm deploy:preflight` | Reads the target, then runs its named checks (below). Changes nothing.                                                                                        |
| `pnpm deploy:secrets`   | `init`, `set <KEY>`, `list` (D6).                                                                                                                             |
| `pnpm deploy:build`     | Builds the app image for `linux/amd64` from a clean working tree by the build path in use (D2), and pulls and tags the pinned Postgres and Caddy images (D3). |
| `pnpm deploy:ship`      | Sends the images, `deploy/compose.yaml` and `deploy/Caddyfile` to the server, loads the images and checks that the three tags are there.                      |
| `pnpm deploy:up`        | Deploys the tag of the development machine's current commit, or `--tag <tag>`, by the steps below.                                                            |
| `pnpm deploy:ca <file>` | Copies Caddy's root certificate to a file on the development machine.                                                                                         |
| `pnpm deploy:status`    | Prints the running tag, the services' state and the health answer.                                                                                            |
| `pnpm test:deploy`      | Tests the scripts against a local directory in place of the server.                                                                                           |

- **Target.** `deploy/target.conf`, ignored by `.gitignore`, holds `KEY=value` lines: `DEPLOY_SSH` (the SSH destination), `DEPLOY_SITE_ADDRESS`, `DEPLOY_DIR` (default `/opt/mindsprout`) and `DEPLOY_TRANSPORT` (`ssh` by default, or `local`). `DEPLOY_SSH` and `DEPLOY_SITE_ADDRESS` are required whatever the transport. A missing file, a missing required key, an unknown key, a `DEPLOY_TRANSPORT` other than `ssh` or `local`, or a line of another shape is refused with one line. `deploy/target.conf.example` is committed. The file holds no secret.
- **Preflight.** Eight named checks; it changes nothing on the server:
  1. SSH: the destination accepts a connection;
  2. architecture: the server is amd64;
  3. Docker: the daemon answers the SSH user without `sudo`;
  4. Compose: the plugin is installed;
  5. directory: the deployment directory exists and the SSH user can write to it, or it does not exist and that user can create it under its nearest existing ancestor;
  6. disk: at least 10 GB free on the file system of the deployment directory, or of its nearest existing ancestor while it does not exist;
  7. ports: 80 and 443 are free or held by this stack;
  8. site address: it is an IP address, or a name the development machine resolves.

  The SSH and architecture checks apply to the `ssh` transport; with `local` the stack runs under emulation where the host is not amd64.

- **The deployment directory.** `deploy:secrets init` and `deploy:ship` create it when it is absent. Nothing else on the server is created outside it, except what Docker keeps for this Compose project: its images, containers, volumes and network.
- **Steps of `deploy:up`**, in order. Steps 1–3 run before anything on the server changes:
  1. key check: the seven keys `init` writes are in the secrets file, by name. Without `ADMIN_USERNAME` or without `AI_PROVIDER` it prints one line saying so and goes on: the app runs with no admin designation or with `AI 未配置`;
  2. image check: the app image of the tag and the two pinned images are on the server (D3); nothing is pulled;
  3. environment check: a one-off container of the image being deployed, given the `app` service's environment, runs the environment check of D2. An invalid field stops the deployment with one line that names the field and no value: a malformed generated value, a base URL that is not a URL, a provider without the keys it needs;
  4. start `db` and wait for it;
  5. schema check ("Going back" below);
  6. dump (D5);
  7. migrate (D5);
  8. set the app role's login (D5);
  9. start `app` and `proxy`;
  10. wait up to 120 s for `/api/healthz` to answer `ok` through Caddy.
- **The health request.** `deploy:up` and `deploy:status` send it from the development machine to `https://<site address>/api/healthz`; the development machine resolves the address, which the preflight checked. The request verifies the served certificate against Caddy's root certificate, which the command reads from the target over the transport for that request, the same read `deploy:ca` performs. So it needs no earlier `deploy:ca`, no trust store change and no tool on the server, and it never skips verification. The development machine needs `curl`.
- **Transport.** Every server-side step runs through one function with two transports: `ssh`, and `local`, which runs the same step in a local directory. `local` is what the tests and the rehearsal use. The function starts a step's `docker` commands with a cleared environment, on the side where they run (D6).
- **Failure.** Each script stops at the first failed step with a one-line reason and a non-zero exit, and prints no secret. `deploy:up` leaves the running version running when a step before step 9 fails. When the health wait runs out it exits non-zero and leaves the stack as it is; it rolls nothing back.
- **After a failure in production the agent stops and reports.** No script reads the server's logs. The agent runs `pnpm deploy:status`, reports its output and the failed command's line to the owner, and runs nothing else against the server until the owner says how to go on: run the failed command again once the cause is removed, or go back. Reading container logs, or anything else on the server, is the owner's, by hand, with the native commands of the runbook's failure section. That section says for each script and for each step of `deploy:up` what the failure leaves behind and whether running the command again is safe.
- **Going back.** `deploy:up --tag <previous>` runs the same steps with the previous image; a tag whose image is not on the server is refused, and nothing is pulled. Step 5 refuses, before the dump and with the running version left running, when `schema_migrations` holds a name that the image's `db/migrations` lacks: a migration ran since that image, and going back is then a restore, which the owner carries out (D5). The script would otherwise start the old image against the newer schema, because the migration step skips what is applied.
- Scripts are shell, like the repository's other operational scripts. They do nothing on a host other than the configured target; the site address is the target's.
- The names are `deploy:*`, not `release:*`: `release` already names the changesets workflow that versions packages.
- The Verification Matrix of the rules file and its mirror in `constraints.yaml` `verification` gain a row for the production deployment: verified with `pnpm deploy:status`, evidence the running tag and the health answer through Caddy.

### D8. What an agent may do in production

The rules change from "nothing" to this, by a decision record and edits to every place that states the old rule:

- An agent deploys to production only when the owner orders it in that session, and only by the runbook and the `deploy:*` scripts. Any `deploy:*` command that reaches the server, the read-only ones included (`deploy:preflight`, `deploy:status`, `deploy:ca`), needs the owner's order; the owner may order one of them alone. `deploy:build`, `pnpm test:deploy` and anything on the `local` transport need none.
- Within a deployment an agent may build, ship, write secrets through `deploy:secrets`, take the dump, run forward migrations, start the stack and run the smoke walk.
- An agent never runs a destructive database operation in a non-local environment: drop, truncate, restoring a dump, migration rollback, or writing to the production database directly. No order changes that; the existing rule stays as it is written, and the owner does a restore by hand from the runbook.
  - What the rule does not cover is defined, not excepted: a committed migration under `db/migrations` that `deploy:up` applies after the dump is a forward migration, whatever statement it holds (D5). An agent drops or truncates nothing in production in any other way.
  - Using the application as a user, as the smoke walk does, is not a direct write.
  - The two frozen statements of the rule name drop, truncate and rollback. Restore and direct writes are named, as forbidden, by the new decision record, by the production-rule paragraph that task 1.3 adds to the rules file and by the runbook; the same three places state the definition above.
- A read-only command the owner orders alone is not a step of the first deployment and does not wait for the owner's precondition checklist (D12).
- An agent never reads or prints the production secrets file, and never puts a value of it into a command or asks for one in the conversation (D6).
- An agent never opens an interactive shell on the server for anything the scripts do not cover. On the server it changes only the deployment directory and what Docker keeps for this Compose project: its images, containers, volumes and network.
- When a `deploy:*` command fails against the server, the agent stops and reports; diagnosis beyond the scripts' output is the owner's (D7).
- An order covers one deployment. A later deployment needs a new order. A key update, that is `deploy:secrets set` and the `deploy:up` that applies it, is a deployment in this sense, and so is going back to an earlier tag.

Places edited: the rows of D9a marked 1.3. `constraints.yaml` `environments.prod` becomes "owner-ordered deployment via pnpm deploy:* and the runbook; no other access" and its `enforced_by` names the owner's order, the deploy scripts and the rules file, not credential scoping. The enforcement index gains a row at level `review-only`. The owner's acceptance of an edit to the rules file is recorded in that pull request before the merge.

**The rules file must first fit its write guard, with room to grow.** This change adds eight rows to its commands table, one to its Verification Matrix and about a dozen sentences of production rules (the order, the forward-migration definition, restore and direct writes, the scope on the server, the failed command, the secrets), about 4 KB in all, to a file that has 1.3 KB of room and twelve lines over the line limit. A task slims it first, by the guard's own repair rules (relocate before condensing, never drop a rule, move text intact into linked documents), to no line over 307 bytes and at most 27 000 bytes in all, which leaves 5.7 KB under the file limit. What a later task cannot fit in a line of 307 bytes goes to `docs/engineering/agent-operating-rules.md`, which the rules file links. The owner accepts every edit to that file before the merge.

`m6-ui-foundation` issues #662 and #704 edit the same file and wait for that task too. Nothing records that today: neither issue names a blocker. So the slimming task also records the dependency: its issue becomes a blocked-by of #662 and #704, with a line in each body, when this change's issues are created, and the task checks both before it merges.

### D9. Preconditions recorded as not built

One decision record each, proposed first and implemented last:

1. **Intranet deployment.** D1–D7. Amends TECH §2 (no Vercel) and PRD §8 (the M6 acceptance is an intranet release, not a public launch).
2. **Agent deployment authorisation and production secrets.** D6 and D8, including the definition of a forward migration and the naming of restore and direct writes as forbidden. It amends no earlier record: the old rule was never a decision record; it lived in the rules file, `CONTEXT.md` and `constraints.yaml`, which this record now governs. Decision 0001 (agent cross-review as the code gate) is unchanged.
3. **SSRF protection is not built.** Supersedes the precondition in decisions 0044, 0046 and 0053 as far as it names SSRF. The record states the residual risk in full: any signed-in user can make the server send requests to any address the server can reach, including other intranet services. The owner accepts it because every user is a colleague on that network. The record has no revive condition, by the owner's decision; it says that an internet-facing deployment would expose the risk to outsiders.
   - The response byte bound of decision 0046 stays; it is built.
   - The provider-side spending cap of decision 0053 stays a deployment precondition when the platform key belongs to a metered provider. An intranet model endpoint has no such console; the owner's precondition checklist (D12) asks which case applies, and the runbook repeats the question.
   - Decision 0053 says to revive in-app spend control "at the first-deployment review if that cap is not enough". This is that review, and its outcome is recorded here: in-app spend control stays not built, because production's platform AI is an intranet endpoint without metered billing; revive when the platform key is a metered key and its cap proves insufficient.
4. **Login throttling, CI deployment, scheduled backups and metrics are not built.** Amends decision 0023's "before the first public deployment". Login throttling, CI deployment and scheduled backups each carry the revive condition of Non-Goals. The metrics item is the open question of this change (Open Questions): the record proposes a default with its revive condition, and the owner rules on it when accepting the record.

Every statement these records make false is listed in D9a with the task that edits it. No requirement in `openspec/specs/` states the old preconditions (searched 2026-12-12), so this change modifies no existing capability.

### D9a. Statements this change makes false

Line numbers are those of `main` on 2026-12-12; a task edits the statement wherever it has moved to. "Rules file" is `AGENTS.md`.

| Statement                                                                                                                                                                                                                                                                 | Where                                                                                                                                  | Edited by       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Agents may not deploy to production; agents may "run every script in `package.json`" (now: a `deploy:*` command that reaches the server needs the owner's order). The clause on destructive database operations in the same sentence and `CONTEXT.md` l.57 stay unchanged | rules file l.242, l.246; `CONTEXT.md` l.58                                                                                             | 1.3             |
| Environment tiers: "prod none"                                                                                                                                                                                                                                            | rules file l.278; `constraints.yaml` `environments` (l.406–412), its `prod` and `enforced_by`                                          | 1.3             |
| Production tier "Nothing — no access"; secrets rules name only `.env*`                                                                                                                                                                                                    | `docs/engineering/agent-operating-rules.md` l.21–25, l.47–48                                                                           | 1.3             |
| Secrets come "from deployment platform settings"; never read `.env*`                                                                                                                                                                                                      | rules file l.118, l.280                                                                                                                | 1.3             |
| No enforcement row for the production rule                                                                                                                                                                                                                                | `docs/engineering/enforcement-index.md` rule table                                                                                     | 1.3             |
| SSRF protection is required before the first deployment; the spending cap is required unconditionally (now: for a metered platform key)                                                                                                                                   | `CONTEXT.md` l.37–38; TECH l.324, l.333–334; README l.44–45 (README keeps that the base URL is not restricted)                         | 1.4a            |
| Login throttling is deferred to the first public deployment                                                                                                                                                                                                               | TECH l.105, l.328 (README l.51 stays: it only says there is none)                                                                      | 1.4a            |
| The deployment is Vercel with a hosted Postgres; a deployed service cannot reach a user's Ollama                                                                                                                                                                          | TECH l.27, l.35, l.215; README l.26, l.44                                                                                              | 1.4a            |
| Metrics are deferred until a deployment target exists                                                                                                                                                                                                                     | rules file l.236; `constraints.yaml` l.26–29; the comment of `src/instrumentation.ts` l.4–5, which wraps the statement over both lines | 1.4b            |
| The precondition and revive wording of decisions 0023 (l.50, login throttling), 0044, 0046 and 0053                                                                                                                                                                       | each record gets its amendment note when the new records are implemented; the text is not rewritten                                    | 5.4             |
| How to deploy: "pnpm db:migrate && pnpm build && pnpm start"; platform backup; database page intro                                                                                                                                                                        | `docs/engineering/database.md` l.3, l.12, l.37–61; TECH l.315; README l.64                                                             | 4.1             |
| No verification row for a deployment; no `deploy:*` command                                                                                                                                                                                                               | rules file Verification Matrix and daily commands table; `constraints.yaml` `verification`                                             | 2.1a, 3.1a–3.4c |
| M6's acceptance is "可对外发布"; README's M6 line is unticked                                                                                                                                                                                                             | PRD l.93, the 验收 cell only; README l.38                                                                                              | 5.4             |

`docs/engineering/database.md`'s "register the owner first" passage is rewritten by `m6-export-and-history` issue #750 (`ADMIN_USERNAME`); 4.1 builds on that text. The other lines of decision 0023 that name the first deployment (OAuth, password change, the first-admin flow) are closed by `m6-export-and-history`'s accounts record.

The M6 row of PRD §8 has two owners. `m6-export-and-history` issue #754 (its task 10.2) edits the row's 目标 cell, the milestone wording. This change's 5.4 edits the 验收 cell and nothing else of the row.

A search that proves a statement gone covers the tracked files outside `decisions/` and `openspec/`: decision records keep their text, and archived changes and this change's own specs quote the old wording. It covers `src/`. A search matches within one line, and the comment wraps the metrics statement over two. So the metrics search is for `deployment target exists`, which is on one line of all three statements of that row, the second line of the comment included.

### D10. Runbook

`docs/engineering/deployment.md`, with a `## Known Limitations` section, is the one home for how to deploy. Every `pnpm` command it names is a `package.json` script; a restore and the owner's look at the logs are described with native commands, because no script performs them. Its Known Limitations name the three things unproven before the first deployment (D14) until that deployment's evidence replaces them.

- preconditions on the server and the development machine: Docker with the compose plugin usable by the SSH user without `sudo`, a deployment directory that user can create or write, a site address that resolves, `curl` on the development machine;
- the first deployment, step by step (D12): the commands in order, `pnpm deploy:ca` among them; which platform AI keys to set for an intranet model; how the owner's values reach `deploy:secrets set` without entering the session, and the wait after `deploy:secrets init` for the owner's own `set` calls (D6, D12); and the owner registering the account named by `ADMIN_USERNAME` before the address is given to anyone and before the smoke walk;
- an upgrade, which ends at `pnpm deploy:status`; changing a key; going back to the previous image, with its refusal across a migration; restoring a dump, which the owner does by hand;
- trusting Caddy's root certificate on a client, starting from `pnpm deploy:ca`;
- that DMXAPI is not a production provider, and how the owner keeps a copy of the encryption secret;
- when a step fails: for each script and each step of `deploy:up`, what the failure leaves behind, whether running the command again is safe, that the agent stops and reports, and the native commands with which the owner reads the logs (D7);
- what an agent may and may not do (links to D8's homes, does not copy them).

### D11. Regression checklist and the two walks

- `docs/regression-checklist.md` lists every user-visible feature of M1–M6, one item per behaviour with its steps and the expected result, grouped by the capabilities in `openspec/specs/`. Each item is marked AI or no-AI; the no-AI items that need no seeded data form the smoke subset.
- **Local walk.** After `m6-ui-foundation` and `m6-export-and-history` have archived, an agent walks the whole checklist with `agent-browser` against the verification server (mock provider), at 1440 px width in both themes and the narrow items at 390 px. A console error fails the item it occurs in. A fixed item is walked again. Evidence goes to `.run/ui-evidence/regression/`; the result table goes in the Epic. Every failed item becomes an issue, and the first deployment waits until each is fixed or the owner waives it in the Epic.
- **Intranet walk.** After the first deployment, and after the owner has registered the administrator (D12), an agent walks the smoke subset against the site address with a fresh account `smoke-<UTC time as yyyymmddThhmmssZ>` and a random password it does not store, deletes the maps it created, and checks that the served certificate chains to the root `pnpm deploy:ca` fetched. Evidence goes to `.run/ui-evidence/regression-intranet/` and the result table in the Epic; a console error fails its item. A failed item becomes an issue and is reported to the owner; the deployment stays up; stopping it is the owner's decision and the owner's own action from the runbook. The account stays; MindSprout has no account deletion.
- **A later deployment has no walk.** An upgrade, a key update or going back is accepted by `pnpm deploy:status`: the tag and the health answer `ok`. So the smoke accounts number one per smoke walk, not one per deployment. A walk after a later deployment is not specified by this change.
- The walks do not replace the Playwright suite; they are the deployment's acceptance evidence.
- AI on the intranet is the owner's own check in the first-deployment checklist: one generation with the intranet model, which also proves that the event stream passes through Caddy.

### D12. The first deployment

- **Owner's preconditions** (a checklist in the Epic): the SSH destination and the site address; Docker Engine with the compose plugin on the server, usable by the SSH user without `sudo`, and a deployment directory that user can create or write; the intranet model's protocol, base URL, model name and key; that those values and `ADMIN_USERNAME` are ready for `deploy:secrets set` by one of the two ways of D6, exported for the session or at hand for the owner's own terminal after `init`; whether the platform key is metered and, if so, that its spending cap is set; the chosen `ADMIN_USERNAME`; the order to deploy. The Epic holds ticks only, no value. The order is both the ticked item and the owner's instruction in the session that deploys.
- **Agent's steps**, in one session on that order: `deploy:preflight`, `deploy:secrets init`, `deploy:secrets set` for each key the owner exported (D6), the wait for the owner's own `set` calls (below), `deploy:secrets list`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:status`, `deploy:ca`. The agent then posts the owner's checklist in the Epic and waits.
- **The owner's own `set` calls come after `init`.** `set` refuses without the file (D6), and `init` creates it in this session. So after `init` and its own `set` commands the agent adds one item to the Epic, tells the owner that `init` has run, and waits. The owner runs `set` in a terminal of their own for each key they did not export and ticks the item; an owner who exported everything ticks it without running anything. The agent runs `deploy:secrets list` only after the tick, reports the names, and goes on to `deploy:build`. The item is not one of the owner's preconditions: it cannot be ticked before `init`. One tick on both paths means the agent never has to work out which way the owner chose.
- **The owner registers the administrator first.** An account becomes the administrator when it registers under `ADMIN_USERNAME` while no administrator exists, and from `deploy:up` on anyone who reaches the address can register. So the owner registers that account as soon as `deploy:status` shows a healthy stack, before the address is given to anyone else and before the smoke walk, and ticks it in the Epic. The agent starts the intranet walk only after that tick. If the name is already taken, the deployment is not accepted and the owner decides what follows; no agent step repairs it.
- **Intranet walk** by the agent, in the same session and under the same order (D11).
- **Owner's acceptance:** the administrator registered (above), the certificate trusted on a client, one generation, and the tick in the Epic.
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

- **Script tests (`pnpm test:deploy`), local transport, no Docker:**
  - target parsing and its refusals; each preflight check;
  - `secrets init` creates a mode-600 file, never replaces a value, and generates values in the formats of D6: the file it writes is accepted by the real `loadEnv` as the `app` service's environment, and the encryption secret decodes to 32 bytes;
  - `secrets set` and `list` put no value in standard output, standard error or an argument list; `set` refuses an empty value, a value it cannot write literally, a call with neither the variable nor a terminal, and a call before `init`, which creates nothing;
  - the transport starts a `docker` command with a cleared environment, and over a stubbed `ssh` the clearing is in the command the server runs;
  - `deploy:build` refuses a dirty tree and, on the host-built path, builds `.next` itself;
  - `deploy:ship` stops when a tag is missing after the load;
  - `deploy:up` refuses when a required key is missing, when an image is absent, when the environment check names a field (an incomplete provider among the cases) and when `schema_migrations` holds a name the image lacks; prints its note for a missing `ADMIN_USERNAME` or `AI_PROVIDER`; lets no variable of the calling shell reach a `docker` command or the environment check (`OPENAI_API_KEY` and `DATABASE_URL` exported, the file's values received); stops when the dump or the migration step fails; exits non-zero when the health wait runs out or the certificate does not verify; and keeps 5 dumps.
- **Build checks, Docker without the stack:** the image built and inspected, one container of it against the local Postgres, `docker compose config` on the compose file, and Caddy's own validation of the Caddyfile with a name and with an IP address as `SITE_ADDRESS`.
- **Rehearsal, local transport, Docker:** the whole flow on the development machine with the site address `localhost` (preflight, `deploy:secrets init`, build, ship, up, status, `deploy:ca`): the image builds for `linux/amd64`, the stack starts from the loaded tags, `/api/healthz` answers `ok` through Caddy over HTTPS with a certificate that names `localhost` and chains to Caddy's root, port 80 redirects and no response carries HSTS, `app` and `db` publish no host port, each container holds only its own keys, a key exported in the rehearsal's shell does not replace the file's, sign-up and a saved map work in a browser, a second `deploy:up` writes a dump and migrates nothing, and a changed key reaches `app` after `deploy:up --tag`. It needs every script, so it is the evidence of the last script task, not of the task that writes the compose file.
- **CI:** `pnpm test:deploy` runs as a step of the `Unit + contract tests` job (`layer2-unit-tests`) in `.github/workflows/ci.yml`, which the required check `All checks passed` aggregates. The step lands with the first script task's tests, so every later script task is gated.
- **Not tested before the first deployment:**
  - the SSH transport against the real server;
  - an event stream through Caddy with a real model;
  - loading the images into a daemon that never pulled them: the rehearsal loads into the daemon that built them.

  The preflight, the tag check of `deploy:ship` and `deploy:up`, and the owner's generation cover them at the first deployment (D11, D12).

## Sketch seams under test

- One transport function with `ssh` and `local`; every server-side step goes through it.
- `secrets init | set | list` over that transport.
- The deployment steps as separate functions: preflight checks, key check, image check, environment check, schema check, dump, migrate, role login, start, health request, dump retention.
- The image: build stage, runtime stage, health check, environment check.
- The Caddyfile with a name and with an IP address as `SITE_ADDRESS`.
- The compose file's `environment:` lists: which key reaches which container.
- The cleared environment of a step's `docker` commands: what the calling shell cannot change.
- The checklist as data the two walks read: items, AI or no-AI, smoke subset.

## Not yet specified

None. The build path, which stood here, is decided in D2; the site address is handled for both of its forms in D4, and its value is an input from the owner (Open Questions).

## Risks / Trade-offs

- **SSRF from inside.** See D9. → Accepted by the owner; recorded in full.
- **A self-signed CA.** Every client must trust it once or click through a warning. → The runbook covers it; a public name later gets a public certificate.
- **No backup between deployments.** A disk failure loses everything since the last dump, and the dumps sit on the same disk. → The owner's decision; recorded with its revive condition.
- **Forward-only migrations.** Going back across a migration is a restore that loses newer data. → The dump before each migration; `deploy:up` refuses an image older than the schema; the runbook says so plainly.
- **A migration that drops data.** A committed migration may drop a table, and an agent applies it. → It is reviewed as a Critical Path before it merges, and the dump precedes it (D5).
- **A lost `PROVIDER_KEY_ENCRYPTION_SECRET`.** Stored user keys become unreadable. → `secrets init` never replaces it; the runbook tells the owner to keep a copy outside the server.
- **Agent on a production host.** A mistaken command can damage real data. → Owner's order per deployment, scripts only, destructive operations forbidden without exception, every step logged without secrets.
- **An agent cannot read the production logs.** A failed deployment may need the owner to look. → The agent stops and reports; the runbook gives the owner the commands; a log script is a Non-Goal with a revive condition.
- **The administrator's name is open until the owner registers it.** From `deploy:up` until that registration, anyone who reaches the address could take the name. → The owner registers before the address is shared and before the walk (D12); the window is the minutes between.
- **Emulated build.** Slow or failing under emulation. → The host-built path of D2.
- **Smoke accounts accumulate.** One per smoke walk. → Accepted; listed in the runbook's Known Limitations.
- **The rules file has no room.** → The slimming task comes first; `m6-ui-foundation` issues #662 and #704, which also edit that file, are blocked on it (D8).

## Migration Plan

1. The four proposed records and the slimmed rules file land first.
2. The rules rewrite and the removal of the SSRF precondition follow; nothing is deployed before both merge.
3. The image, the stack and the scripts land with their tests; the last script task lands the rehearsal's evidence; the runbook lands with the scripts it describes.
4. The checklist lands; the local walk runs after the two earlier M6 changes have archived.
5. The owner's preconditions, the first deployment, the administrator's registration, the intranet walk and the owner's acceptance.
6. The last task implements the records, edits PRD and README, and archives the change.

Rollback of this change before the first deployment is reverting its commits. After it, the owner stops the stack with `docker compose down`, as the runbook describes; the data volume stays.

## Open Questions

- **Do metrics stay not built?** The recorded downgrade said "deferred until a deployment target exists" (the rules file's Observability section, `constraints.yaml` and a comment in `src/instrumentation.ts`), and the target now exists. The fourth record (D9) proposes a default: still not built; revive when the intranet deployment has a problem its logs cannot explain. This default was not part of the owner's grill. The owner rules on it when accepting that record in task 1.1, and task 1.4b writes what the owner ruled.

Two values come from the owner at the first deployment and are inputs, not questions: the server's SSH destination and site address, and the intranet model's endpoint and key (D12).
