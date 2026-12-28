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

**The owner's decisions of 2026-12-12, after this change's first review.** They replace part of the above:

- **Two environments.** No agent that works from the development machine can reach production, the intranet server. The server such an agent deploys to is the owner's VPS, here called the acceptance server. Its SSH alias and its address appear in no committed file, issue or pull request; they live in the ignored target file.
- **Production is deployed from an offline bundle.** The owner's words: "交付给agent使用的离线部署镜像和文档". M6 delivers a bundle of images, stack files and scripts, and a document written for the agent that deploys with it on site.
- **The acceptance server is reached through an SSH tunnel only.** The host has a public address. Caddy there listens on the loopback address, and the owner and agents open the app through a tunnel.
- **The acceptance server's platform AI is DMXAPI**, whose key is in the variable `DMXAPI_KEY` of the development machine. Production's is the intranet model, supplied on site. DMXAPI is not used in production.
- **A standing authorisation.** For the duration of M6 agents may deploy to the acceptance server by the runbook and the scripts without an order for each deployment.

Not verified: that the acceptance server is amd64 and has Docker Engine with the compose plugin. The owner's "amd64" of 2026-12-11 was about the intranet server. The preflight checks both, and the owner ticks them (D12).

## Goals / Non-Goals

**Goals:**

- A stack of three containers (app, Postgres, Caddy) that runs on a server without internet access, served over HTTPS with Caddy's internal CA.
- An offline deployment bundle: the three images, the stack files, the commands that deploy them and a document for the operator. It needs Docker, a shell and `curl` on the server and nothing else.
- One way to deploy. The acceptance server is deployed with the same bundle and the same commands as production will be, so what M6 proves there is the path production takes.
- A secrets file on the server that the commands write and nobody prints.
- Rules that say what an agent may do in production and on the acceptance server, replacing "nothing".
- The SSRF precondition, login throttling, CI deployment and scheduled backups recorded as not built.
- A regression checklist of every M1–M6 feature, walked once locally and once, as a no-AI subset, on the acceptance server.
- A deployment to the acceptance server that the owner accepts, and the bundle of that version handed over for production.

**Non-Goals:**

- The production deployment itself. It happens on site, from the bundle, after M6; no agent of the development machine can observe it.
- SSRF protection for user base URLs. The owner decided on 2026-12-11 that it is not built, now or later.
- Login throttling. Revive when the app is reachable from the internet.
- Publishing the acceptance server's stack on a non-loopback address. The two items above rest on it (D9).
- A deploy-on-merge pipeline, or an image build in CI. Revive when manual deployments become a burden or a deployment is blocked by a build that rotted unnoticed.
- Scheduled or off-site backups. Revive after a data incident or when the data is worth it.
- More than one server per environment, zero-downtime restarts or log shipping.
- A command that reads the server's logs. Revive when a failed deployment could not be diagnosed from the commands' output and the owner's own look at the logs (D7).
- Rotating a generated secret, or removing a key from the secrets file, by command.
- A walk of the whole smoke subset after every later deployment. A later deployment is accepted by the `status` command (D11).
- Public certificates. Revive when the app gets a public name.
- Deleting accounts, including the smoke account an acceptance walk leaves behind.
- Any change to application behaviour under `src/`. A comment there that states a precondition this change makes false is edited by its D9a task, and no code line changes with it.

Whether metrics stay not built is not settled here: see Open Questions.

## Decisions

### D1. Topology

- One Docker Compose project on the server, in the deployment directory, with three services:
  - `app`: the MindSprout image, `next start` on port 3000, not published;
  - `db`: Postgres 16, not published, data in a named volume;
  - `proxy`: Caddy, the only service that publishes ports, its data in a named volume.
- **The deployment directory** is `/opt/mindsprout` unless the variable `DEPLOY_DIR` names another when a bundle command runs (D7).
- **Where Caddy listens** is the setting `LISTEN` of the secrets file (D6):
  - absent: ports 80 and 443 on every interface. This is production;
  - `loopback:<port>`: HTTPS on `127.0.0.1:<port>`, and nothing on any other address or port; HTTP is not published, because a redirect from another port would point at 443. This is the acceptance server and the rehearsal.
  - `deploy/compose.yaml` publishes HTTPS at an address it takes from a Compose variable, which the commands set from `LISTEN`. `deploy/compose.http.yaml` adds the publication of port 80, and the commands add that file only when `LISTEN` is absent.
- The two compose files and the Caddyfile live in `deploy/` in the repository and travel in the bundle (D3). The local `docker-compose.yml` is unchanged.
- `app` waits for `db` to be healthy; `proxy` waits for `app` to be healthy. Every service restarts unless stopped.
- The one-off containers `up` runs (the environment check and the migration, D5 and D7) are not services of the compose file.
- Alternative rejected: Vercel with a hosted database (TECH §2). Production has no internet access and its data stays on the intranet.

### D2. The image

- One `Dockerfile` at the repository root, for `linux/amd64` only, on Ubuntu 24.04, the one Linux base the native package is qualified on. Node and pnpm are the versions `.tool-versions` pins.
- The build stage installs with the frozen lockfile and runs `pnpm build`. The runtime stage holds the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs`, the environment check (below) and what `next start` needs; it runs as a non-root user and declares a health check on `/api/healthz`.
- Remove source maps under `.next/server` and `.next/build` in the build stage before copying the output. A later deletion would leave the original source text in a shipped layer. Keep the compiled application, generated types and diagnostics, package manifest, lockfile, dependency patches, native installation scripts and `next.config.ts` alongside the required runtime files. Stack traces may identify compiled locations only.
- A production install with lifecycle scripts disabled is followed by `pnpm native:installed`, as `native-hmr.md` requires.
- **Environment check.** The image holds one command that runs `loadEnv` of `src/shared/env.ts` on the container's environment, prints the names of the invalid fields and no value, and exits non-zero when a field is invalid. The build stage compiles `src/shared/env.ts` to plain JavaScript with the repository's TypeScript compiler; the check edits no file under `src/` and the schema is not copied. `up` runs it before it replaces a container (D7), because health does not see an invalid environment (Context).
- `.dockerignore` keeps `.env*`, `.git`, `node_modules`, `.next`, test output, `deploy/target.conf` and `deploy/out/` out of the build context. It is the same file on both build paths.
- **Build path.** The development machine is arm64 and the image is amd64, so `pnpm build` in the build stage runs under emulation.
  - The image task builds that way first and measures it. That is the emulated path.
  - If the emulated build fails or takes more than 30 minutes, the host-built path replaces it: `pnpm deploy:build` deletes `.next`, runs `pnpm build` on the host from the clean tree it has just checked, and hands that `.next` to the image build as a second, named build context, which copies it into an amd64 runtime stage. A `.next` left by another commit or by the development server therefore never reaches the image.
  - `deploy:build` implements one path, the one the measurement chose. The runbook records which path is in use and the measured time.
  - The rule is decided (the owner agreed on 2026-12-12); only the measurement's result is unknown, and it is the result of a task, not a question for the design.
- The image is `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. The build refuses a working tree for which `git status --porcelain` prints anything: a modified tracked file or an untracked file that is not ignored.
- `next.config.ts` is unchanged; no standalone output.
- Postgres and Caddy are the official images, pinned by digest in `deploy/compose.yaml` (D3).

### D3. The offline bundle

- Production has no internet access, and no machine with the repository reaches it. So everything a deployment needs travels in one file, and the commands that deploy it run on the server itself.
- **The bundle** is `mindsprout-<tag>.tar`, written by `pnpm deploy:bundle` on the development machine from the images `pnpm deploy:build` built. It holds:

  | Entry                                            | What                                                                 |
  | ------------------------------------------------ | -------------------------------------------------------------------- |
  | `deploy`, `lib/`                                 | the command, with its subcommands (D7), and the shell files it reads |
  | `images.tar`                                     | the three images, written by `docker save`                           |
  | `compose.yaml`, `compose.http.yaml`, `Caddyfile` | the stack files, as committed                                        |
  | `MANIFEST`                                       | the tag, the three image references and the SHA-256 of `images.tar`  |
  | `DEPLOY.md`                                      | the operator's document (D10)                                        |

  The archive has no other entries and carries no secrets file, target file, key, Git data or loose application source tree. The application inside `images.tar` includes the runtime files in D2. Packaging checks every saved app layer for the excluded maps before publishing either file.

