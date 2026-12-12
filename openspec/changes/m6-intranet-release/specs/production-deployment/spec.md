## Purpose

Run MindSprout on one amd64 server of the company intranet that has no internet access: an image, a three-service Compose stack served over HTTPS, a secrets file on the server, and the `deploy:*` scripts that build on the development machine, carry the images to the server, dump, migrate, start and check health.

In this capability:

- a deployment is one tag brought to the configured target by the deploy scripts; `pnpm deploy:up` is the step that starts it there;
- the deployment directory is the directory on the target that holds the stack's files, `/opt/mindsprout` unless the target file says otherwise;
- the deploy scripts are the `deploy:*` scripts of `package.json`;
- the tag of a commit is the first 12 characters of its hash, and in a scenario tag `A` is the tag of commit `A`.

Who may order a deployment, and what an agent may do in production, is `deployment-authorisation`. The regression checklist and its walks are `release-regression`.

## ADDED Requirements

### Requirement: The production stack is one Compose project of three services

The production stack SHALL be one Docker Compose project, defined by `deploy/compose.yaml` and run in the deployment directory, with exactly three services:

- `app`: the MindSprout image, running `next start` on port 3000, publishing no port;
- `db`: Postgres 16, publishing no port, its data in a named volume;
- `proxy`: Caddy, configured by `deploy/Caddyfile`, publishing ports 80 and 443 and no other, its data in a named volume.

`app` SHALL start only after `db` is healthy, and `proxy` SHALL start only after `app` is healthy. Every service SHALL restart unless stopped.

The compose file and the Caddyfile SHALL live in `deploy/` in the repository and SHALL reach the server only through the deploy scripts. The local `docker-compose.yml` SHALL NOT change.

#### Scenario: Only the proxy publishes ports

- **WHEN** `deploy/compose.yaml` is read
- **THEN** its services are exactly `app`, `db` and `proxy`
- **AND** `proxy` publishes ports 80 and 443 and no other, and `app` and `db` publish none

#### Scenario: The app and the database are not reachable from the host

- **WHEN** the stack runs in the rehearsal ("The rehearsal proves the whole deployment locally")
- **THEN** a connection from the host to port 3000 is refused, and so is a connection to the database port 5432 of the stack

#### Scenario: Data lives in named volumes

- **WHEN** `deploy/compose.yaml` is read
- **THEN** `db` keeps its data in a named volume and `proxy` keeps its data in another, both declared in the file

#### Scenario: Start order and restart policy

- **WHEN** `deploy/compose.yaml` is read
- **THEN** `app` depends on `db` being healthy, `proxy` depends on `app` being healthy, and each of the three services has the restart policy `unless-stopped`

#### Scenario: The local compose file is untouched

- **WHEN** the commits of this change are compared with `main`
- **THEN** `docker-compose.yml` has no difference and still holds the one service `postgres`

### Requirement: Postgres and Caddy are the official images pinned by digest

The `db` and `proxy` services SHALL run the official Postgres and Caddy images, each referenced in `deploy/compose.yaml` by digest. The stack SHALL add no package dependency to `package.json`.

#### Scenario: Both references carry a digest

- **WHEN** `deploy/compose.yaml` is read
- **THEN** the image reference of `db` is the official `postgres` image of major version 16 with an `@sha256:` digest, and the image reference of `proxy` is the official `caddy` image with an `@sha256:` digest

### Requirement: The app image is linux/amd64 on Ubuntu 24.04

The app image SHALL be built from one `Dockerfile` at the repository root, for `linux/amd64` only, on Ubuntu 24.04. Node and pnpm in the image SHALL be the versions `.tool-versions` pins.

- The build stage SHALL install with the frozen lockfile and run `pnpm build`, except on the host-built path of "The build path is measured and the runbook records it".
- The runtime stage SHALL hold the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs` and what `next start` needs. It SHALL hold no development dependency.
- The production install SHALL run with lifecycle scripts disabled and SHALL be followed by `pnpm native:installed`; when `pnpm native:installed` fails, the image build SHALL fail.
- The runtime stage SHALL run as a non-root user and SHALL declare a health check on `/api/healthz`.
- `next.config.ts` SHALL NOT change: no standalone output.

How the image is named and tagged is defined in "deploy:build builds from a clean tree and tags with the commit".

#### Scenario: Platform and toolchain

- **WHEN** `.tool-versions` pins `nodejs 22.23.4` and `pnpm 10.28.0` and the built image is inspected
- **THEN** its platform is `linux/amd64` and its operating system is Ubuntu 24.04
- **AND** `node --version` in a container of it prints `v22.23.4` and `pnpm --version` prints `10.28.0`

#### Scenario: A container of the image serves health as a non-root user

- **WHEN** a container is started from the image against the local Postgres
- **THEN** `/api/healthz` answers 200 with the status `ok`
- **AND** the process runs as a user whose id is not 0
- **AND** the image's metadata declares a health check that requests `/api/healthz`

#### Scenario: The native package is verified in the image

- **WHEN** `pnpm native:installed` runs in a container of the image
- **THEN** it exits 0

#### Scenario: Runtime contents

- **WHEN** the image's file system is inspected
- **THEN** it holds `db/migrations` and `scripts/db-migrate.mjs`
- **AND** it holds no `.env` file and no package that `package.json` lists only under `devDependencies`, for example `vitest`

#### Scenario: Next.js configuration is unchanged

- **WHEN** the commits of this change are compared with `main`
- **THEN** `next.config.ts` has no difference

### Requirement: The build context excludes secrets and local state

A `.dockerignore` at the repository root SHALL keep `.env*`, `.git`, `node_modules`, `.next`, test output and `deploy/target.conf` out of the build context. It SHALL be the same file on both build paths of "The build path is measured and the runbook records it": the host-built path SHALL hand the host-built `.next` to the build as a second, named build context and SHALL NOT take `.next` out of `.dockerignore`.

#### Scenario: Excluded paths

- **WHEN** `.dockerignore` is read
- **THEN** it excludes `.env*`, `.git`, `node_modules`, `.next` and `deploy/target.conf`

#### Scenario: A local env file does not reach the image

- **WHEN** the working directory holds an untracked `.env` and a `deploy/target.conf`, and the image is built
- **THEN** the image holds neither file

#### Scenario: The host-built path does not change the ignore file

- **WHEN** the image is built on the host-built path
- **THEN** `.dockerignore` still excludes `.next`, and the build receives the host-built `.next` through a second build context that the build command names

### Requirement: The build path is measured and the runbook records it

The image task SHALL first build the image with `pnpm build` running under emulation of `linux/amd64` on the development machine, and SHALL measure how long that build takes. When the emulated build fails or takes more than 30 minutes, `.next` SHALL instead be built on the host from the same clean commit and copied into an amd64 runtime stage, reaching the build as "The build context excludes secrets and local state" defines. The runbook SHALL record which of the two paths is in use.

On either path the image SHALL meet "The app image is linux/amd64 on Ubuntu 24.04".

#### Scenario: The emulated build is fast enough

- **WHEN** the emulated build succeeds in 12 minutes
- **THEN** the emulated path is the one in use, and `docs/engineering/deployment.md` names it as the path in use

#### Scenario: The emulated build is too slow

- **WHEN** the emulated build takes 41 minutes
- **THEN** `.next` is built on the host from the same clean commit and copied into an amd64 runtime stage
- **AND** `docs/engineering/deployment.md` names the host-built path as the path in use

#### Scenario: The emulated build fails

- **WHEN** the emulated build exits non-zero
- **THEN** the host-built path is the one in use and the runbook records it

#### Scenario: The host-built image is still amd64

- **WHEN** an image built on the host-built path is inspected
- **THEN** its platform is `linux/amd64` and `pnpm native:installed` exits 0 in a container of it

### Requirement: Images are built on the development machine and loaded on the server

Every image the stack runs SHALL be built or pulled on the development machine for `linux/amd64`, written with `docker save`, sent to the server over SSH and loaded there with `docker load`. No deployment step SHALL need internet access on the server, and no step on the server SHALL pull an image from a registry.

Docker Engine with the compose plugin on the server SHALL be a precondition that `pnpm deploy:preflight` checks. No script SHALL install, upgrade or configure Docker.

#### Scenario: A deployment on a server without internet access

- **WHEN** the three images were loaded by `pnpm deploy:ship` and `pnpm deploy:up` runs on a server that reaches no registry
- **THEN** the stack starts from the loaded images

#### Scenario: No script installs Docker

- **WHEN** the files under `scripts/deploy/` are searched for a command that installs a package or downloads an installer
- **THEN** nothing is found

### Requirement: Caddy serves HTTPS with its internal CA

The `proxy` service SHALL serve the site address of the target file with `tls internal`: Caddy's own local CA signs the certificate. It SHALL proxy to `app:3000` and SHALL add nothing the app reads.

- A request on port 80 SHALL be redirected to HTTPS on port 443.
- No response SHALL carry a `Strict-Transport-Security` header.
- When the site address is an IP address, the Caddyfile SHALL set that address as the default SNI.
- A `text/event-stream` response SHALL pass through unbuffered; the Caddyfile SHALL NOT turn response buffering on.

`pnpm deploy:ca <file>` SHALL copy Caddy's root certificate, which is public, from the target to `<file>` on the development machine. It SHALL change nothing on the target and SHALL print no secret. The runbook SHALL say how a client installs that file.

#### Scenario: HTTPS for a name

- **WHEN** the site address is `mindsprout.corp.example` and a client requests `https://mindsprout.corp.example/api/healthz`
- **THEN** the answer is 200 with the status `ok`, served with a certificate that chains to Caddy's root certificate

#### Scenario: Port 80 redirects

- **WHEN** a client requests `http://mindsprout.corp.example/login`
- **THEN** the answer is a redirect to `https://mindsprout.corp.example/login`

#### Scenario: No HSTS

- **WHEN** a client requests `https://mindsprout.corp.example/`
- **THEN** the response carries no `Strict-Transport-Security` header

#### Scenario: An IP address as the site address

- **WHEN** the Caddyfile is rendered for the site address `10.0.0.5`
- **THEN** it sets `10.0.0.5` as the default SNI and Caddy's own validation accepts it

#### Scenario: A name as the site address

- **WHEN** the Caddyfile is rendered for the site address `mindsprout.corp.example`
- **THEN** Caddy's own validation accepts it

#### Scenario: The Caddyfile turns no buffering on

- **WHEN** `deploy/Caddyfile` is read
- **THEN** it holds no directive that buffers responses or sets a flush interval
- **AND** that an event stream passes through Caddy with a real model is proven only by `release-regression` "The owner accepts the first deployment"

#### Scenario: deploy:ca fetches the root certificate

- **WHEN** the rehearsal's stack is up and `pnpm deploy:ca /tmp/ms-root.crt` runs
- **THEN** `/tmp/ms-root.crt` on the development machine holds Caddy's root certificate, and the certificate served at `https://localhost` verifies with that file as the only trusted root
- **AND** the containers, the secrets file and `backups/` of the target are what they were

### Requirement: The owner role migrates and mindsprout_app serves

The stack SHALL use two database roles. The owner role SHALL run migrations, through `MIGRATION_DATABASE_URL`. The `app` service SHALL connect as `mindsprout_app`, through `DATABASE_URL`, and SHALL NOT connect as the owner role.

Migration `0001` creates `mindsprout_app` without login. After the migrations of every deployment, `pnpm deploy:up` SHALL set that role's login, and its password from `APP_DB_PASSWORD` of the secrets file. The step SHALL be idempotent: run again with an unchanged secrets file, it SHALL succeed and leave the role as it was. The password SHALL NOT appear in a command line or in a log.

#### Scenario: The app role can sign in after the first deployment

- **WHEN** the first `pnpm deploy:up` of an empty database has finished
- **THEN** `mindsprout_app` has the login attribute, and a sign-up through the site succeeds

#### Scenario: A later deployment sets the login again

- **WHEN** `pnpm deploy:up` runs a second time with an unchanged secrets file
- **THEN** the role-login step runs again and exits 0, and a sign-in through the site still succeeds

#### Scenario: The app does not run as the owner

- **WHEN** the running `app` container's database session is inspected
- **THEN** its user is `mindsprout_app`

#### Scenario: The role's password stays out of command lines and output

- **WHEN** the secrets file holds `APP_DB_PASSWORD` with the value `made-up-value-4711` and `pnpm deploy:up` sets the role's login
- **THEN** `made-up-value-4711` is in no argument list of a process the script starts
- **AND** it is in no line of the script's standard output or standard error

### Requirement: A dump precedes every migration