- **What a bundle command needs on the server:** amd64 Linux, a POSIX shell with the usual core utilities, `curl`, and Docker Engine with the compose plugin, usable by the user without `sudo`. It needs no Node, no pnpm, no git, no repository and no network.
- **The server never resolves a registry reference.** `docker load` restores a tag in every image store, but a digest reference only in some, and the server's store is not known. So the stack names all three images by a local tag:
  - `mindsprout-app:<tag>` (D2);
  - `mindsprout-postgres:sha256-<digest>` and `mindsprout-caddy:sha256-<digest>`, where `<digest>` is the 64 hexadecimal characters of the official image's digest. These two references in `deploy/compose.yaml` are the one home of the pins.
  - `pnpm deploy:build` reads the two references, pulls `postgres@sha256:<digest>` and `caddy@sha256:<digest>` from the official repositories for `linux/amd64`, which is what verifies the digest, and gives each image its local tag.
  - Every service has `pull_policy: never`: Compose starts a loaded image or fails, and never contacts a registry.
  - `load` checks the SHA-256 of `images.tar` against `MANIFEST` before it loads, and afterwards that the daemon lists the three tags. `up` checks the tags again in its image check (D7).
- **One way to deploy.** The acceptance server gets the same bundle: `pnpm deploy:ship` copies it there over SSH and unpacks it, and each further `pnpm deploy:*` command runs the bundle command of the same name there (D7). Nothing deploys by another path, so a bundle that deployed the acceptance server is known to work.
- Docker on the server is a precondition the preflight checks, not something a command installs.
- A deployment keeps the previous app image on the server, so the previous tag can be started again.
- **`pnpm deploy:bundle`** refuses a working tree that `pnpm deploy:build` would refuse (D2): the stack files and the command come from the tree, and the tag names its commit. It refuses, naming `pnpm deploy:build`, when an image of the tag is not in the local daemon; it builds and pulls nothing.
- **A tag is bundled once.** A second bundle of a tag is not guaranteed to hold the same bytes, and so the same checksum, as the one that was shipped. `pnpm deploy:bundle` therefore refuses, with one line, when `deploy/out/` already holds the bundle of the tag or its checksum file, and leaves both as they are. It writes the two files under temporary names and renames them when both are complete, so a failed run leaves neither. A tag whose bundle is there is shipped as it is: its deployment starts at `pnpm deploy:ship`.
- **Handing over.** `pnpm deploy:bundle` also writes `mindsprout-<tag>.tar.sha256` beside the bundle, in `deploy/out/`, which `.gitignore` ignores. The owner carries the two files to production. The Epic records the tag and the checksum of the bundle that was accepted, and neither file is committed.

### D4. HTTPS

- Caddy serves the site address with `tls internal`: its own local CA signs the certificate. Where HTTP is published, which is when `LISTEN` is absent (D1), it redirects to HTTPS. No HSTS header, so a browser that does not yet trust the CA can still proceed.
- **How the address reaches Caddy.** `deploy/Caddyfile` is one committed file and is never rendered. Its site address is the placeholder `{$SITE_ADDRESS}`. `deploy/compose.yaml` gives `proxy` the variable `SITE_ADDRESS`, and Compose fills it from the setting `SITE_ADDRESS` of the secrets file like every other key (D6), so a `SITE_ADDRESS` of the calling shell is never used. `up`, `status` and `ca` read the same setting.
- The site address is a host name or an IP address, without scheme and without port. With `LISTEN=loopback:<port>` it is `localhost`: the tunnel's user opens `https://localhost:<port>`, and Caddy matches the host name whatever the port.
- The Caddyfile always sets the site address as the default SNI. A client that connects by IP address sends no server name, and for a name the setting changes nothing, so one file serves both cases.
- Caddy proxies to `app:3000` and adds nothing the app reads. Event streams pass through unbuffered, which is Caddy's behaviour for `text/event-stream`.
- Users trust the CA once. `ca` prints Caddy's root certificate, which is public, and the operator's document says how to install it on a client. Until then the browser warns.

### D5. Database, migration and backup

- Two roles, as `docs/engineering/database.md` already requires: the owner role runs migrations (`MIGRATION_DATABASE_URL`); the app connects as `mindsprout_app` (`DATABASE_URL`), which migration `0001` creates without login. After the migrations of every deployment, `up` sets that role's login and password from the secrets file, which is idempotent; the password never appears in a command line or a log.
- **Every deployment that migrates is preceded by a dump.** Before running migrations, the deployment writes a `pg_dump` in custom format to `backups/` under the deployment directory, named `<UTC time as yyyymmddThhmmssZ>-<tag being deployed>.dump`. The dump is skipped only when the database holds no `schema_migrations` table, which is the first deployment: that database is empty. The newest 5 dumps are kept. `backups/` has mode 700 and each dump mode 600, whatever the umask: a dump holds every user's maps and the ciphertext of their keys.
- Migrations run in a one-off container of the new image before the new `app` starts. That container is started on the stack's network, not as a service, and its environment holds `MIGRATION_DATABASE_URL` and no other key of the secrets file (D6). If the dump or a migration fails, the deployment stops and the running version keeps running.
- **A committed migration is a forward migration, whatever it holds.** A statement in a file under `db/migrations`, applied by the migration step of `up` after the dump, is not a destructive operation in the sense of D8, even when it drops or truncates (`0004` drops a table). Such a file reaches `db/migrations` only through a reviewed pull request on a Critical Path, and the dump precedes it; on the first deployment there is no dump because there is no data.
- **An image is never started against a schema newer than its own.** Before the dump, `up` compares `schema_migrations` with the image's `db/migrations` and refuses when the table holds a name the image lacks (D7 "Going back").
- No scheduled backup, no off-site copy.
- Restoring a dump, dropping, truncating and rolling a migration back are not deployment steps. The operator's document describes the restore as a procedure the owner carries out by hand, with native commands; no agent runs it.

### D6. The secrets file

- One file on the server, `<deployment directory>/secrets.env`, mode 600. It is the deployment's whole configuration there: the secrets and the two site settings. It holds these keys and no other; a command that names another key is refused:
  - written by `init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV=production`, `LOG_LEVEL=info`;
  - written by `set`: the site settings `SITE_ADDRESS` and `LISTEN` (D1, D4), and the app's ten: `ADMIN_USERNAME`, `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS`, `LOG_LEVEL`, `OTEL_EXPORTER_OTLP_ENDPOINT`.
  - That is eighteen keys, `LOG_LEVEL` being in both lists. The list is every key of `.env.example` that a server needs, the trace exporter's address included: tracing is wired (`src/instrumentation.ts`), and a server without that key could never export a trace. The key is optional. Without it the exporter keeps its default address, port 4318 of the container's own loopback address, where nothing listens, so no trace leaves the container.
- **Secret keys and plain settings.** The secret keys are the five generated values and the two keys that end in `_API_KEY`. Every other key `set` writes is a plain setting: an address, a name, a number. A plain setting may be said in the conversation and written in a command; a secret key never is.
- **Each container gets only its own keys.** No service reads the file whole. `deploy/compose.yaml` lists each service's variables under `environment:`, and Compose fills them from the file, which the commands name with `--env-file`:

  | Container                       | Keys of the file in its environment                                                                                                                                                                |
  | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `db`                            | `POSTGRES_PASSWORD`                                                                                                                                                                                |
  | `app`                           | `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the app's ten keys                                                                                                                |
  | the one-off migration container | `MIGRATION_DATABASE_URL`                                                                                                                                                                           |
  | `proxy`                         | `SITE_ADDRESS`                                                                                                                                                                                     |
  | no container                    | `APP_DB_PASSWORD`: the role-login step reads it on the server and passes it on standard input (D5). `LISTEN`: the commands turn it into the published address and the choice of compose files (D1) |

  So `app` never holds the owner role's credentials, and `proxy` never holds a model key or the encryption secret. `init` always writes four of the keys of `app`, `LOG_LEVEL` among them; the other nine are optional, and one that the file lacks reaches `app` empty, which `env.ts` reads as unset for an optional key. `OTEL_EXPORTER_OTLP_ENDPOINT` is not a field of `env.ts`: the tracing setup reads it, and reads an empty value as unset.

- **The file is the only source of a key.** Compose fills a variable from the environment of the process that runs it before it looks in the `--env-file`. Left alone, an `OPENAI_API_KEY` or a `DATABASE_URL` of the calling shell would replace the file's value in `app`, and `AI_PROVIDER` would fill a key the file lacks. An agent's shell holds such names for its own tools, and a login profile on a server can export them. So:
  - a bundle command starts every `docker` command with a cleared environment (`env -i`), `docker compose` and the commands that start the two one-off containers included;
  - that environment holds `PATH`, `HOME` and the `DOCKER_*` variables, and what the step sets itself: the published address (D1), the tag being deployed, and, for a one-off container, that container's keys of the table above, read from the secrets file. The step assigns such a key inside the cleared shell; its value is never an argument of `env` or of another process (D5);
  - `pnpm deploy:build` and `pnpm deploy:bundle` are not covered: they build, pull and save on the development machine and start no container of the stack.
- **Generated formats.** `secrets init` creates the file and generates on the server, from the server's random source:
  - `PROVIDER_KEY_ENCRYPTION_SECRET`: 32 random bytes as padded standard base64, 44 characters, the form `env.ts` requires;
  - `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`: 32 random bytes each as 64 lowercase hexadecimal characters, which need no escaping in a URL or in the file;
  - `DATABASE_URL` = `postgres://mindsprout_app:<APP_DB_PASSWORD>@db:5432/mindsprout` and `MIGRATION_DATABASE_URL` = `postgres://mindsprout:<POSTGRES_PASSWORD>@db:5432/mindsprout`. The owner role and the database are both named `mindsprout`; `deploy/compose.yaml` gives `db` those two names, which are not secrets.