Before running migrations, `pnpm deploy:up` SHALL write a `pg_dump` of the database in custom format to `backups/` under the deployment directory, named `<UTC time as yyyymmddThhmmssZ>-<tag being deployed>.dump`. The dump SHALL be skipped only when the database holds no `schema_migrations` table, which is the first deployment.

The newest 5 dumps SHALL be kept and older ones removed.

When the dump fails, the deployment SHALL stop: no migration SHALL run, the new `app` SHALL NOT start, and the running version SHALL keep running.

No script SHALL schedule a dump or copy a dump off the server.

#### Scenario: The first deployment writes no dump

- **WHEN** `pnpm deploy:up` runs against a database that holds no `schema_migrations` table
- **THEN** no file is written to `backups/` and the migrations run

#### Scenario: A later deployment writes a dump first

- **WHEN** `pnpm deploy:up` deploys the tag `0123456789ab` at 09:30:00 UTC on 2026-12-12 to a database that holds a `schema_migrations` table
- **THEN** `backups/` gains the custom-format dump `20261212T093000Z-0123456789ab.dump`
- **AND** the dump is complete before the migration step starts

#### Scenario: A deployment that migrates nothing still dumps

- **WHEN** `pnpm deploy:up` runs a second time with the same image
- **THEN** `backups/` gains one dump and no migration is applied

#### Scenario: The sixth dump removes the oldest

- **WHEN** `backups/` holds 5 dumps and a deployment writes a sixth
- **THEN** `backups/` holds 5 dumps: the new one and the 4 newest of the earlier ones

#### Scenario: A failed dump stops the deployment

- **WHEN** the dump step fails while tag `A` is running
- **THEN** `pnpm deploy:up` exits non-zero with one line naming the dump
- **AND** the migration step has not run, no `app` or `proxy` container was started or replaced, and tag `A` is still running

#### Scenario: No scheduled or off-site backup

- **WHEN** `deploy/` and `scripts/deploy/` are searched for a timer, a cron entry or a step that sends a dump to another host
- **THEN** nothing is found

### Requirement: Migrations run in a one-off container before the new app starts

`pnpm deploy:up` SHALL run the migrations (`cloud-map-storage` "Schema is managed by ordered migrations") in a one-off container of the image being deployed, as the owner role, before the new `app` container starts.

When a migration fails, the deployment SHALL stop: the new `app` SHALL NOT start and the running version SHALL keep running.

#### Scenario: The first deployment migrates, then starts

- **WHEN** `pnpm deploy:up` runs against an empty database
- **THEN** every migration under `db/migrations` is recorded in `schema_migrations` before the `app` container starts

#### Scenario: A failed migration stops the deployment

- **WHEN** the migration step fails while tag `A` is running and tag `B` is being deployed
- **THEN** `pnpm deploy:up` exits non-zero with one line naming the migration step
- **AND** no `app` container of tag `B` was started, and tag `A` is still running
- **AND** the dump written before the migration is still in `backups/`

### Requirement: Destructive database operations are not deployment steps

No `deploy:*` command SHALL restore a dump, drop or truncate a database object, or roll a migration back. The runbook SHALL describe the restore as a procedure the owner carries out by hand. That no agent runs one of these operations, whatever the order, is `deployment-authorisation` "Destructive database operations stay forbidden to agents".

#### Scenario: No script restores, drops, truncates or rolls back

- **WHEN** the files under `scripts/deploy/` and `deploy/` are searched for `pg_restore`, a `drop` or `truncate` statement, or a step that removes a row of `schema_migrations`
- **THEN** nothing is found

#### Scenario: The restore is in the runbook, not in a script

- **WHEN** `package.json` is read
- **THEN** it holds no `deploy:*` script other than `deploy:preflight`, `deploy:secrets`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:ca` and `deploy:status`
- **AND** `docs/engineering/deployment.md` holds a section on restoring a dump

### Requirement: One secrets file on the server holds the production environment

The production secrets SHALL live in one file on the server, `secrets.env` in the deployment directory, with mode 600. Compose SHALL read it as the services' environment. It SHALL hold these keys and no other:

- written by `pnpm deploy:secrets init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` with the value `production`, and `LOG_LEVEL` with the value `info`;
- written by `pnpm deploy:secrets set`: `ADMIN_USERNAME` (`account-auth` "The administrator is the account named by ADMIN_USERNAME"), `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS` and `LOG_LEVEL`.

A `pnpm deploy:secrets` command that names another key SHALL be refused ("deploy:secrets set sends one value on standard input").

The file SHALL be written only by `pnpm deploy:secrets`. It SHALL NOT be committed, and no script SHALL copy it off the server ("deploy:secrets list prints names only and no script discloses a value").

#### Scenario: Path and mode

- **WHEN** `pnpm deploy:secrets init` has run for a target whose deployment directory is `/opt/mindsprout`
- **THEN** `/opt/mindsprout/secrets.env` exists with mode 600

#### Scenario: The stack reads the file

- **WHEN** `deploy/compose.yaml` is read
- **THEN** the services take their environment from `secrets.env` of the deployment directory, and `deploy/compose.yaml` itself holds no value of a secret key

#### Scenario: The file holds no key outside the list

- **WHEN** `pnpm deploy:secrets init` has run and `pnpm deploy:secrets set` has run for each key of its list
- **THEN** `pnpm deploy:secrets list` prints the fifteen key names of the two lists above and no other

### Requirement: deploy:secrets init generates values on the server and never replaces one

`pnpm deploy:secrets init` SHALL create the secrets file with mode 600 and SHALL write its seven keys:

- it SHALL generate `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` and `PROVIDER_KEY_ENCRYPTION_SECRET` on the server;
- it SHALL write `DATABASE_URL` and `MIGRATION_DATABASE_URL` from the two passwords, on the server as well;
- it SHALL write `NODE_ENV=production` and `LOG_LEVEL=info`.

No script SHALL send a generated value off the server, and none SHALL appear in the command's output.

`init` SHALL never replace a value that exists. No script SHALL rotate a generated value: `pnpm deploy:secrets` SHALL have the subcommands `init`, `set` and `list` and no other.

#### Scenario: A first init

- **WHEN** `pnpm deploy:secrets init` runs for a deployment directory that holds no secrets file
- **THEN** the file exists with mode 600 and `pnpm deploy:secrets list` prints exactly `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and `LOG_LEVEL`
- **AND** the output of `init` holds no value of the file

#### Scenario: A second init changes nothing

- **WHEN** `pnpm deploy:secrets init` runs a second time
- **THEN** the secrets file is byte for byte what it was, and its mode is 600

#### Scenario: An existing encryption secret survives init

- **WHEN** the secrets file holds `PROVIDER_KEY_ENCRYPTION_SECRET` with the value `made-up-value-4711` and lacks `APP_DB_PASSWORD`, and `pnpm deploy:secrets init` runs
- **THEN** `PROVIDER_KEY_ENCRYPTION_SECRET` still has the value `made-up-value-4711`

#### Scenario: No script rotates a generated value

- **WHEN** the script behind `pnpm deploy:secrets` is read
- **THEN** its subcommands are `init`, `set` and `list`, and none replaces an existing value of one of the five keys that hold a generated value

### Requirement: deploy:secrets set sends one value on standard input

`pnpm deploy:secrets set <KEY>` SHALL take the value from the local environment variable named `<KEY>` when it is set, and otherwise from a prompt without echo. It SHALL send the value to the target on standard input and write it to the secrets file under `<KEY>`, leaving every other key as it was. The value SHALL never be an argument of any process, SHALL never be logged and SHALL never be echoed.

`set` SHALL write only the nine keys that "One secrets file on the server holds the production environment" lists for it. Every other `<KEY>` SHALL be refused with one line and a non-zero exit, and the file SHALL stay unchanged:

- a key outside the closed list;
- each of the five keys that hold a generated value: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`;
- `NODE_ENV`, which only `init` writes.

#### Scenario: A value from the environment

- **WHEN** `AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs
- **THEN** the secrets file holds `AI_MODEL` with the value `made-up-value-4711`, its mode is 600 and every other key is unchanged
- **AND** `made-up-value-4711` is in no line of standard output or standard error
- **AND** `made-up-value-4711` is in no argument list of a process the script starts

#### Scenario: A value from the prompt

- **WHEN** `pnpm deploy:secrets set AI_MODEL` runs with no `AI_MODEL` in the environment and the value `made-up-value-4711` is typed at the prompt
- **THEN** the typed characters are not echoed, and the secrets file holds `AI_MODEL` with that value

#### Scenario: The environment wins over the prompt

- **WHEN** `AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs in a terminal
- **THEN** no prompt is shown, and the secrets file holds `AI_MODEL` with the value `made-up-value-4711`

#### Scenario: Over SSH the value travels on standard input

- **WHEN** the target's `DEPLOY_SSH` is `ops@10.0.0.5` and `AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs
- **THEN** the arguments of the `ssh` process do not hold `made-up-value-4711`

#### Scenario: An unknown key is refused

- **WHEN** `NOT_A_KEY=made-up-value-4711 pnpm deploy:secrets set NOT_A_KEY` runs
- **THEN** the command exits non-zero with one line naming `NOT_A_KEY`, the output does not hold `made-up-value-4711`, and the secrets file is unchanged

#### Scenario: A generated key is refused

- **WHEN** `pnpm deploy:secrets set` runs for each of `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`, with the value `made-up-value-4711` in the environment
- **THEN** each run exits non-zero with one line naming the key, the output does not hold `made-up-value-4711`, and the secrets file is unchanged

#### Scenario: NODE_ENV is not set by hand

- **WHEN** `NODE_ENV=development pnpm deploy:secrets set NODE_ENV` runs
- **THEN** the command exits non-zero with one line naming `NODE_ENV`, and the secrets file still holds `NODE_ENV=production`

#### Scenario: The log level can be changed

- **WHEN** `init` wrote `LOG_LEVEL=info` and `LOG_LEVEL=warn pnpm deploy:secrets set LOG_LEVEL` runs
- **THEN** the secrets file holds `LOG_LEVEL=warn`

### Requirement: deploy:secrets list prints names only and no script discloses a value

`pnpm deploy:secrets list` SHALL print the names of the keys in the secrets file and nothing of their values. No script SHALL print a value of the secrets file, in success or in failure, and no script SHALL copy the file off the server.

The owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server by reading the file there by hand, as the runbook describes. No script SHALL make that copy; that no agent makes it is `deployment-authorisation` "The production secrets file is written only through `pnpm deploy:secrets` and never read by an agent".

#### Scenario: List shows names

- **WHEN** the secrets file holds `AI_MODEL` with the value `made-up-value-4711` and `pnpm deploy:secrets list` runs
- **THEN** standard output holds the line `AI_MODEL`
- **AND** `made-up-value-4711` is in neither standard output nor standard error

#### Scenario: No deploy script discloses a value

- **WHEN** the secrets file holds `AI_MODEL` with the value `made-up-value-4711` and `pnpm deploy:up` and `pnpm deploy:status` run, each to success and each to a failed step
- **THEN** `made-up-value-4711` is in no output of either

#### Scenario: The file stays on the server

- **WHEN** any `deploy:*` command has run with the `local` transport and the deployment directory `/tmp/ms-target`
- **THEN** no file outside `/tmp/ms-target` holds the contents of `/tmp/ms-target/secrets.env`

#### Scenario: No script reads the encryption secret out

- **WHEN** the files under `scripts/deploy/` are searched for a step that prints, copies or downloads the value of `PROVIDER_KEY_ENCRYPTION_SECRET`
- **THEN** nothing is found

### Requirement: The production platform AI is an intranet endpoint

The platform AI in production SHALL be an intranet model endpoint the owner supplies. DMXAPI, the owner's test provider, SHALL NOT be used in production. The runbook SHALL say both. No script SHALL enforce the exclusion.

#### Scenario: The runbook names the intranet endpoint

- **WHEN** `docs/engineering/deployment.md` is read
- **THEN** its first-deployment section says to set the platform AI keys to the intranet model endpoint the owner supplies, and the runbook says that DMXAPI is not a production provider

#### Scenario: No script checks for the test provider

- **WHEN** `deploy/` and `scripts/deploy/` are searched for `dmxapi`, ignoring case
- **THEN** nothing is found

### Requirement: The target file names the server and holds no secret

The deploy scripts SHALL read the target from `deploy/target.conf`, a file of `KEY=value` lines that holds these keys and no other, and no secret:

- `DEPLOY_SSH`: the SSH destination;
- `DEPLOY_SITE_ADDRESS`: the site address;
- `DEPLOY_DIR`: the deployment directory, `/opt/mindsprout` when the key is absent;
- `DEPLOY_TRANSPORT`: `ssh` when the key is absent, or `local` ("Every server-side step goes through one transport function").

The keys without a default, `DEPLOY_SSH` and `DEPLOY_SITE_ADDRESS`, are required whatever the transport.