- `init` never replaces a value that exists: replacing `PROVIDER_KEY_ENCRYPTION_SECRET` would make every stored user key unreadable. `set` refuses every key `init` writes except `LOG_LEVEL`: the five that hold a generated value and `NODE_ENV`. Rotating a generated value is not a command's job in v1, so the formats above are proven by a test, not repaired afterwards (D14).
- **Values are written literally.** Every value in the file is single-quoted, so neither Compose nor a shell expands a `$` or cuts the value at a `#`. `set` refuses an empty value and a value that holds a single quote, a backslash, a carriage return or a line break. It refuses a `SITE_ADDRESS` that is not a host name or an IP address, and a `LISTEN` that is not `loopback:<port>` with a port from 1024 to 65535.
- **The commands read the file in one dialect.** Docker Compose reads the file with its own parser, which takes a second statement from a line and reads a backslash before a closing quote as escaping it. A rule on single lines does not keep the two readings equal, so a bundle command that reads the file checks it whole first:
  - every line is `KEY='value'`: a key of capital letters, digits and underscores at the start of the line that does not begin with a digit, a value that is not empty and holds no single quote, no backslash and no line break, and nothing after the closing quote;
  - there is no other line (no comment, no empty line), no carriage return, no NUL byte, and no key twice.
  - A file of another shape is refused with one line that names the number of the line and nothing of its content, and no `docker` command runs. `init` and `set` write no other shape.
  - Every `up` checks the installed Compose parser as the first Docker call, after the static checks of the settings, manifest and stack files. A private, disposable sample exercises literal special characters and non-ASCII bytes. The check compares the sample keys and values in both directions, without passing the deployment file to the parser probe. No container or network is needed. A mismatch or an unsupported check stops the deployment. Testing the parser on every start covers plugin changes between deployments, including upgrades that skip preflight.
- **Where `set` takes a value from**, the first that applies:
  1. the command's second argument, `secrets set <KEY> <value>`, for a plain setting only. A secret key with a value argument is refused before anything is read;
  2. the variable `DEPLOY_SECRET_<KEY>` of the command's environment, when it is set and not empty;
  3. standard input: a prompt without echo when it is a terminal, otherwise its first line.

  It does not read a variable under the key's bare name: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AI_PROVIDER` and the like are read by an agent's own tools and by the repository's local commands, and exporting them for a deployment would repoint those. A secret value is never an argument, never logged and never echoed.