A missing file, a missing required key, an unknown key, a `DEPLOY_TRANSPORT` value other than `ssh` or `local`, or a line of another shape SHALL be refused: every `deploy:*` command that reads the target SHALL print one line and exit non-zero before any step runs on a target.

`.gitignore` SHALL ignore `deploy/target.conf`. `deploy/target.conf.example` SHALL be committed and SHALL hold example values only.

#### Scenario: A complete target

- **WHEN** `deploy/target.conf` holds `DEPLOY_SSH=ops@10.0.0.5` and `DEPLOY_SITE_ADDRESS=mindsprout.corp.example` and no other line, and `pnpm deploy:preflight` runs
- **THEN** every step addresses `ops@10.0.0.5` over SSH and the deployment directory is `/opt/mindsprout`

#### Scenario: A missing target

- **WHEN** `deploy/target.conf` does not exist and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `deploy/target.conf`, exits non-zero and starts no step on any host

#### Scenario: A missing required key

- **WHEN** `deploy/target.conf` holds `DEPLOY_SSH` and no `DEPLOY_SITE_ADDRESS`, and `pnpm deploy:up` runs
- **THEN** the command prints one line that names `DEPLOY_SITE_ADDRESS`, exits non-zero and starts no step on any host

#### Scenario: An unknown transport

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_TRANSPORT=rsync` beside its required keys, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `DEPLOY_TRANSPORT`, exits non-zero and starts no step on any host

#### Scenario: An unknown key

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_PORT=2222` beside its required keys, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `DEPLOY_PORT`, exits non-zero and starts no step on any host

#### Scenario: A line of another shape

- **WHEN** `deploy/target.conf` holds the line `ops@10.0.0.5` with no key, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `deploy/target.conf`, exits non-zero and starts no step on any host

#### Scenario: The target is ignored and its example is committed

- **WHEN** `deploy/target.conf` exists in the working tree
- **THEN** `git check-ignore deploy/target.conf` exits 0, and `git ls-files deploy/` lists `deploy/target.conf.example` and not `deploy/target.conf`
- **AND** `git status --porcelain` does not list `deploy/target.conf`

### Requirement: Every server-side step goes through one transport function

Every server-side step of every deploy script SHALL run through one function with two transports, chosen by `DEPLOY_TRANSPORT` of the target file:

- `ssh`: the step runs on the SSH destination of the target;
- `local`: the same step runs in a local directory that stands in for the deployment directory. The script tests and the rehearsal use it.

The scripts SHALL do nothing on a host other than the configured target. The scripts SHALL be shell scripts under `scripts/deploy/`, each reachable through a `package.json` script.

#### Scenario: The ssh transport addresses only the target

- **WHEN** the target's `DEPLOY_SSH` is `ops@10.0.0.5` and a deploy script runs with the `ssh` transport
- **THEN** every `ssh` process it starts has the destination `ops@10.0.0.5`, and none has another

#### Scenario: The local transport runs a step in a directory

- **WHEN** the target holds `DEPLOY_TRANSPORT=local` and `DEPLOY_DIR=/tmp/ms-target` beside its required keys, and a deploy script runs a step
- **THEN** the step's effect is in `/tmp/ms-target` and no `ssh` process was started

#### Scenario: No host is written into a script

- **WHEN** the files under `scripts/deploy/` are searched for a host name or an IP address other than `localhost` and the loopback addresses
- **THEN** nothing is found

### Requirement: A deploy script stops at its first failed step

Each deploy script SHALL stop at the first failed step, SHALL print a one-line reason that names the step, SHALL exit non-zero and SHALL NOT run a later step. No script SHALL print a secret, in the reason or anywhere else.

#### Scenario: A failed step ends the script

- **WHEN** the transfer step of `pnpm deploy:ship` fails
- **THEN** the command prints one line naming the transfer, exits non-zero and loads no image

#### Scenario: The reason holds no secret

- **WHEN** the secrets file holds `APP_DB_PASSWORD` with the value `made-up-value-4711` and the role-login step of `pnpm deploy:up` fails
- **THEN** the one-line reason names the step and `made-up-value-4711` is in no output

### Requirement: deploy:preflight checks the target before a deployment

`pnpm deploy:preflight` SHALL read the target and then check, each as a named check:

1. SSH: the SSH destination accepts a connection;
2. architecture: the server is amd64;
3. Docker: Docker Engine is installed and its daemon answers;
4. Compose: the compose plugin is installed;
5. disk: the file system that holds the deployment directory has at least 10 GB free;
6. ports: ports 80 and 443 are free or held by this stack.

The SSH and architecture checks SHALL apply to the `ssh` transport only. With the `local` transport both SHALL be skipped: where the host is not amd64 the stack runs under emulation.

A failed check SHALL end the command with one line that names the check and a non-zero exit. When every check passes the command SHALL exit 0. The command SHALL change nothing on the server.

#### Scenario: Every check passes

- **WHEN** `pnpm deploy:preflight` runs against `ops@10.0.0.5`, an amd64 server with Docker Engine, the compose plugin, 40 GB free on the file system of the deployment directory and nothing on ports 80 and 443
- **THEN** the command exits 0 and the server's files and containers are what they were

#### Scenario: The server cannot be reached

- **WHEN** `ops@10.0.0.5` refuses the SSH connection
- **THEN** the command exits non-zero with one line naming the SSH check

#### Scenario: The wrong architecture

- **WHEN** the server reports the architecture `aarch64`
- **THEN** the command exits non-zero with one line naming the architecture check

#### Scenario: Docker without the compose plugin

- **WHEN** the server has Docker Engine and `docker compose version` fails there
- **THEN** the command exits non-zero with one line naming the Compose check, and installs nothing

#### Scenario: Too little free space

- **WHEN** the file system that holds the deployment directory has 9 GB free
- **THEN** the command exits non-zero with one line naming the disk check

#### Scenario: Exactly enough free space

- **WHEN** the file system that holds the deployment directory has 10 GB free
- **THEN** the disk check passes

#### Scenario: A port held by something else

- **WHEN** another process on the server listens on port 443
- **THEN** the command exits non-zero with one line naming the port check and port 443

#### Scenario: Ports held by this stack

- **WHEN** the stack's own `proxy` holds ports 80 and 443
- **THEN** the port check passes

#### Scenario: The local transport skips the SSH and architecture checks

- **WHEN** the target holds `DEPLOY_TRANSPORT=local` beside its required keys and `pnpm deploy:preflight` runs on an arm64 development machine
- **THEN** no `ssh` process is started and the architecture check does not fail the command
- **AND** the Docker, Compose, disk and port checks still run

### Requirement: deploy:build builds from a clean tree and tags with the commit

`pnpm deploy:build` SHALL build the app image for `linux/amd64` as `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. It SHALL pull the Postgres and Caddy images that `deploy/compose.yaml` pins, for `linux/amd64`.

It SHALL refuse a working tree for which `git status --porcelain` prints anything, that is a modified tracked file or an untracked file that is not ignored: one line, a non-zero exit, and no image built or tagged.

#### Scenario: A clean tree

- **WHEN** the working tree is clean at commit `0123456789abcdef0123456789abcdef01234567` and `pnpm deploy:build` runs
- **THEN** the local daemon holds the image `mindsprout-app:0123456789ab`, for `linux/amd64`
- **AND** it holds the pinned Postgres and Caddy images for `linux/amd64`

#### Scenario: A modified tracked file is refused

- **WHEN** a tracked file has an uncommitted change and `pnpm deploy:build` runs
- **THEN** the command prints one line saying the working tree is not clean, exits non-zero and builds or tags no image

#### Scenario: An untracked file that is not ignored is refused

- **WHEN** the working tree holds a new file `notes.txt` that no ignore rule covers and `pnpm deploy:build` runs
- **THEN** the command prints one line saying the working tree is not clean, exits non-zero and builds or tags no image

#### Scenario: The ignored target does not make the tree dirty

- **WHEN** `git status --porcelain` prints nothing and the working tree holds the ignored `deploy/target.conf`
- **THEN** `pnpm deploy:build` does not refuse

### Requirement: deploy:ship carries the images and the stack files to the server

`pnpm deploy:ship` SHALL send to the deployment directory the app image that was built, the pinned Postgres and Caddy images, `deploy/compose.yaml` and `deploy/Caddyfile`, by the route of "Images are built on the development machine and loaded on the server", and SHALL load the images on the server.

A deployment SHALL keep the previous app image on the server, so that the previous tag can be started again.

#### Scenario: The stack files arrive

- **WHEN** `pnpm deploy:ship` runs with the `local` transport and the deployment directory `/tmp/ms-target`
- **THEN** `/tmp/ms-target` holds `compose.yaml` and `Caddyfile` with the contents of `deploy/compose.yaml` and `deploy/Caddyfile`

#### Scenario: The images load under their tags

- **WHEN** `pnpm deploy:ship` has run in the rehearsal after a build of commit `A`
- **THEN** the target's daemon lists `mindsprout-app` with tag `A` and the pinned Postgres and Caddy images

#### Scenario: A failed transfer

- **WHEN** the transfer to the target fails
- **THEN** the command exits non-zero with one line naming the transfer

#### Scenario: The previous app image stays

- **WHEN** the server runs tag `A` and tag `B` is shipped and deployed
- **THEN** the server's daemon still lists `mindsprout-app` with tag `A`

### Requirement: deploy:up checks keys, dumps, migrates, starts and waits for health

`pnpm deploy:up` SHALL deploy the tag of the development machine's current commit, or the tag given with `--tag <tag>`. The image `mindsprout-app:<tag>` SHALL already be on the server: a tag whose image is not there SHALL be refused with one line that names the tag, and no image SHALL be pulled.

It SHALL run these steps in this order:

1. check that every required key is present in the secrets file, by name and without reading a value out;
2. start `db` and wait for it;
3. dump ("A dump precedes every migration");
4. migrate ("Migrations run in a one-off container before the new app starts");
5. set the app role's login ("The owner role migrates and mindsprout_app serves");
6. start `app` and `proxy` with the app image of the tag being deployed;
7. wait up to 120 s until `/api/healthz`, requested through Caddy at the site address, answers with the status `ok`.

The required keys are the seven that `pnpm deploy:secrets init` writes. When one is missing, the command SHALL stop before anything else runs, with one line that names the missing key.

`ADMIN_USERNAME` and `AI_PROVIDER` are not required. Without `ADMIN_USERNAME` the command SHALL print one line saying so and go on: the app runs with no admin designation. Without `AI_PROVIDER` it SHALL print one line saying so and go on: the app runs with `AI 未配置`.

When the health wait runs out, the command SHALL exit non-zero with one line naming the health check and SHALL leave the stack as it is. It SHALL roll nothing back.

#### Scenario: A missing required key stops before anything runs

- **WHEN** the secrets file lacks `DATABASE_URL` and `pnpm deploy:up` runs
- **THEN** the command exits non-zero with one line naming `DATABASE_URL`
- **AND** no dump was written, no migration ran and no container was started or replaced

#### Scenario: A missing admin name is a note

- **WHEN** the secrets file holds the seven required keys and no `ADMIN_USERNAME`, and `pnpm deploy:up` runs
- **THEN** the output holds one line naming `ADMIN_USERNAME`, and the command goes on to the next step

#### Scenario: A missing provider is a note

- **WHEN** the secrets file holds the seven required keys and no `AI_PROVIDER`, and `pnpm deploy:up` runs
- **THEN** the output holds one line naming `AI_PROVIDER`, and the command goes on to the next step

#### Scenario: A first deployment

- **WHEN** `pnpm deploy:up` runs in the rehearsal against an empty database with the site address `localhost`
- **THEN** it starts `db`, migrates, sets the app role's login, starts `app` and `proxy` and exits 0 after `https://localhost/api/healthz` answered with the status `ok`

#### Scenario: A second deployment with the same image

- **WHEN** `pnpm deploy:up` runs again
- **THEN** it writes one dump, applies no migration and exits 0 after the health answer `ok`

#### Scenario: The tag is the current commit's

- **WHEN** the development machine is at commit `0123456789abcdef0123456789abcdef01234567` and `pnpm deploy:up` runs without `--tag`
- **THEN** the `app` container it starts runs the image `mindsprout-app:0123456789ab`

#### Scenario: Health never answers

- **WHEN** `app` and `proxy` were started and `/api/healthz` has not answered `ok` through Caddy after 120 s
- **THEN** the command exits non-zero with one line naming the health check
- **AND** the containers this run started are still there with the image of the tag being deployed, no dump was restored and no row of `schema_migrations` was removed

#### Scenario: A tag that is not on the server