- **`set` needs the file.** With no secrets file, or no deployment directory, `set` refuses with one line that names `secrets init`, before it reads or asks for a value, and creates neither: only `init` creates the file, and no command but `init` and `pnpm deploy:ship` creates the directory (D7). Alternative rejected: `set` creating the file for `init` to complete, which gives a file that exists without its generated keys.
- **From the development machine.** `pnpm deploy:secrets set <KEY>` finds the value on the development machine and sends it to the bundle command on standard input, never as an argument of `ssh`. Its sources, the first that applies: a value argument (plain settings only); `--from-env <NAME>`, which reads the local variable of that name; `DEPLOY_SECRET_<KEY>`; a prompt without echo on a terminal. With none of them it refuses with one line and changes nothing. `--from-env` with a variable that is unset or empty refuses and does not go on to the next source.
  - The transport gives the bundle command no `DEPLOY_SECRET_` variable, so the value the wrapper chose is the one standard input carries, with `local` as with `ssh`.
  - `--from-env` is how the DMXAPI key reaches the acceptance server: `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`, or the Anthropic key when the owner names that protocol. The command names two variables and no value. The agent never prints or expands the variable.
  - The owner tells the agent the plain settings of the acceptance server (protocol, base URL, model, administrator's username); the agent writes them with a value argument.
- **On site**, the operator runs `./deploy secrets set <KEY>` on the server: with a value argument for a plain setting, and at the prompt or through `DEPLOY_SECRET_<KEY>` for an API key. An agent on site never asks for a secret value in its conversation; the person it works for types it at the prompt or exports it before the session.
- **A changed key takes effect at the next `up`.** `set` changes the file only; a running container keeps the environment it was created with. `up` applies the change: it runs the same steps and recreates the containers whose environment changed; when the running tag is not the tag of `MANIFEST`, that is `up --tag <running tag>`. Both documents have a section for it.
- `secrets list` prints key names only. No command prints a secret value or copies the file off the server.
- The platform AI in production is the intranet model endpoint; on the acceptance server it is DMXAPI, which is not used in production. Both documents say so, and no command enforces it.
- The owner keeps a copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server by reading the file there by hand; the operator's document says how. No command and no agent does it.
- Agents are authorised to write this file through these commands, and to update a key when needed, under the rule of D8. An agent never reads the file's secret values.

### D7. Commands

**Bundle commands.** They run on the server, from the directory the bundle was unpacked into, and are the only implementation of every step:

| Command                                | Does                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `./deploy preflight`                   | Runs its named checks (below). Changes nothing.                                                                               |
| `./deploy secrets init`                | Creates the secrets file and its generated values (D6).                                                                       |
| `./deploy secrets set <KEY> [<value>]` | Writes one key (D6).                                                                                                          |
| `./deploy secrets list`                | Prints the key names.                                                                                                         |
| `./deploy load`                        | Checks and loads `images.tar`, copies the three stack files into the deployment directory (D3).                               |
| `./deploy up [--tag <tag>]`            | Deploys the tag of `MANIFEST`, or an earlier tag, by the steps below.                                                         |
| `./deploy status`                      | Prints the running tag, the services' state, the published addresses and the health answer. Exits 0 only for a healthy stack. |
| `./deploy ca`                          | Prints Caddy's root certificate.                                                                                              |

**Commands of the development machine.** All are `package.json` scripts and rows of the daily commands table:

| Command                                                              | Does                                                                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm deploy:build`                                                  | Builds the app image for `linux/amd64` from a clean working tree by the build path in use (D2), and pulls and tags the pinned Postgres and Caddy images (D3). |
| `pnpm deploy:bundle`                                                 | Writes the bundle of the current commit's tag and its checksum file into `deploy/out/`, once per tag (D3).                                                    |
| `pnpm deploy:ship`                                                   | Copies that bundle to the target and unpacks it into `<deployment directory>/bundle/`, replacing the bundle that was there.                                   |
| `pnpm deploy:preflight`, `deploy:load`, `deploy:up`, `deploy:status` | Run the bundle command of the same name on the target.                                                                                                        |
| `pnpm deploy:secrets`                                                | `init`, `set <KEY>`, `list`: runs the bundle command on the target; `set` sends the value on standard input (D6).                                             |
| `pnpm deploy:ca <file>`                                              | Runs `ca` on the target and writes the certificate to a file on the development machine.                                                                      |
| `pnpm deploy:tunnel`                                                 | Opens an SSH tunnel from `127.0.0.1:<port>` of the development machine to the same port of the target's loopback address, until it is interrupted.            |
| `pnpm test:deploy`                                                   | Tests the bundle commands and these wrappers against a local directory.                                                                                       |

- **The bundle commands are not commands of the repository's workflow.** An agent of the development machine runs them only through the wrappers, which are `package.json` scripts, so the rules file's "All commands route through `package.json` scripts" stays true. On site there is no repository.
- **The wrappers add nothing.** A `pnpm deploy:*` command other than `build`, `bundle`, `ship` and `tunnel` reads the target file, runs one bundle command through the transport, and passes its output and exit status on. No step of a deployment is implemented on the development machine.
  - A wrapper passes its arguments on, except those it consumes itself. There are two cases: `pnpm deploy:secrets set` keeps the value argument and `--from-env <NAME>` and sends the value on standard input (D6), so the bundle command it runs is `secrets set <KEY>`; `pnpm deploy:ca <file>` keeps `<file>` and runs `ca`.
- **Target.** `deploy/target.conf`, ignored by `.gitignore`, holds `KEY=value` lines: `DEPLOY_SSH` (the SSH destination of the acceptance server), `DEPLOY_DIR` (the deployment directory there, default `/opt/mindsprout`), `DEPLOY_TRANSPORT` (`ssh` by default, or `local`) and `DEPLOY_TUNNEL_PORT` (default 8443), an integer from 1024 to 65535: the acceptance server's `LISTEN` holds the same port, and that is the range `set` accepts for it (D6). `DEPLOY_SSH` is required for the `ssh` transport. A missing file, a missing required key, an unknown key, a `DEPLOY_TRANSPORT` other than `ssh` or `local`, a port outside that range or not a number, or a line of another shape is refused with one line. `deploy/target.conf.example` is committed and holds example values only. The file holds no secret. Production has no target file: the operator works on the server.
- **Transport.** One function runs a bundle command on the target: over `ssh`, in `<DEPLOY_DIR>/bundle/` on the server; with `local`, in `<DEPLOY_DIR>/bundle/` on the development machine, which is what the tests and the rehearsal use. It passes `DEPLOY_DIR` to the command and no `DEPLOY_SECRET_` variable (D6), and with `local` also `DEPLOY_EMULATED=1` (below). Over `ssh` it passes `DEPLOY_REQUIRE_LOOPBACK=1`: the `ssh` transport only ever reaches the acceptance server.
- **`pnpm deploy:ship`** refuses when `deploy/out/` holds no bundle for the current commit's tag, and names `pnpm deploy:bundle`. It creates the deployment directory, with mode 700, when it is absent; copies the bundle; checks its SHA-256 against the checksum file; unpacks it. A failed copy or a checksum that differs stops with one line and leaves the previous bundle in place.
- **`pnpm deploy:tunnel`** forwards the port `DEPLOY_TUNNEL_PORT`; the acceptance server's `LISTEN` is set to the same port (D12). With the `local` transport it refuses with one line and starts no `ssh`.
- **The deployment directory.** `secrets init` creates it, with mode 700, when it is absent; so does `pnpm deploy:ship`. On site neither can come first: no `pnpm deploy:ship` runs there, and `init` is in the bundle. The operator creates the directory by hand, with mode 700, and unpacks the bundle into `bundle/` there, the layout `pnpm deploy:ship` gives the acceptance server (D10). Nothing else on a server is created outside it, except what Docker keeps for this Compose project: its images, containers, volumes and network.
- **`load`**, in order: checks `images.tar` against `MANIFEST`, loads it, checks the three tags, copies the stack files into the deployment directory. A failure leaves the stack files that were there.
- **Preflight.** Seven named checks; it changes nothing on the server. It runs after the settings are written (D12), so that its port check reads `LISTEN`:
  1. architecture: the host is amd64. With `DEPLOY_EMULATED=1` a host of another architecture is a note, not a failure: the rehearsal runs the stack under emulation;
  2. Docker: the daemon answers the user without `sudo`;
  3. Compose: the plugin is installed;
  4. directory: the deployment directory exists and the user can write to it, or it does not exist and the user can create it under its nearest existing ancestor;
  5. disk: at least 10 GB free on the file system of the deployment directory, or of its nearest existing ancestor while it does not exist;
  6. ports: the ports `LISTEN` names are free or held by this stack: 80 and 443, or the one loopback port. Without a secrets file the check is for 80 and 443 and says so;
  7. `curl` is installed.
- **Steps of `up`**, in order. Steps 1–3 run before anything on the server changes:
  1. key check: the seven keys `init` writes and `SITE_ADDRESS` are in the secrets file, by name. With `DEPLOY_REQUIRE_LOOPBACK=1` it also refuses a file whose `LISTEN` is absent. Without `ADMIN_USERNAME` or without `AI_PROVIDER` it prints one line saying so and goes on: the app runs with no admin designation or with `AI 未配置`;
  2. image check: the app image of the tag and the two pinned images are on the server (D3); nothing is pulled;
  3. environment check: a one-off container of the image being deployed, given the `app` service's environment, runs the environment check of D2. An invalid field stops the deployment with one line that names the field and no value: a malformed generated value, a base URL that is not a URL, a provider without the keys it needs;
  4. start `db` and wait up to 120 s for its health check. When it has not passed by then, the command stops with one line that names the `db` step; `app` and `proxy` are not touched, and `db` is left as the step left it: started, or recreated when its pinned image or its environment changed;
  5. schema check ("Going back" below);
  6. dump (D5);
  7. migrate (D5);
  8. set the app role's login (D5);
  9. start `app` and `proxy`;
  10. listen check: with a loopback `LISTEN`, every port a container of this project publishes is bound to `127.0.0.1`. Anything else stops the command with one line, and the command stops `proxy`: a stack that listens off loopback on the acceptance server is not left running;
  11. wait up to 120 s for `/api/healthz` to answer `ok` through Caddy.
- **The health request.** `up` and `status` send it on the server, with `curl`, to the published HTTPS port on the loopback address, with the site address as the server name. The request verifies the served certificate against Caddy's root certificate, which the command reads from the `proxy` container for that request, the same read `ca` performs. So it needs no earlier `ca`, no trust store change and no name resolution, and it never skips verification. It is the same request in both `LISTEN` modes.
- **`status` and `ca` on a stack that is not up.** `status` is the command an agent runs after any failed command, also before the first `up`, and the one that accepts a later deployment (D11). So its exit status is defined for every state, and it never waits:
  - 0: the three services run and the health answer is `ok`;
  - 1, with one line saying that no deployment is running: the project has no container. It sends no health request;
  - 1, with the tag, each service's state, the published addresses and the health answer `no answer`: a service does not run, the request got no `ok`, or the root certificate could not be read from `proxy`.
  - `ca` with no `proxy` container, or one it cannot read the certificate from, prints one line that names `proxy` and exits non-zero; `pnpm deploy:ca <file>` then writes no file.
- **Failure.** Each command stops at the first failed step with a one-line reason and a non-zero exit, and prints no secret. `up` leaves the running version running when a step before step 9 fails. When the health wait runs out it exits non-zero and leaves the stack as it is; it rolls nothing back.
- **After a failure an agent stops and reports.** No command reads the server's logs. The agent runs `status`, reports its output and the failed command's line to the owner, and runs nothing else against the server until the owner says how to go on: run the failed command again once the cause is removed, or go back. A `status` that exits non-zero there is its report, not a second failed command. Reading container logs, or anything else on the server, is the owner's, by hand, with the native commands of the failure section of the operator's document. That section says for each command and for each step of `up` what the failure leaves behind and whether running the command again is safe.
- **Going back.** `up --tag <previous>` runs the same steps with the previous image; a tag whose image is not on the server is refused, and nothing is pulled. Step 5 refuses, before the dump and with the running version left running, when `schema_migrations` holds a name that the image's `db/migrations` lacks: a migration ran since that image, and going back is then a restore, which the owner carries out (D5). The command would otherwise start the old image against the newer schema, because the migration step skips what is applied.
- The bundle's `deploy` command and the wrappers are shell, like the repository's other operational scripts. The bundle command touches the server it runs on and no other host.
- The names are `deploy:*`, not `release:*`: `release` already names the changesets workflow that versions packages.
- The Verification Matrix of the rules file and its mirror in `constraints.yaml` `verification` gain a row for a deployment: verified with `pnpm deploy:status`, evidence the running tag and the health answer through Caddy.

### D8. What an agent may do on a server

The rules change from "nothing" to this, by a decision record and edits to every place that states the old rule. They name two environments.

**Production**, the intranet server:

- An agent deploys to production only when the owner orders it in that session, and only by the operator's document and the bundle's commands. That agent is the one on site; an agent that works from the development machine has no access to production and does nothing there.
- Any bundle command run on the production server, the read-only ones included (`preflight`, `status`, `ca`), needs the owner's order; the owner may order one of them alone.
- An order covers one deployment. A later deployment needs a new order. A key update, that is `secrets set` and the `up` that applies it, is a deployment in this sense, and so is going back to an earlier tag.

**The acceptance server:**

- The owner gave a standing authorisation on 2026-12-12: until this change is archived, an agent may deploy to the acceptance server by the runbook and the `deploy:*` commands without an order for each deployment. Key updates, going back and the read-only commands are covered.
- The authorisation takes effect when the record that states it is accepted, the rules are rewritten and the old preconditions are removed (tasks 1.1, 1.3, 1.4a and 1.4b have merged) and the owner's preconditions are ticked (D12). Before that no `pnpm deploy:*` command reaches the acceptance server, the read-only ones included. From the archive on, a deployment to the acceptance server needs the owner's order, like production.
- It does not cover spending the platform key: an agent's walk makes no AI request (D11).
- The stack there listens on loopback only (D1). An agent never sets another `LISTEN` on the acceptance server and never publishes a port of the stack by other means. This rule has no end: it does not lapse with the standing authorisation.
- Each statement of the authorisation carries its end, so no statement has to be edited when the change is archived.
- **Before the acceptance deployment.** From then on the authorisation allows a deployment to the acceptance server. Such an earlier deployment is accepted by `status` and has no walk. The acceptance deployment, the one the owner accepts, also waits for the local walk (D11).

**On both:**

- Within a deployment an agent may ship the bundle or, on site, create the deployment directory and unpack the bundle into it with the native commands of the operator's document, load it, write the secrets file through `secrets`, take the dump, run forward migrations, start the stack and, on the acceptance server, run the acceptance walk. `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm test:deploy` and anything on the `local` transport reach no server and need no authorisation. Every other `pnpm deploy:*` command on the `ssh` transport reaches the acceptance server, `deploy:ship` and `deploy:tunnel` included, and runs under the standing authorisation or an order.
- An agent never runs a destructive database operation in a non-local environment: drop, truncate, restoring a dump, migration rollback, or writing to the database directly. No order and no authorisation changes that; the existing rule stays as it is written, and the owner does a restore by hand from the operator's document.
  - What the rule does not cover is defined, not excepted: a committed migration under `db/migrations` that `up` applies after the dump is a forward migration, whatever statement it holds (D5). An agent drops or truncates nothing on a server in any other way.
  - Using the application as a user, as the acceptance walk does, is not a direct write.
  - The two frozen statements of the rule name drop, truncate and rollback. Restore and direct writes are named, as forbidden, by the new decision record, by the paragraph that task 1.3 adds to the rules file and by the operator's document; the same three places state the definition above.
- An agent never reads or prints the secrets file, never puts a secret value into a command and never asks for one in the conversation (D6). `secrets list`, which prints names, is not a read of the file.
- An agent never opens an interactive shell on a server for anything the commands do not cover. On a server it changes only the deployment directory and what Docker keeps for this Compose project: its images, containers, volumes and network. The acceptance server holds other things of the owner's; an agent touches none of them.
- When a command fails against a server, the agent stops and reports; diagnosis beyond the commands' output is the owner's (D7).
- The operator's document states every rule of this section that binds an agent on site, in its own words: that agent has the bundle and not the repository.

Places edited: the rows of D9a marked 1.3. In `constraints.yaml` `environments`, `prod` becomes "owner-ordered deployment on site via the offline bundle and its document; no access from the development machine", `staging` becomes "acceptance server: deployment via pnpm deploy:* and the runbook, under the owner's standing authorisation until m6-intranet-release is archived, then on the owner's order", and `enforced_by` names the owner's order and authorisation, the deploy commands and the rules file, not credential scoping. The enforcement index gains a row at level `review-only`. The owner's acceptance of an edit to the rules file is recorded in that pull request before the merge.

**The rules file must first fit its write guard, with room to grow.** This change adds eleven commands to its commands table, one row to its Verification Matrix and about fifteen sentences of rules (the two environments, the order and the standing authorisation, the forward-migration definition, restore and direct writes, the scope on a server, the failed command, the secrets), about 5 KB in all, to a file that has 1.3 KB of room and twelve lines over the line limit. A task slims it first, by the guard's own repair rules (relocate before condensing, never drop a rule, move text intact into linked documents), to no line over 307 bytes and at most 26 000 bytes in all, which leaves 6.7 KB under the file limit. What a later task cannot fit in a line of 307 bytes goes to `docs/engineering/agent-operating-rules.md`, which the rules file links. The owner accepts every edit to that file before the merge.

Three issues of the earlier M6 changes edit the same file and wait for that task too: `m6-ui-foundation` #662 and #704, and `m6-export-and-history` #734, whose task 7.1 names map versions in the account row of "Module Boundaries". A search of both changes' tasks on 2026-12-12 finds no other edit of the file. The slimming task's issue is a blocked-by of each of the three, with a line in each body, and the task checks the three before it merges. Their edits, one sentence, one table row and a few words in a row, fit in the 1.7 KB that the 6.7 KB of room leaves beside this change's 5 KB.

### D9. Preconditions recorded as not built

One decision record each, proposed first and implemented last:

1. **Deployment by offline bundle.** D1–D7: the stack, the bundle as the one way to deploy, the two environments. Amends TECH §2 (no Vercel) and PRD §8 (M6's acceptance is the accepted deployment on the acceptance server and the handed-over bundle, not a public launch).
2. **Agent deployment authorisation and the secrets file.** D6 and D8: the order rule for production, the standing authorisation for the acceptance server with its end, the definition of a forward migration and the naming of restore and direct writes as forbidden. It amends no earlier record: the old rule was never a decision record; it lived in the rules file, `CONTEXT.md` and `constraints.yaml`, which this record now governs. Decision 0001 (agent cross-review as the code gate) is unchanged.
3. **SSRF protection is not built.** Supersedes the precondition in decisions 0044, 0046 and 0053 as far as it names SSRF. The record states the residual risk in full: any signed-in user can make the server send requests to any address the server can reach.
   - In production those are other intranet services. The owner accepts it because every user is a colleague on that network.
   - On the acceptance server those are the host's other services and its cloud provider's internal addresses. The owner accepts it because only the owner and agents can sign in: the stack listens on loopback and is reached through an SSH tunnel. The record says that this acceptance rests on the loopback rule of D1 and D8.
   - The record has no revive condition, by the owner's decision; it says that a deployment reachable from the internet would expose the risk to outsiders.
   - The response byte bound of decision 0046 stays; it is built.
   - The provider-side spending cap of decision 0053 stays a deployment precondition when the platform key belongs to a metered provider. DMXAPI is one, so the cap is a precondition of the acceptance server (D12). An intranet model endpoint has no such console; the operator's document asks which case applies.
   - Decision 0053 says to revive in-app spend control "at the first-deployment review if that cap is not enough". This is that review, and its outcome is recorded here: in-app spend control stays not built. Production's platform AI is an intranet endpoint without metered billing, and the acceptance server's metered key is reachable only by the owner and agents and is capped at the provider. Revive when a metered platform key serves other users and its cap proves insufficient.
   - Decision 0054 left a fixed character limit on pasted text to "the first-deployment review". Its outcome is recorded here too: no fixed limit; the context check and the body bound suffice, as that record found. Revive when a deployment shows import requests that the two do not bound.
4. **Login throttling, CI deployment, scheduled backups and metrics are not built.** Amends decision 0023's "before the first public deployment". Login throttling, CI deployment and scheduled backups each carry the revive condition of Non-Goals; the record notes that the acceptance server is not reachable from the internet while the loopback rule holds. The metrics item is the open question of this change (Open Questions): the record proposes a default with its revive condition, and the owner rules on it when accepting the record.

Every statement these records make false is listed in D9a with the task that edits it. No requirement in `openspec/specs/` states the old preconditions (searched 2026-12-12), so this change modifies no existing capability.

### D9a. Statements this change makes false

Line numbers are those of `main` on 2026-12-12; a task edits the statement wherever it has moved to. "Rules file" is `AGENTS.md`.

| Statement                                                                                                                                                                                                                                                                                             | Where                                                                                                                                  | Edited by                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Agents may not deploy to production; agents may "run every script in `package.json`" (now: a `deploy:*` command that reaches a server needs the owner's order or the standing authorisation). The clause on destructive database operations in the same sentence and `CONTEXT.md` l.57 stay unchanged | rules file l.242, l.246; `CONTEXT.md` l.58                                                                                             | 1.3                                    |
| Environment tiers: "staging via CI" and "prod none"                                                                                                                                                                                                                                                   | rules file l.278; `constraints.yaml` `environments` (l.406–412), its `staging`, `prod` and `enforced_by`                               | 1.3                                    |
| Staging tier "Deploy only via CI; read logs"; production tier "Nothing — no access"; secrets rules name only `.env*`                                                                                                                                                                                  | `docs/engineering/agent-operating-rules.md` l.21–25, l.47–48                                                                           | 1.3                                    |
| Secrets come "from deployment platform settings"; never read `.env*`                                                                                                                                                                                                                                  | rules file l.118, l.280                                                                                                                | 1.3                                    |
| No enforcement row for the rules of D8                                                                                                                                                                                                                                                                | `docs/engineering/enforcement-index.md` rule table                                                                                     | 1.3                                    |
| SSRF protection is required before the first deployment; the spending cap is required unconditionally (now: for a metered platform key)                                                                                                                                                               | `CONTEXT.md` l.37–38; TECH l.324, l.333–334; README l.44–45 (README keeps that the base URL is not restricted)                         | 1.4a                                   |
| Login throttling is deferred to the first public deployment                                                                                                                                                                                                                                           | TECH l.105, l.328 (README l.51 stays: it only says there is none)                                                                      | 1.4a                                   |
| The deployment is Vercel with a hosted Postgres; a deployed service cannot reach a user's Ollama                                                                                                                                                                                                      | TECH l.27, l.35, l.215; README l.26, l.44                                                                                              | 1.4a                                   |
| Metrics are deferred until a deployment target exists                                                                                                                                                                                                                                                 | rules file l.236; `constraints.yaml` l.26–29; the comment of `src/instrumentation.ts` l.4–5, which wraps the statement over both lines | 1.4b                                   |
| The precondition and revive wording of decisions 0023 (l.50, login throttling), 0044, 0046, 0053 and 0054 (l.31, the character limit)                                                                                                                                                                 | each record gets its amendment note when the new records are implemented; the text is not rewritten                                    | 5.4                                    |
| How to deploy: "pnpm db:migrate && pnpm build && pnpm start"; platform backup; database page intro                                                                                                                                                                                                    | `docs/engineering/database.md` l.3, l.12, l.37–61; TECH l.315; README l.64                                                             | the task that writes the two documents |
| No verification row for a deployment; no `deploy:*` command                                                                                                                                                                                                                                           | rules file Verification Matrix and daily commands table; `constraints.yaml` `verification`                                             | each task that adds a command          |
| M6's acceptance is "可对外发布"; README's M6 line is unticked                                                                                                                                                                                                                                         | PRD l.93, the 验收 cell only; README l.38                                                                                              | 5.4                                    |

`docs/engineering/database.md`'s "register the owner first" passage is rewritten by `m6-export-and-history` issue #750 (`ADMIN_USERNAME`); the task that writes the two documents builds on that text. The deployment section of that page points to both documents, and TECH l.315 and README l.64 point to the runbook. The other lines of decision 0023 that name the first deployment (OAuth, password change, the first-admin flow) are closed by `m6-export-and-history`'s accounts record. Decision 0055's deferred chat-history item ("Revive before the first deployment or on a slow load, and on the first reported conflict") is closed by that change's chat-history record (its design D12, record 4); that change's task 10.2 (#754) adds the amendment note to 0055, and no task of this change edits it.

The M6 row of PRD §8 has two owners. `m6-export-and-history` issue #754 (its task 10.2) edits the row's 目标 cell, the milestone wording. This change's 5.4 edits the 验收 cell and nothing else of the row.

A search that proves a statement gone covers the tracked files outside `decisions/` and `openspec/`: decision records keep their text, and archived changes and this change's own specs quote the old wording. It covers `src/`. A search matches within one line, and the comment wraps the metrics statement over two. So the metrics search is for `deployment target exists`, which is on one line of all three statements of that row, the second line of the comment included.

### D10. Two documents

One home per fact: what happens on a server is in the operator's document, and the runbook links to it.

**The operator's document**, `docs/engineering/deployment-operator.md`, copied into the bundle as `DEPLOY.md`. It is written for an agent that has the bundle and nothing else, so it links to no file outside itself, and every command it names is a bundle command or a native command. It has a `## Known Limitations` section. It holds:

- what the bundle contains and what the server needs (D3), and how to check the bundle against its checksum file;
- where the bundle goes, with native commands, because no bundle command can run before it is unpacked: the deployment directory (`/opt/mindsprout`, or the `DEPLOY_DIR` that is then set for every bundle command) is created with mode 700 when absent; the bundle file is copied into it, checked against its checksum file and unpacked into `bundle/` there; every bundle command runs from that `bundle/`. It gives the modes of `backups/` and of a dump (D5);
- deploying to a server for the first time, step by step: unpack, `secrets init`, the settings and keys to `set` (the site address; for production no `LISTEN`; the platform AI keys of an intranet model; the administrator's username), `secrets list`, `preflight`, `load`, `up`, `status`, `ca`; and the administrator's account being registered before the address is given to anyone;
- the platform AI settings key by key, because the reader has no `.env.example`: `AI_PROVIDER` with `anthropic` and `openai-compatible` (`mock` is refused in production); the keys each protocol requires (`ANTHROPIC_API_KEY` and `AI_MODEL`; `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `AI_MODEL`) and the optional `ANTHROPIC_BASE_URL`; that a base URL begins `http://` or `https://` and that an API key is never empty; `AI_CONTEXT_TOKENS`, 500000 when unset; the optional `OTEL_EXPORTER_OTLP_ENDPOINT`, set only where the network has a trace collector; and which of them are secret keys;
- how a secret value reaches `secrets set` without entering an agent's conversation (D6);
- an upgrade from a newer bundle: the new bundle is checked and replaces `bundle/` whole, then `load` and `up`; it ends at `status`, and only an exit status of 0 accepts it; changing a key; going back to the previous tag, with its refusal across a migration; restoring a dump and stopping the stack (`docker compose down`, which keeps the data volume), which the owner does by hand, with native commands;
- trusting Caddy's root certificate on a client, starting from `ca`;
- that DMXAPI is not a production provider; whether the platform key is metered and capped; how the owner keeps a copy of the encryption secret;
- when a step fails: for each command and each step of `up`, what the failure leaves behind, whether running the command again is safe, that an agent stops and reports, and the native commands with which the owner reads the logs (D7);
- every rule of D8 that binds an agent on site: the owner's order for each deployment, the read-only commands, a key update and going back included; what an agent may do within a deployment; the commands only and no interactive shell beyond them; no destructive database operation; no secret value read, printed or asked for; nothing changed outside the deployment directory and this Compose project; after a failed command, stop and report;
- Known Limitations: what this change could not prove for production (D14), no backup between deployments.

**The runbook**, `docs/engineering/deployment.md`, with a `## Known Limitations` section, for the development machine. Every `pnpm` command it names is a `package.json` script. It holds:

- building and bundling, the build path in use and its measured time (D2), and handing the bundle and its checksum file to the owner;
- the acceptance server: the target file, `pnpm deploy:ship`, the order of the wrappers, `LISTEN=loopback:<port>` and `SITE_ADDRESS=localhost`, the DMXAPI key through `--from-env`, the tunnel on the port `LISTEN` names, the acceptance walk and how its browser accepts Caddy's certificate (D11);
- a later deployment to the acceptance server, each kind with its own order, each ending at `pnpm deploy:status` and accepted only when it exits 0: an upgrade is `deploy:build`, `deploy:bundle`, `deploy:ship`, `deploy:load`, `deploy:up`, `deploy:status`; a key update is `deploy:secrets set`, `deploy:up`, `deploy:status`; going back is `deploy:up --tag <previous tag>`, `deploy:status`. An upgrade writes no key and runs no `preflight`: the secrets file and the host are those of the first deployment;
- that a tag is bundled once (D3), and that a tag already in `deploy/out/` starts at `pnpm deploy:ship`;
- that the acceptance server's stack never listens off loopback, and why (D9);
- when `pnpm deploy:build`, `deploy:bundle`, `deploy:ship` or `deploy:tunnel` fails: what the failure leaves behind and whether running the command again is safe;
- Known Limitations: the three things untested before the acceptance deployment (D14), which the closing task removes once that deployment's evidence is in the Epic; the smoke accounts on the acceptance server;
- a link to the operator's document for every step on a server, which it does not copy;
- what an agent may and may not do (links to D8's homes, does not copy them).

### D11. Regression checklist and the two walks

- `docs/regression-checklist.md` lists every user-visible feature of M1–M6, one item per behaviour with its steps and the expected result, grouped by the capabilities in `openspec/specs/`. Each item is marked AI or no-AI.
- **Each item names the server configuration it needs.** Some behaviours show only under a configuration that neither the verification server nor the acceptance server has as it starts, and `pnpm dev:bg` always runs the mock provider (decision 0039). The walk provides a configuration without another server and without a paid key:

  | Configuration             | Provided by                                                                                                                                                            |
  | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `default`                 | the verification server as `pnpm dev:bg` starts it                                                                                                                     |
  | `AI unavailable`          | the same server, with the AI status answer stubbed to unavailable in the browser, as the Playwright suite does for `ai-availability`                                   |
  | `user endpoint`           | the same server, with a provider configuration stored through the settings page whose base URL is a loopback address where nothing listens; the item expects no answer |
  | `answering user endpoint` | no walk: only a paid key reaches a user's endpoint that answers. The item is listed, its row reads `not walked`, and Known Limitations names it                        |

  Alternatives rejected: a second verification server with `AI_PROVIDER` unset, which would change `verification-server`; a fake provider endpoint, which is new code for a state the owner's opt-in `pnpm e2e:live:user` already covers.

- The no-AI items of the `default` configuration that need no seeded data form the smoke subset.
- **Local walk.** After `m6-ui-foundation` and `m6-export-and-history` have archived, an agent walks the whole checklist with `agent-browser` against the verification server (mock provider), each item in its configuration, at 1440 px width in both themes and the narrow items at 390 px. The walk runs in four parts, one per part of the checklist, into one result table. A console error fails the item it occurs in. A fixed item is walked again. Evidence goes to `.run/ui-evidence/regression/`; the result table goes in the Epic. Every failed item becomes an issue, and the acceptance deployment waits until each is fixed or the owner waives it in the Epic.
- **Acceptance walk.** After the acceptance deployment an agent opens the tunnel with `pnpm deploy:tunnel` and walks the smoke subset against `https://localhost:<port>` with a fresh account `smoke-<UTC time as yyyymmddThhmmssZ>` and a random password it does not store, deletes the maps it created, and checks that the served certificate chains to the root `pnpm deploy:ca` fetched. It makes no AI request: the platform key is a paid one. Evidence goes to `.run/ui-evidence/regression-acceptance/` and the result table in the Epic; a console error fails its item. A failed item becomes an issue and is reported to the owner; the deployment stays up. After its fix is deployed, the failed item is walked again there with a new smoke account, because the first one's password was not stored; the rest of the subset is not. The account stays; MindSprout has no account deletion.
- **How a walk's browser trusts Caddy's CA.** No browser trusts the internal CA by default, and a certificate error fails a walk. The browser of the acceptance walk and of the rehearsal runs in an isolated profile and accepts the site's certificate only through the file `pnpm deploy:ca` wrote:
  - where the browser takes a root for one profile (`agent-browser --ca-cert`, which covers local Chromium on Linux only), that file is the profile's only added root;
  - where it does not, as with Chrome on the macOS development machine, the walk first verifies the served chain against that file as the only trusted root, and then starts the browser, with a profile of its own, with a pin on the public key of the intermediate certificate of that verified chain (`--ignore-certificate-errors-spki-list`). A pin on the root's own key does not work, because Caddy does not serve its root;
  - never `--ignore-https-errors` or another option that accepts every certificate, and no change to a trust store of the development machine. A page whose chain is not accepted this way fails to load.
  - Verified on the development machine on 2026-12-12 with a throwaway CA of three levels and `agent-browser`: the intermediate's pin loads the page; the root's pin and a foreign pin fail with a certificate error.
- **A later deployment has no walk.** An upgrade, a key update or going back is accepted by `status`: exit status 0, the tag and the health answer `ok`. So the smoke accounts number one per acceptance walk and one per walk of fixed items, not one per deployment. Apart from walking a fixed item again, a walk after a later deployment is not specified by this change. This change makes a later deployment on the acceptance server only when one is needed, for a fix or a key: one made for its own sake would move the accepted tag. That the runbook's three orders work is proven with the `local` transport (D14).
- **No walk in production by this change.** The operator's document gives the person on site their own acceptance: the administrator registered, the certificate trusted on a client, one generation with the intranet model.
- The walks do not replace the Playwright suite; they are the deployment's acceptance evidence.
- AI on the acceptance server is the owner's own check: one generation with DMXAPI through the tunnel, which also proves that the event stream passes through Caddy.

### D12. The acceptance deployment and the hand-over

- **Owner's preconditions** (a checklist in the Epic, ticks only, no value):
  - the SSH destination is in `deploy/target.conf`;
  - the acceptance server is amd64 and has Docker Engine with the compose plugin, usable by the SSH user without `sudo`, and that user can create or write the deployment directory;
  - `DMXAPI_KEY` is exported in the shell that starts the agent's session, the key is metered and its spending cap is set;
  - the agent has been told the DMXAPI protocol, base URL and model name, and the administrator's username. They are plain settings (D6); the Epic still holds none of them.
  - There is no order to tick: the standing authorisation of D8 covers the deployment once tasks 1.1, 1.3, 1.4a and 1.4b have merged. The acceptance deployment also waits for the local walk (D11).
- **Agent's steps**, in one session: `pnpm deploy:build`, `deploy:bundle`, `deploy:ship`, `deploy:secrets init`, `deploy:secrets set` for `SITE_ADDRESS=localhost`, `LISTEN=loopback:<port>` with the port `DEPLOY_TUNNEL_PORT` of the target file, the plain settings and the API key with `--from-env DMXAPI_KEY` (D6), `deploy:secrets list`, `deploy:preflight`, `deploy:load`, `deploy:up`, `deploy:status`, `deploy:ca`, then the acceptance walk through `deploy:tunnel` (D11). When `deploy/out/` already holds the bundle of the commit's tag, `deploy:build` and `deploy:bundle` are left out and that bundle is shipped (D3). A missing variable makes `set` refuse; the agent then stops and reports. The agent records in the Epic the tag and the health answer `deploy:status` printed. A session that ends with no failed step is continued by a later one under the same authorisation.
- The agent registers no account on the acceptance server other than its smoke account.
- **Owner's acceptance**, through a tunnel of their own: the administrator's account registered under `ADMIN_USERNAME`, one generation, and the tick in the Epic. Only the owner and agents reach the address, so nobody else can take the administrator's name first.
- **The hand-over.** After the acceptance the agent records in the Epic the tag and the SHA-256 of the bundle that was deployed, and tells the owner where the two files are (`deploy/out/`). That bundle is the one of the tag that is running when the owner ticks the acceptance; a walk that failed, a fix and a later deployment move it to the later tag. It, and no rebuilt one, is what goes to production: from `pnpm deploy:ship` of that tag until the owner ticks the hand-over, `pnpm deploy:bundle` writes nothing for it, which the command's own refusal enforces (D3), no agent removes the two files, and the checksum in the Epic equals that of the file in `deploy/out/` and of its checksum file. The owner ticks the hand-over.
- **Production is deployed on site after M6**, from that bundle, by the operator's document, on the owner's order there. This change has no task for it and no evidence of it.
- The change archives after the hand-over, and after the two earlier M6 changes have archived. README's M6 line is ticked then.

### D13. Ownership

| Concern                          | Home                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Image                            | `Dockerfile`, `.dockerignore`                                                                                                          |
| Stack and proxy                  | `deploy/compose.yaml`, `deploy/compose.http.yaml`, `deploy/Caddyfile`                                                                  |
| Bundle command                   | `deploy/bundle/` (the `deploy` command and its shell files)                                                                            |
| Wrappers and the tests           | `scripts/deploy/`, `package.json`                                                                                                      |
| Target (ignored) and its example | `deploy/target.conf` (a `.gitignore` entry), `deploy/target.conf.example`                                                              |
| Bundles (ignored)                | `deploy/out/` (a `.gitignore` entry)                                                                                                   |
| Operator's document and runbook  | `docs/engineering/deployment-operator.md`, `docs/engineering/deployment.md`                                                            |
| Regression checklist             | `docs/regression-checklist.md`                                                                                                         |
| Rules for servers                | the rules file, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md`, `docs/engineering/enforcement-index.md` |
| Records                          | `decisions/`                                                                                                                           |

### D14. Tests

- **Script tests (`pnpm test:deploy`), local transport, no Docker** (a stub stands for `docker`, and for `ssh` where a wrapper is tested):
  - target parsing and its refusals, a tunnel port outside 1024 to 65535 among them; each preflight check;
  - `secrets init` creates a mode-600 file, never replaces a value, and generates values in the formats of D6: the file it writes is accepted by the real `loadEnv` as the `app` service's environment, and the encryption secret decodes to 32 bytes;
  - `secrets set` and `list` put no secret value in standard output, standard error or an argument list; `set` takes a plain setting as an argument and refuses one for a secret key; it refuses an empty value, a value it cannot write literally, a malformed `SITE_ADDRESS` or `LISTEN`, a call with no source of a value, and a call before `init`, which creates nothing;
  - the wrapper's `set` reads `--from-env`, then `DEPLOY_SECRET_<KEY>`, sends the value on standard input, and puts it in no argument of the stubbed `ssh`; the bundle command it runs has no value argument, and the one `pnpm deploy:ca <file>` runs has no path;
  - a bundle command starts a `docker` command with a cleared environment;
  - `pnpm deploy:build` refuses a dirty tree and, on the host-built path, builds `.next` itself;
  - `pnpm deploy:bundle` refuses a dirty tree and a missing image, and writes exactly the entries of D3: no secrets file, no target file, no key, nothing of `.git`; it refuses a tag that is already bundled and leaves its files;
  - `pnpm deploy:ship` refuses without a bundle of the tag, stops when the checksum differs and leaves the previous bundle; `load` stops when `images.tar` does not match `MANIFEST` or a tag is missing after the load;
  - `up` refuses when a required key is missing, when `DEPLOY_REQUIRE_LOOPBACK=1` and `LISTEN` is absent, when an image is absent, when the environment check names a field (an incomplete provider among the cases) and when `schema_migrations` holds a name the image lacks; prints its note for a missing `ADMIN_USERNAME` or `AI_PROVIDER`; lets no variable of the calling shell reach a `docker` command or the environment check (`OPENAI_API_KEY` and `DATABASE_URL` exported, the file's values received); stops when `db` is not healthy after 120 s, and when the dump or the migration step fails; writes the dump with mode 600 into a `backups/` of mode 700; stops `proxy` when a published port is not on loopback; exits non-zero when the health wait runs out or the certificate does not verify; and keeps 5 dumps;
  - `status` exits 0 only for a healthy stack, prints one line and exits 1 with no container, prints `no answer` and exits 1 without waiting otherwise; `ca` without a `proxy` container names `proxy` and exits non-zero;
  - every bundle command runs with a `PATH` that holds no `node`, no `pnpm` and no `git`.
- **Build checks, Docker without the stack:** the image built and inspected, one container of it against the local Postgres, `docker compose config` on the compose files in both `LISTEN` modes, and Caddy's own validation of the Caddyfile with a name and with an IP address as `SITE_ADDRESS`.
- **Rehearsal, local transport, Docker:** the whole flow on the development machine, from the bundle, in a deployment directory outside the repository, with `SITE_ADDRESS=localhost` and a loopback `LISTEN` (build, bundle, ship, `secrets init`, `set` and `list`, preflight, load, up, status, `ca`): the image builds for `linux/amd64`, the stack starts from the loaded tags, `/api/healthz` answers `ok` through Caddy over HTTPS with a certificate that names `localhost` and chains to Caddy's root, no response carries HSTS, the one published port is on `127.0.0.1`, `app` and `db` publish no host port, each container holds only its own keys, a key exported in the rehearsal's shell does not replace the file's, sign-up and a saved map work in a browser that accepts the certificate only through the fetched root (D11), a second `up` writes a dump and migrates nothing, and a changed key reaches `app` after `up`. The bundle commands run there with a `PATH` without `node`, `pnpm` and `git`. It needs every command except `pnpm deploy:tunnel`, which refuses the `local` transport. So it is the evidence of the task that finishes `up` (3.4b), which lands after every other command it runs, not of the task that writes the compose file. The tasks that write the two documents run it again: the operator's sections (4.1) and the runbook's three orders of a later deployment (4.5).
- **CI:** `pnpm test:deploy` runs as a step of the `Unit + contract tests` job (`layer2-unit-tests`) in `.github/workflows/ci.yml`, which the required check `All checks passed` aggregates. The step is a task of its own (3.5) that lands right after the task that creates `pnpm test:deploy` (3.1a), so every later script task is gated.
- **Not tested before the acceptance deployment**, and proven by it:
  - the `ssh` transport against a real server;
  - an event stream through Caddy with a real model (the owner's generation);
  - loading the images into a daemon that never pulled them: the rehearsal loads into the daemon that built them.
- **Not proven by this change at all:** production itself. Its host, its `LISTEN`-absent mode on ports 80 and 443 with the HTTP redirect and a name or an IP address as the site address, and its intranet model endpoint are exercised only by the build checks and by the deployment on site. The operator's document lists them under Known Limitations.

## Sketch seams under test

- The bundle command's subcommands, each a function over the deployment directory: preflight checks, `secrets init | set | list`, load, the steps of `up`, status, `ca`.
- The steps of `up` as separate functions: key check, image check, environment check, schema check, dump, migrate, role login, start, listen check, health request, dump retention.
- One transport function with `ssh` and `local`, which runs a bundle command on the target; the wrappers over it.
- The bundle as a list of entries: what is in it and what is not.
- The image: build stage, runtime stage, health check, environment check.
- The Caddyfile with a name and with an IP address as `SITE_ADDRESS`; the compose files in both `LISTEN` modes.
- The compose file's `environment:` lists: which key reaches which container.
- The cleared environment of a `docker` command: what the calling shell cannot change.
- The checklist as data the two walks read: items, AI or no-AI, configuration, smoke subset.

## Not yet specified

None. The build path is decided in D2; the site address is handled for both of its forms in D4; the acceptance server's port is a value of the target file and the secrets file, chosen at the deployment.

## Risks / Trade-offs

- **SSRF from inside.** See D9. → Accepted by the owner; recorded in full.
- **The acceptance server has a public address.** If its stack listened off loopback, anyone could register, spend the DMXAPI key and use the SSRF path against the host. → `LISTEN` loopback is required over the `ssh` transport; `up` checks the published ports and stops `proxy` when one is off loopback; the rule is in D8 and in the records.
- **Production is deployed unseen.** No agent of the development machine can watch it or fix it. → One way to deploy, proven on the acceptance server with the very bundle that is handed over; a document written for an operator with nothing else; Known Limitations name what stays unproven.
- **A self-signed CA.** Every client must trust it once or click through a warning. → The operator's document covers it; a public name later gets a public certificate.
- **No backup between deployments.** A disk failure loses everything since the last dump, and the dumps sit on the same disk. → The owner's decision; recorded with its revive condition.
- **Forward-only migrations.** Going back across a migration is a restore that loses newer data. → The dump before each migration; `up` refuses an image older than the schema; the operator's document says so plainly.
- **A migration that drops data.** A committed migration may drop a table, and an agent applies it. → It is reviewed as a Critical Path before it merges, and the dump precedes it (D5).
- **A lost `PROVIDER_KEY_ENCRYPTION_SECRET`.** Stored user keys become unreadable. → `secrets init` never replaces it; the operator's document tells the owner to keep a copy outside the server.
- **An agent on a server.** A mistaken command can damage real data, and the acceptance server holds other things of the owner's. → Commands only, the deployment directory and this Compose project only, destructive operations forbidden without exception, every step logged without secrets; in production the owner's order for each deployment.
- **A standing authorisation.** An agent deploys to the acceptance server without asking. → It ends with the change's archive, covers that server only, and does not cover spending the key.
- **A paid key on the acceptance server.** → Capped at the provider; reachable only through the tunnel; the agent's walk makes no AI request.
- **An agent cannot read a server's logs.** A failed deployment may need the owner to look. → The agent stops and reports; the operator's document gives the owner the commands; a log command is a Non-Goal with a revive condition.
- **Emulated build.** Slow or failing under emulation. → The host-built path of D2.
- **Smoke accounts accumulate.** One per acceptance walk. → Accepted; listed under Known Limitations.
- **The rules file has no room.** → The slimming task comes first; `m6-ui-foundation` issues #662 and #704 and `m6-export-and-history` issue #734, which also edit that file, are blocked on it (D8).

## Migration Plan

1. The four proposed records and the slimmed rules file land first.
2. The rules rewrite and the removal of the old preconditions follow; no command reaches the acceptance server before tasks 1.1, 1.3, 1.4a and 1.4b have merged and the owner's preconditions are ticked (D8).
3. The image, the stack, the bundle command and the wrappers land with their tests; the task that finishes `up` lands the rehearsal's evidence; the two documents land with the commands they describe.
4. The checklist lands; the local walk runs after the two earlier M6 changes have archived.
5. The owner's preconditions, the acceptance deployment, the acceptance walk, the owner's acceptance and the hand-over of the bundle.
6. The last task implements the records, edits PRD and README, and archives the change.

Rollback of this change before the acceptance deployment is reverting its commits. After it, the owner stops the stack on the acceptance server with `docker compose down`, as the operator's document describes; the data volume stays.

## Open Questions

- **Do metrics stay not built?** The recorded downgrade said "deferred until a deployment target exists" (the rules file's Observability section, `constraints.yaml` and a comment in `src/instrumentation.ts`), and the target now exists. The fourth record (D9) proposes a default: still not built; revive when a deployment has a problem its logs cannot explain. This default was not part of the owner's grill. The owner rules on it when accepting that record in task 1.1, and task 1.4b writes what the owner ruled.
- **Defaults drawn from the owner's answers of 2026-12-12**, which the owner rules on when accepting the records in task 1.1: the standing authorisation ends when this change is archived; M6 closes on the accepted acceptance deployment and the hand-over, not on a production deployment; the agent on site works under the order rule; a plain setting may be written in a command. The last one reaches further than wording: the commands, the runbook and the acceptance deployment take a plain setting as a value argument. If the owner rules against it, this change is revised before the task that adds `secrets set` starts.

The values the owner supplies are inputs, not questions: the acceptance server's SSH destination, the DMXAPI settings, and, on site, production's site address and its intranet model's endpoint and key (D12).