- **WHEN** `pnpm deploy:up --tag C` runs and the server's daemon holds no image `mindsprout-app` with tag `C`
- **THEN** the command exits non-zero with one line naming the tag `C`
- **AND** no image was pulled, no dump was written, no migration ran and no container was started or replaced

### Requirement: Going back is starting the previous image

`pnpm deploy:up --tag <previous>` SHALL run the same steps with the previous app image. Going back this way is safe only when no migration ran since that image was deployed; the command SHALL roll no migration back and SHALL restore no dump. Otherwise going back is a restore, which "Destructive database operations are not deployment steps" keeps out of the scripts. The runbook SHALL state this condition in its section on going back.

#### Scenario: Back to the previous image

- **WHEN** tag `B` is running, the app image of tag `A` is on the server, no migration ran since `A`, and `pnpm deploy:up --tag A` runs
- **THEN** the command exits 0 after the health answer `ok`, and `pnpm deploy:status` prints the tag `A`

#### Scenario: Going back never undoes a migration

- **WHEN** the deployment of tag `B` applied a migration and `pnpm deploy:up --tag A` runs
- **THEN** the rows of `schema_migrations` are what they were before the command, and no dump was restored

#### Scenario: The runbook states when going back is safe

- **WHEN** the section on going back in `docs/engineering/deployment.md` is read
- **THEN** it says that `pnpm deploy:up --tag` is safe only when no migration ran since, and that going back across a migration is a restore that loses newer data

### Requirement: deploy:status reports the running deployment

`pnpm deploy:status` SHALL print the running tag, the state of each of the three services and the health answer of `/api/healthz` requested through Caddy. It SHALL change nothing on the target and SHALL print no secret.

#### Scenario: A healthy stack

- **WHEN** tag `A` was deployed and `pnpm deploy:status` runs
- **THEN** the output holds the tag `A`, a state for each of `app`, `db` and `proxy`, and the health answer `ok`

#### Scenario: Status changes nothing

- **WHEN** `pnpm deploy:status` has run
- **THEN** the containers, the secrets file and `backups/` are what they were

### Requirement: Script tests prove the deploy scripts without Docker

`pnpm test:deploy` SHALL test the deploy scripts with the `local` transport, against a local directory in place of the server, and SHALL need no Docker. It SHALL prove at least:

- target parsing and its refusals: a missing file, a missing required key, an unknown key and a line of another shape;
- preflight: each failed check names itself, less than 10 GB free fails, and the `local` transport skips the SSH and architecture checks;
- the `local` transport runs a step in a directory;
- `deploy:secrets init` creates a mode-600 file with its seven keys and never replaces a value;
- `deploy:secrets set` and `list` put no value in standard output, standard error or an argument list; the environment wins over the prompt; `set` refuses a key outside the list, each of the five generated keys and `NODE_ENV`;
- `deploy:build` refuses a dirty tree, a modified tracked file and an untracked file that is not ignored alike;
- `deploy:ship` puts the stack files in the deployment directory and stops on a failed transfer;
- `deploy:up` refuses when a required key is missing, prints its note without `ADMIN_USERNAME` or `AI_PROVIDER` and goes on, refuses a tag whose image is absent, stops when the dump or the migration step fails and starts nothing, exits non-zero when the health wait runs out and rolls nothing back, names the dump as "A dump precedes every migration" defines, and keeps 5 dumps.

The tests SHALL use made-up values for secrets and SHALL assert that each appears in no output and no argument list.

#### Scenario: The tests run without Docker

- **WHEN** `pnpm test:deploy` runs on a machine where no `docker` command exists
- **THEN** it exits 0

#### Scenario: The tests touch no server

- **WHEN** `pnpm test:deploy` runs
- **THEN** no `ssh` connection to another host is opened and nothing outside the test's own temporary directories is written

#### Scenario: A broken refusal fails the tests

- **WHEN** `deploy:build` is changed so that it accepts a dirty tree and `pnpm test:deploy` runs
- **THEN** it exits non-zero

#### Scenario: A leaked value fails the tests

- **WHEN** `deploy:secrets set` is changed so that it prints the value it was given and `pnpm test:deploy` runs
- **THEN** it exits non-zero

### Requirement: CI runs the script tests

`pnpm test:deploy` SHALL run as a step of the `Unit + contract tests` job (`layer2-unit-tests`) in `.github/workflows/ci.yml`, a job that the required check `All checks passed` aggregates.

#### Scenario: The step exists

- **WHEN** `.github/workflows/ci.yml` is read
- **THEN** the job `layer2-unit-tests` has a step that runs `pnpm test:deploy`, and the job `all-checks-passed` lists `layer2-unit-tests` under `needs`

#### Scenario: A failing script test fails the required check

- **WHEN** a pull request makes a test of `pnpm test:deploy` fail
- **THEN** the `Unit + contract tests` job fails and `All checks passed` fails

### Requirement: The rehearsal proves the whole deployment locally

The rehearsal SHALL run the whole flow on the development machine with the `local` transport, Docker and the site address `localhost`: `pnpm deploy:preflight`, `pnpm deploy:secrets init`, `pnpm deploy:build`, `pnpm deploy:ship`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`. Its output SHALL be the evidence of the tasks that build the stack. It SHALL prove:

- the image builds for `linux/amd64`;
- the stack starts;
- `/api/healthz` answers `ok` through Caddy over HTTPS, with a certificate that chains to Caddy's root, the file `pnpm deploy:ca` wrote;
- sign-up and a saved map work in a browser;
- a second `pnpm deploy:up` writes a dump and migrates nothing;
- `pnpm deploy:up --tag` restarts the previous image, and `pnpm deploy:status` prints the tag and the health answer.

Neither the rehearsal nor `pnpm test:deploy` proves the `ssh` transport against the real server, or an event stream through Caddy with a real model. Both stay unproven until the first deployment, where `pnpm deploy:preflight` and the owner's generation (`release-regression` "The owner accepts the first deployment") cover them. Neither SHALL be reported as proven before that.

#### Scenario: Health through Caddy on localhost

- **WHEN** the rehearsal's stack is up and `https://localhost/api/healthz` is requested with the file `pnpm deploy:ca` wrote as the only trusted root
- **THEN** the answer is 200 with the status `ok` and the certificate verifies

#### Scenario: Sign-up and a saved map

- **WHEN** a browser opens `https://localhost`, registers an account, creates a map and reloads the page
- **THEN** the map is there after the reload

#### Scenario: The second run

- **WHEN** `pnpm deploy:up` runs a second time in the rehearsal
- **THEN** `backups/` in the local deployment directory gains one dump and `schema_migrations` gains no row

#### Scenario: The rehearsal uses neither SSH nor a model

- **WHEN** the rehearsal runs
- **THEN** no `ssh` process is started and no request is sent to a model endpoint

### Requirement: The deployment commands are in the rules file and its mirror

Each of `pnpm deploy:preflight`, `pnpm deploy:secrets`, `pnpm deploy:build`, `pnpm deploy:ship`, `pnpm deploy:up`, `pnpm deploy:ca`, `pnpm deploy:status` and `pnpm test:deploy` SHALL be a `package.json` script and SHALL have a row in the daily commands table of `AGENTS.md`.

The Verification Matrix of `AGENTS.md` SHALL gain a row for the production deployment: verified with `pnpm deploy:status`, the evidence being the running tag and the health answer through Caddy. `constraints.yaml` `verification` SHALL mirror that row with the same command and evidence.

The limits `AGENTS.md` must stay within, and the owner's acceptance of each edit to it, are `deployment-authorisation` "The rules file fits its write guard with room to grow" and "The owner accepts every edit to the rules file before the merge".

#### Scenario: Eight scripts, eight table entries

- **WHEN** `package.json` and the daily commands table of `AGENTS.md` are read
- **THEN** each of `deploy:preflight`, `deploy:secrets`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:ca`, `deploy:status` and `test:deploy` is a script of `package.json` and is named in a row of the table

#### Scenario: The matrix row and its mirror

- **WHEN** the Verification Matrix of `AGENTS.md` and `constraints.yaml` `verification` are read
- **THEN** the matrix has a row for the production deployment whose command is `pnpm deploy:status` and whose evidence is the running tag and the health answer through Caddy
- **AND** `constraints.yaml` `verification.surfaces` has an entry for the production deployment whose `command` is `pnpm deploy:status`

#### Scenario: The gates accept the mirror

- **WHEN** `pnpm test:guardrails` and `pnpm anti-drift` run after the rows were added
- **THEN** both exit 0

### Requirement: The runbook is the one home for how to deploy

`docs/engineering/deployment.md` SHALL be the one home for how to deploy. It SHALL hold these sections:

- the preconditions on the server and on the development machine, Docker Engine with the compose plugin on the server among them, and the question whether the platform key belongs to a metered provider and, if so, whether its spending cap is set (`deployment-authorisation` "The spending cap stays a precondition for a metered platform key");
- the first deployment, step by step, including which platform AI keys to set for an intranet model and the owner registering the account named by `ADMIN_USERNAME`;
- an upgrade;
- going back to the previous image;
- restoring a dump, which the owner carries out by hand, described with native commands because no script performs it;
- trusting Caddy's root certificate on a client, starting from `pnpm deploy:ca`;
- that DMXAPI is not a production provider ("The production platform AI is an intranet endpoint");
- how the owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server, by reading the file there by hand, because stored user keys are unreadable without it;
- what to check when a step fails;
- what an agent may and may not do, as links to the homes of that rule (`deployment-authorisation` "Every place that states the production rule states the same rule"), not as a copy of it;
- `## Known Limitations`.

The runbook SHALL also:

- record the build path in use ("The build path is measured and the runbook records it");
- say that migrations are forward-only and that going back across one is a restore that loses newer data;
- say under `## Known Limitations` that there is no scheduled or off-site backup, so a disk failure loses everything since the last dump and the dumps with it, that every client must trust Caddy's root certificate once or click through a warning, and that each deployment's smoke walk leaves one account behind (`release-regression` "The smoke subset is walked on the intranet after the first deployment");
- name under `## Known Limitations` the two things unproven before the first deployment, the `ssh` transport against the real server and an event stream through Caddy with a real model, until that deployment's evidence replaces them: the closing task removes both items after the owner's acceptance (`release-regression` "The owner accepts the first deployment").

Every `pnpm` command the runbook names SHALL be a `package.json` script. The deployment section of `docs/engineering/database.md` SHALL point to the runbook. It SHALL no longer give `pnpm db:migrate && pnpm build && pnpm start` as the way to deploy, and SHALL no longer name a deployment platform's backup as the backup before a migration.

#### Scenario: The sections exist and the docs gate passes

- **WHEN** `docs/engineering/deployment.md` is read and `pnpm docs:check` runs
- **THEN** the document holds each section listed above, `## Known Limitations` among them, and `pnpm docs:check` exits 0

#### Scenario: Every command is a script

- **WHEN** every `pnpm <name>` the runbook names is looked up in `package.json`
- **THEN** each is a key of `scripts`

#### Scenario: The restore is native commands

- **WHEN** the runbook's section on restoring a dump is read
- **THEN** it gives the restore as native commands, `pg_restore` among them, names no `pnpm` script that performs it, and addresses the owner, who carries it out by hand

#### Scenario: Trusting the certificate starts from deploy:ca

- **WHEN** the runbook's section on trusting Caddy's root certificate is read
- **THEN** its first step is `pnpm deploy:ca <file>`, and it says how a client installs that file

#### Scenario: The agent rule is linked, not copied

- **WHEN** the runbook's section on what an agent may and may not do is read
- **THEN** it links to the homes of the rule and does not restate the rule's sentences

#### Scenario: The database page points to the runbook

- **WHEN** `docs/engineering/database.md` is read after the runbook landed
- **THEN** its deployment section links to `docs/engineering/deployment.md`
- **AND** a search of the page for `pnpm db:migrate && pnpm build && pnpm start` finds nothing, and so does a search for `部署平台的备份能力`

#### Scenario: The upgrade section is what the rehearsal follows

- **WHEN** the rehearsal's second deployment is run by following the runbook's upgrade section step by step
- **THEN** every step is in that section and the deployment ends with the health answer `ok`

#### Scenario: Known Limitations names the accepted risks

- **WHEN** `## Known Limitations` of the runbook is read
- **THEN** it says that there is no scheduled or off-site backup, that the certificate comes from Caddy's own CA and each client must trust it once, and that smoke accounts accumulate, one per deployment

#### Scenario: The two unproven things are named until the first deployment

- **WHEN** `## Known Limitations` of the runbook is read before the first deployment
- **THEN** it names the `ssh` transport against the real server and an event stream through Caddy with a real model as unproven

#### Scenario: The first deployment's evidence replaces them

- **WHEN** `## Known Limitations` of the runbook is read after the closing task
- **THEN** it no longer names either as unproven
