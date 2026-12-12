## Purpose

Run MindSprout on one amd64 server of the company intranet that has no internet access: an image, a three-service Compose stack served over HTTPS, a secrets file on the server, and the `deploy:*` scripts that build on the development machine, carry the images to the server, check the environment, dump, migrate, start and check health.

In this capability:

- a deployment is one tag brought to the configured target by the deploy scripts; `pnpm deploy:up` is the step that starts it there;
- the deployment directory is the directory on the target that holds the stack's files, `/opt/mindsprout` unless the target file says otherwise;
- the deploy scripts are the `deploy:*` scripts of `package.json`;
- the tag of a commit is the first 12 characters of its hash, and in a scenario tag `A` is the tag of commit `A`;
- the pinned images are the Postgres and Caddy images under the local tags of "Postgres and Caddy are the official images pinned by digest";
- the health request is the request that "deploy:up checks keys, dumps, migrates, starts and waits for health" defines.

Who may order a deployment, and what an agent may do in production, is `deployment-authorisation`. The regression checklist and its walks are `release-regression`.

## ADDED Requirements

### Requirement: The production stack is one Compose project of three services

The production stack SHALL be one Docker Compose project, defined by `deploy/compose.yaml` and run in the deployment directory, with exactly three services:

- `app`: the MindSprout image, running `next start` on port 3000, publishing no port;
- `db`: Postgres 16, publishing no port, its data in a named volume;
- `proxy`: Caddy, configured by `deploy/Caddyfile`, publishing ports 80 and 443 and no other, its data in a named volume.

`app` SHALL start only after `db` is healthy, and `proxy` SHALL start only after `app` is healthy. Every service SHALL restart unless stopped.

The one-off containers that `pnpm deploy:up` runs for the environment check and for the migration SHALL NOT be services of the compose file.

The compose file and the Caddyfile SHALL live in `deploy/` in the repository and SHALL reach the server only through the deploy scripts. The local `docker-compose.yml` SHALL NOT change.

#### Scenario: Only the proxy publishes ports

- **WHEN** `deploy/compose.yaml` is read
- **THEN** its services are exactly `app`, `db` and `proxy`
- **AND** `proxy` publishes ports 80 and 443 and no other, and `app` and `db` publish none

#### Scenario: The app and the database publish no port on the host

- **WHEN** the stack runs in the rehearsal ("The rehearsal proves the whole deployment locally")
- **THEN** Docker lists no host port for the `app` container and none for the `db` container
- **AND** the host ports of the project are 80 and 443, both of `proxy`, and no other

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

The `db` and `proxy` services SHALL run the official Postgres and Caddy images, each pinned by digest. The server cannot resolve a registry reference ("Images are built on the development machine and loaded on the server"), so `deploy/compose.yaml` SHALL name each image by a local tag that carries the digest:

- `db`: `mindsprout-postgres:sha256-<digest>`;
- `proxy`: `mindsprout-caddy:sha256-<digest>`.

`<digest>` is the 64 hexadecimal characters of the official image's digest. These two references SHALL be the one home of the pins. `pnpm deploy:build` SHALL read them, SHALL pull `postgres@sha256:<digest>` and `caddy@sha256:<digest>` from the official repositories for `linux/amd64`, and SHALL give each pulled image its local tag. It SHALL refuse a reference of another shape with one line and pull nothing. The Postgres image SHALL be of major version 16.

The stack SHALL add no package dependency to `package.json`.

#### Scenario: Both references carry a digest

- **WHEN** `deploy/compose.yaml` is read
- **THEN** the image reference of `db` is `mindsprout-postgres:sha256-` followed by 64 hexadecimal characters, and the image reference of `proxy` is `mindsprout-caddy:sha256-` followed by 64 hexadecimal characters

#### Scenario: A local tag names the official image of its digest

- **WHEN** `deploy/compose.yaml` names `mindsprout-postgres:sha256-<d>` and `mindsprout-caddy:sha256-<e>`, and `pnpm deploy:build` has run
- **THEN** the image `mindsprout-postgres:sha256-<d>` of the local daemon is the image pulled as `postgres@sha256:<d>`, for `linux/amd64`, and its Postgres major version is 16
- **AND** the image `mindsprout-caddy:sha256-<e>` is the image pulled as `caddy@sha256:<e>`, for `linux/amd64`

#### Scenario: A reference without a digest is refused

- **WHEN** the image reference of `db` in `deploy/compose.yaml` is `postgres:16` and `pnpm deploy:build` runs
- **THEN** the command exits non-zero with one line that names the reference, and pulls and tags nothing

### Requirement: The app image is linux/amd64 on Ubuntu 24.04

The app image SHALL be built from one `Dockerfile` at the repository root, for `linux/amd64` only, on Ubuntu 24.04. Node and pnpm in the image SHALL be the versions `.tool-versions` pins.

- The build stage SHALL install with the frozen lockfile and run `pnpm build`, except on the host-built path of "The build path is measured and the runbook records it".
- The runtime stage SHALL hold the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs`, the environment check and what `next start` needs. It SHALL hold no development dependency.
- The environment check SHALL be one command of the image that runs `loadEnv` of `src/shared/env.ts` on the container's environment, prints the name of each invalid field and no value, and exits non-zero when a field is invalid and 0 otherwise. The build stage SHALL compile it from `src/shared/env.ts` as that file is: the environment check SHALL change no file under `src/`, and the schema SHALL NOT be restated in another file. `pnpm deploy:up` runs it ("deploy:up refuses an invalid environment before it changes anything").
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

#### Scenario: The environment check accepts a valid environment

- **WHEN** the environment check runs with `NODE_ENV=production`, `LOG_LEVEL=info`, a `DATABASE_URL` and a `PROVIDER_KEY_ENCRYPTION_SECRET` in the formats of "deploy:secrets init generates values on the server and never replaces one", and the eight optional keys of `app` empty
- **THEN** it exits 0

#### Scenario: The environment check names the field and no value

- **WHEN** the environment check runs with `AI_PROVIDER=openai-compatible` and `OPENAI_API_KEY=made-up-value-4711`, and neither `OPENAI_BASE_URL` nor `AI_MODEL`
- **THEN** it exits non-zero and its output names `OPENAI_BASE_URL` and `AI_MODEL`
- **AND** `made-up-value-4711` is in no line of its output

#### Scenario: The check is built from the application's schema

- **WHEN** the `Dockerfile` is read and the commits of this change are compared with `main`
- **THEN** the environment check is compiled from `src/shared/env.ts` in the build stage, and `src/shared/env.ts` has no difference
- **AND** any difference under `src/` is confined to the comment of `src/instrumentation.ts` that task 1.4b rewrites (`deployment-authorisation` "The metrics deferral no longer waits for a deployment target")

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

The image task SHALL first build the image with `pnpm build` running under emulation of `linux/amd64` on the development machine, and SHALL measure how long that build takes. That is the emulated path.

When the emulated build fails or takes more than 30 minutes, the host-built path SHALL replace it. On that path `pnpm deploy:build` SHALL itself delete `.next`, run `pnpm build` on the host from the clean tree it has just checked ("deploy:build builds from a clean tree and tags with the commit"), and hand that `.next` to the image build, which copies it into an amd64 runtime stage, as "The build context excludes secrets and local state" defines. It SHALL NOT use a `.next` that it did not build in that run.

`pnpm deploy:build` SHALL implement one path, the one the measurement chose. The runbook SHALL record which of the two paths is in use and the measured time.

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

#### Scenario: A stale .next never reaches the image

- **WHEN** the host-built path is in use, `.next` holds the output of another commit with the file `.next/stale-marker`, the working tree is clean, and `pnpm deploy:build` runs
- **THEN** the command deletes `.next` and runs `pnpm build` before the image build receives `.next`
- **AND** the image holds no `stale-marker`

#### Scenario: The host-built image is still amd64

- **WHEN** an image built on the host-built path is inspected
- **THEN** its platform is `linux/amd64` and `pnpm native:installed` exits 0 in a container of it

### Requirement: Images are built on the development machine and loaded on the server

Every image the stack runs SHALL be built or pulled on the development machine for `linux/amd64`, written with `docker save`, sent to the server over SSH and loaded there with `docker load`. No deployment step SHALL need internet access on the server, and no step on the server SHALL pull an image from a registry.

The server SHALL never need to resolve a registry reference or a digest reference. `docker load` restores a tag in every image store but a digest reference only in some, so:

- every service of `deploy/compose.yaml` SHALL name its image by a local tag: `mindsprout-app:<tag>` and the two pinned images;
- every service SHALL have `pull_policy: never`;
- after loading, `pnpm deploy:ship` SHALL check that the target's daemon lists the three tags ("deploy:ship carries the images and the stack files to the server");
- `pnpm deploy:up` SHALL check the three tags again before any other step changes the server, and SHALL refuse when one is absent.

Docker Engine with the compose plugin on the server, usable by the SSH user without `sudo`, SHALL be a precondition that `pnpm deploy:preflight` checks. No script SHALL install, upgrade or configure Docker.

The rehearsal loads the images into the daemon that built them. Loading into a daemon that never pulled them stays unproven until the first deployment ("The rehearsal proves the whole deployment locally").

#### Scenario: A deployment on a server without internet access

- **WHEN** the three images were loaded by `pnpm deploy:ship` and `pnpm deploy:up` runs on a server that reaches no registry
- **THEN** the stack starts from the loaded images

#### Scenario: No service can pull

- **WHEN** `deploy/compose.yaml` is read
- **THEN** each of the three services has `pull_policy: never`
- **AND** no image reference holds a registry host or `@sha256:`

#### Scenario: A missing pinned image is refused, not pulled

- **WHEN** `pnpm deploy:up` runs and the target's daemon holds no image under the local tag of the pinned Caddy image
- **THEN** the command exits non-zero with one line that names that tag
- **AND** no image was pulled, no dump was written, no migration ran and no container was started or replaced

#### Scenario: No script installs Docker

- **WHEN** the files under `scripts/deploy/` are searched for a command that installs a package or downloads an installer
- **THEN** nothing is found

### Requirement: Caddy serves HTTPS with its internal CA

The `proxy` service SHALL serve the site address of the target file with `tls internal`: Caddy's own local CA signs the certificate. It SHALL proxy to `app:3000` and SHALL add nothing the app reads.

The site address SHALL reach Caddy as a variable. `deploy/Caddyfile` is one committed file and SHALL NOT be rendered or edited for a target:

- `deploy/Caddyfile` SHALL take its site address from the placeholder `{$SITE_ADDRESS}` and SHALL hold no site address of its own: beside its upstream `app:3000` it names no host and no IP address;
- `deploy/compose.yaml` SHALL give `proxy` the variable `SITE_ADDRESS` from a Compose variable of the same name;
- every step of a deploy script that runs `docker compose` on the target SHALL set that variable to `DEPLOY_SITE_ADDRESS` of the target file ("The target file names the server and holds no secret"). A `SITE_ADDRESS` of the shell that called the script is not used: the step's environment is cleared first ("One secrets file on the server holds the production environment").

The site address is not a secret. It SHALL NOT be a key of the secrets file.

- A request on port 80 SHALL be redirected to HTTPS on port 443.
- No response SHALL carry a `Strict-Transport-Security` header.
- The Caddyfile SHALL always set the site address as the default SNI. A client that connects by IP address sends no server name; for a name the setting changes nothing.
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

- **WHEN** Caddy's own validation runs on `deploy/Caddyfile` with `SITE_ADDRESS=10.0.0.5`
- **THEN** it accepts the file, and the configuration it adapts has `10.0.0.5` as the site's host and as the default SNI

#### Scenario: A name as the site address

- **WHEN** Caddy's own validation runs on `deploy/Caddyfile` with `SITE_ADDRESS=mindsprout.corp.example`
- **THEN** it accepts the file, and the configuration it adapts has `mindsprout.corp.example` as the site's host

#### Scenario: The Caddyfile holds no address

- **WHEN** `deploy/Caddyfile` is read
- **THEN** its site address is `{$SITE_ADDRESS}`, and beside its upstream `app:3000` it names no host and no IP address

#### Scenario: The address comes from the target file

- **WHEN** the target file holds `DEPLOY_SITE_ADDRESS=mindsprout.corp.example` and `pnpm deploy:up` runs
- **THEN** every `docker compose` command it runs on the target has `SITE_ADDRESS=mindsprout.corp.example` in its environment
- **AND** `pnpm deploy:secrets list` names no key that holds the site address

#### Scenario: The certificate names the target's site address

- **WHEN** the rehearsal's target file holds `DEPLOY_SITE_ADDRESS=localhost` and the stack is deployed
- **THEN** the certificate served at `https://localhost` names `localhost` and chains to Caddy's root certificate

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

The one-off container SHALL be started on the stack's network and SHALL NOT be a service of the compose file. Its environment SHALL hold `MIGRATION_DATABASE_URL` and no other key of the secrets file, and that value SHALL NOT appear in an argument list.

A statement in a committed file under `db/migrations` that this step applies is a forward migration, whatever it holds, a `drop` or a `truncate` included (`0004_drop_ai_usage.sql` drops a table). It is not one of the operations of "Destructive database operations are not deployment steps". The step SHALL apply the files of the image's `db/migrations` and nothing else, and it runs after the dump of "A dump precedes every migration"; the first deployment has no dump because its database is empty.

When a migration fails, the deployment SHALL stop: the new `app` SHALL NOT start and the running version SHALL keep running.

#### Scenario: The first deployment migrates, then starts

- **WHEN** `pnpm deploy:up` runs against an empty database
- **THEN** every migration under `db/migrations` is recorded in `schema_migrations` before the `app` container starts

#### Scenario: A committed migration that drops a table is applied

- **WHEN** the first `pnpm deploy:up` has finished against an empty database
- **THEN** `schema_migrations` holds `0004_drop_ai_usage.sql`, and the database holds no table `ai_usage`

#### Scenario: The migration container holds only its URL

- **WHEN** the migration step of `pnpm deploy:up` starts its one-off container
- **THEN** the container is given `MIGRATION_DATABASE_URL` and no other key of the secrets file
- **AND** the value is in no argument list of a process the script starts

#### Scenario: A failed migration stops the deployment

- **WHEN** the migration step fails while tag `A` is running and tag `B` is being deployed
- **THEN** `pnpm deploy:up` exits non-zero with one line naming the migration step
- **AND** no `app` container of tag `B` was started, and tag `A` is still running
- **AND** the dump written before the migration is still in `backups/`

### Requirement: Destructive database operations are not deployment steps

No `deploy:*` command SHALL restore a dump, drop or truncate a database object, or roll a migration back. Applying the committed files of `db/migrations` in the migration step is none of these ("Migrations run in a one-off container before the new app starts"): this requirement is about what the deploy scripts and the stack files do themselves. The runbook SHALL describe the restore as a procedure the owner carries out by hand. That no agent runs one of these operations, whatever the order, is `deployment-authorisation` "Destructive database operations stay forbidden to agents".

#### Scenario: No script restores, drops, truncates or rolls back

- **WHEN** the files under `scripts/deploy/` and `deploy/` are searched for `pg_restore`, a `drop` or `truncate` statement, or a step that removes a row of `schema_migrations`
- **THEN** nothing is found
- **AND** `db/migrations` is not part of the search: its files are forward migrations

#### Scenario: The restore is in the runbook, not in a script

- **WHEN** `package.json` is read
- **THEN** it holds no `deploy:*` script other than `deploy:preflight`, `deploy:secrets`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:ca` and `deploy:status`
- **AND** `docs/engineering/deployment.md` holds a section on restoring a dump

### Requirement: One secrets file on the server holds the production environment

The production secrets SHALL live in one file on the server, `secrets.env` in the deployment directory, with mode 600. It SHALL hold these keys and no other:

- written by `pnpm deploy:secrets init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` with the value `production`, and `LOG_LEVEL` with the value `info`;
- written by `pnpm deploy:secrets set`: `ADMIN_USERNAME` (`account-auth` "The administrator is the account named by ADMIN_USERNAME"), `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS` and `LOG_LEVEL`.

A `pnpm deploy:secrets` command that names another key SHALL be refused ("deploy:secrets set sends one value on standard input").

No service SHALL read the file whole. `deploy/compose.yaml` SHALL list each service's variables under `environment:`, filled from the file, which the deploy scripts name to Compose with `--env-file`; no service SHALL have an `env_file`. Each container SHALL hold these keys of the file and no other:

| Container                       | Keys of the file in its environment                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `db`                            | `POSTGRES_PASSWORD`                                                                                             |
| `app`                           | `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the nine keys `pnpm deploy:secrets set` writes |
| the one-off migration container | `MIGRATION_DATABASE_URL`                                                                                        |
| `proxy`                         | none                                                                                                            |

`APP_DB_PASSWORD` SHALL be in no container's environment: the role-login step passes it on standard input ("The owner role migrates and mindsprout_app serves"). Four of the keys of `app` are always in the file, because `init` writes them: `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and `LOG_LEVEL`. The other eight are optional: one that the file lacks SHALL reach `app` empty or not at all, and `src/shared/env.ts` reads an empty value of an optional key as unset.

Every value in the file SHALL be single-quoted, so that neither Compose nor a shell expands a `$` in it or cuts it at a `#`.

The file SHALL be the only source of a key. Compose fills a variable from the environment of the process that runs it before it looks in the file named with `--env-file`. So every `docker` command that a deploy script runs on the target SHALL be started with a cleared environment, `docker compose` and the commands that start the two one-off containers included. That environment SHALL hold these variables and no other:

- `PATH`, `HOME` and the variables whose names begin `DOCKER_`, with the values they have where the command runs;
- what the step sets itself: `SITE_ADDRESS` from the target file ("Caddy serves HTTPS with its internal CA"), the tag being deployed, and, for a command that starts a one-off container, the keys the table above gives that container, which the step reads from the secrets file on the target.

The step SHALL assign such a key inside the cleared shell on the target. Its value SHALL NOT be an argument of the command that clears the environment, of `ssh` or of any other process ("Migrations run in a one-off container before the new app starts").

The environment SHALL be cleared where the command runs. With the `ssh` transport that is on the server, so a variable that a login profile exports there is dropped. With the `local` transport it is in the step that the transport runs, so a variable of the shell that called the script is dropped. A variable of either origin SHALL neither replace a key of the file nor fill one that the file lacks.

This rule covers the commands on the target. `pnpm deploy:build` builds and pulls on the development machine and starts no container of the stack.

The file SHALL be written only by `pnpm deploy:secrets`. It SHALL NOT be committed, and no script SHALL copy it off the server ("deploy:secrets list prints names only and no script discloses a value").

#### Scenario: Path and mode

- **WHEN** `pnpm deploy:secrets init` has run for a target whose deployment directory is `/opt/mindsprout`
- **THEN** `/opt/mindsprout/secrets.env` exists with mode 600

#### Scenario: Each service lists only its own keys

- **WHEN** `deploy/compose.yaml` is read
- **THEN** no service has an `env_file`, and `deploy/compose.yaml` itself holds no value of a secret key
- **AND** the `environment:` of `db` names `POSTGRES_PASSWORD` and no other key of the file
- **AND** the `environment:` of `app` names `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the nine keys `set` writes, and names none of `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`
- **AND** the `environment:` of `proxy` names no key of the file

#### Scenario: The app container holds no credential of the owner role

- **WHEN** the rehearsal's stack is up and the names of the variables in the running `app` container's environment are listed
- **THEN** `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` are not among them

#### Scenario: The proxy holds no key of the file

- **WHEN** the rehearsal's stack is up and the names of the variables in the running `proxy` container's environment are listed
- **THEN** none of the fifteen keys of the secrets file is among them, and `SITE_ADDRESS` is

#### Scenario: A value with special characters reaches the app unchanged

- **WHEN** `pnpm deploy:secrets set OPENAI_API_KEY` wrote the value `made-up$value#4711` and the rehearsal's stack is deployed
- **THEN** a comparison run inside the `app` container finds that its `OPENAI_API_KEY` is exactly `made-up$value#4711`

#### Scenario: A variable of the calling shell reaches no docker command

- **WHEN** a script test runs `pnpm deploy:up` with the `local` transport from a shell that exports `OPENAI_API_KEY=made-up-shell-4711` and `DATABASE_URL=made-up-shell-4712`, the secrets file holds other values for both keys, and `docker` is a stub that records the environment and the arguments of each call
- **THEN** neither `made-up-shell-4711` nor `made-up-shell-4712` is in the environment or in the argument list of any `docker` call
- **AND** the environment of each call holds `PATH`, `HOME`, the variables whose names begin `DOCKER_` and what the step set itself, and no other variable

#### Scenario: The environment check receives the file's values, not the shell's

- **WHEN** the same script test runs, and the stub fills the variables of the environment check's container as Compose does, from its own environment first and then from the file named with `--env-file`
- **THEN** the environment check, built on the development machine the way the image builds it, receives the `DATABASE_URL` and the `OPENAI_API_KEY` of the secrets file

#### Scenario: A variable of the shell does not fill a key the file lacks

- **WHEN** the secrets file holds no `AI_PROVIDER`, the shell that runs `pnpm deploy:up` exports `AI_PROVIDER=openai-compatible`, and the same stub is in place
- **THEN** the environment check receives no `AI_PROVIDER`, or an empty one, and `pnpm deploy:up` prints its note for a missing `AI_PROVIDER`

#### Scenario: The rehearsal's shell does not replace a key of the file

- **WHEN** the shell that runs the rehearsal's `pnpm deploy:up` exports `OPENAI_API_KEY=made-up-shell-4711`, and the secrets file holds `OPENAI_API_KEY` with the value `made-up$value#4711`
- **THEN** the `OPENAI_API_KEY` of the running `app` container is exactly `made-up$value#4711`

#### Scenario: A login profile on the server reaches no docker command

- **WHEN** a script test runs a step that holds a `docker` command with the `ssh` transport, and `ssh` is a stub that records the command it is asked to run on the server
- **THEN** in the recorded command the environment is cleared on the server, before `docker` starts there: the clearing is part of what the server runs and is not applied on the development machine only
- **AND** the recorded command holds no value of the secrets file

#### Scenario: The file holds no key outside the list

- **WHEN** `pnpm deploy:secrets init` has run and `pnpm deploy:secrets set` has run for each key of its list
- **THEN** `pnpm deploy:secrets list` prints the fifteen key names of the two lists above and no other

### Requirement: deploy:secrets init generates values on the server and never replaces one

`pnpm deploy:secrets init` SHALL create the secrets file with mode 600 and SHALL write its seven keys:

- it SHALL generate `PROVIDER_KEY_ENCRYPTION_SECRET` on the server: 32 bytes from the server's random source, written as padded standard base64, 44 characters, the form `src/shared/env.ts` requires;
- it SHALL generate `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` on the server: 32 random bytes each, written as 64 lowercase hexadecimal characters, which need no escaping in a URL or in the file;
- it SHALL write, on the server as well, `DATABASE_URL` as `postgres://mindsprout_app:<APP_DB_PASSWORD>@db:5432/mindsprout` and `MIGRATION_DATABASE_URL` as `postgres://mindsprout:<POSTGRES_PASSWORD>@db:5432/mindsprout`;
- it SHALL write `NODE_ENV` with the value `production` and `LOG_LEVEL` with the value `info`.

The owner role and the database are both named `mindsprout`. `deploy/compose.yaml` SHALL give `db` those two names, which are not secrets.

`init` SHALL create the deployment directory, with mode 700, when it is absent.

No script SHALL send a generated value off the server, and none SHALL appear in the command's output.

`init` SHALL never replace a value that exists. No script SHALL rotate a generated value: `pnpm deploy:secrets` SHALL have the subcommands `init`, `set` and `list` and no other. A generated value therefore cannot be repaired by a script, so `pnpm test:deploy` SHALL prove the formats above ("Script tests prove the deploy scripts without Docker").

#### Scenario: A first init

- **WHEN** `pnpm deploy:secrets init` runs for a deployment directory that holds no secrets file
- **THEN** the file exists with mode 600 and `pnpm deploy:secrets list` prints exactly `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and `LOG_LEVEL`
- **AND** the output of `init` holds no value of the file

#### Scenario: The generated values have their formats

- **WHEN** a script test runs `init` for its own temporary deployment directory and reads the file it wrote
- **THEN** `PROVIDER_KEY_ENCRYPTION_SECRET` is 44 characters of padded standard base64 that decode to 32 bytes
- **AND** `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` are 64 lowercase hexadecimal characters each and differ from one another
- **AND** `DATABASE_URL` is `postgres://mindsprout_app:<APP_DB_PASSWORD>@db:5432/mindsprout` and `MIGRATION_DATABASE_URL` is `postgres://mindsprout:<POSTGRES_PASSWORD>@db:5432/mindsprout`, each with the password of that file

#### Scenario: The generated file is a valid environment for the app

- **WHEN** the keys that `app` receives are taken from a file `init` has just generated and given to `loadEnv` of `src/shared/env.ts`
- **THEN** `loadEnv` accepts them

#### Scenario: init creates the deployment directory

- **WHEN** `pnpm deploy:secrets init` runs with the `local` transport and the deployment directory `/tmp/ms-target`, which does not exist
- **THEN** `/tmp/ms-target` exists with mode 700 and holds `secrets.env`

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

`pnpm deploy:secrets set <KEY>` SHALL write only to a secrets file that exists. When the deployment directory holds no secrets file, or does not exist, it SHALL refuse with one line that names `pnpm deploy:secrets init` and a non-zero exit, before it reads or asks for a value. It SHALL create neither the file nor the deployment directory: `init` creates both ("deploy:secrets init generates values on the server and never replaces one").

`pnpm deploy:secrets set <KEY>` SHALL take the value from the local environment variable named `DEPLOY_SECRET_<KEY>` when it is set and not empty, and otherwise from a prompt without echo. It SHALL NOT read a variable under the key's bare name: names such as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `AI_PROVIDER` are read by the agent's own tools and by the repository's local commands, and a value exported under them would change those. When there is no such value and standard input is not a terminal, it SHALL refuse with one line that names the key and a non-zero exit, and SHALL leave the file unchanged.

It SHALL send the value to the target on standard input and write it to the secrets file under `<KEY>`, single-quoted, leaving every other key as it was. The value SHALL never be an argument of any process, SHALL never be logged and SHALL never be echoed.

`set` SHALL refuse a value it cannot write literally, with one line that names the key and not the value, a non-zero exit and an unchanged file: an empty value, and a value that holds a single quote or a line break.

In a deployment the owner's values SHALL reach `set` in one of these two ways and in no other:

- the owner exports each value as `DEPLOY_SECRET_<KEY>` in the shell that starts the agent's session, before the session starts; the agent then runs `pnpm deploy:secrets set <KEY>`, a command line that names the key and holds no value;
- the owner runs `pnpm deploy:secrets set <KEY>` in a terminal of their own and types the value at the prompt; the agent confirms the key with `pnpm deploy:secrets list`.

The second way works only once the secrets file exists. In the first deployment `init` runs in the agent's session, so the owner's own `set` calls come during that session, after `init`, and the agent waits for the owner's tick before it confirms with `list` (`release-regression` "The first deployment is the runbook's steps in one session").

That an agent writes no value into a command and asks for none in the conversation is `deployment-authorisation` "The production secrets file is written only through `pnpm deploy:secrets` and never read by an agent". The runbook's first-deployment section SHALL describe both ways ("The runbook is the one home for how to deploy").

`set` SHALL write only the nine keys that "One secrets file on the server holds the production environment" lists for it. Every other `<KEY>` SHALL be refused with one line and a non-zero exit, and the file SHALL stay unchanged:

- a key outside the closed list;
- each of the five keys that hold a generated value: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`;
- `NODE_ENV`, which only `init` writes.

#### Scenario: set before init is refused and creates nothing

- **WHEN** `DEPLOY_SECRET_AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs with the `local` transport and the deployment directory `/tmp/ms-target`, which does not exist
- **THEN** the command exits non-zero with one line that names `pnpm deploy:secrets init`, and `made-up-value-4711` is in no output
- **AND** `/tmp/ms-target` still does not exist

#### Scenario: set in a terminal before init asks for no value

- **WHEN** the deployment directory exists and holds no `secrets.env`, and `pnpm deploy:secrets set AI_MODEL` runs in a terminal with no `DEPLOY_SECRET_AI_MODEL` in the environment
- **THEN** the command exits non-zero with one line that names `pnpm deploy:secrets init`, shows no prompt and creates no `secrets.env`

#### Scenario: init, then set

- **WHEN** `pnpm deploy:secrets init` has run and `pnpm deploy:secrets set AI_MODEL` then runs in a terminal of the owner's own with the value `made-up-value-4711` typed at the prompt
- **THEN** the secrets file holds `AI_MODEL` with that value beside the seven keys `init` wrote, and `pnpm deploy:secrets list` names `AI_MODEL`

#### Scenario: A value from the environment

- **WHEN** the secrets file exists and `DEPLOY_SECRET_AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs
- **THEN** the secrets file holds `AI_MODEL` with the value `made-up-value-4711`, its mode is 600 and every other key is unchanged
- **AND** `made-up-value-4711` is in no line of standard output or standard error
- **AND** `made-up-value-4711` is in no argument list of a process the script starts

#### Scenario: A value from the prompt

- **WHEN** `pnpm deploy:secrets set AI_MODEL` runs with no `DEPLOY_SECRET_AI_MODEL` in the environment and the value `made-up-value-4711` is typed at the prompt
- **THEN** the typed characters are not echoed, and the secrets file holds `AI_MODEL` with that value

#### Scenario: The environment wins over the prompt

- **WHEN** `DEPLOY_SECRET_AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs in a terminal
- **THEN** no prompt is shown, and the secrets file holds `AI_MODEL` with the value `made-up-value-4711`

#### Scenario: Neither a variable nor a terminal

- **WHEN** `pnpm deploy:secrets set AI_MODEL` runs with no `DEPLOY_SECRET_AI_MODEL` in the environment and a standard input that is not a terminal
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, and the secrets file is unchanged

#### Scenario: An empty variable counts as absent

- **WHEN** `DEPLOY_SECRET_AI_MODEL= pnpm deploy:secrets set AI_MODEL` runs with a standard input that is not a terminal
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, and the secrets file is unchanged

#### Scenario: An empty value at the prompt is refused

- **WHEN** `pnpm deploy:secrets set AI_MODEL` runs in a terminal with no `DEPLOY_SECRET_AI_MODEL` in the environment and nothing is typed before the line ends
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, and the secrets file is unchanged

#### Scenario: A value that cannot be written literally is refused

- **WHEN** `pnpm deploy:secrets set AI_MODEL` runs with the value `made-up'value-4711` in `DEPLOY_SECRET_AI_MODEL`
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, the output does not hold `made-up'value-4711`, and the secrets file is unchanged

#### Scenario: A dollar sign and a hash are written literally

- **WHEN** `pnpm deploy:secrets set OPENAI_API_KEY` runs with the value `made-up$value#4711` in `DEPLOY_SECRET_OPENAI_API_KEY`
- **THEN** the secrets file holds the line `OPENAI_API_KEY='made-up$value#4711'`

#### Scenario: The agent's command names the key only

- **WHEN** the owner exported `DEPLOY_SECRET_OPENAI_API_KEY` in the shell that started the agent's session, and the agent runs `pnpm deploy:secrets set OPENAI_API_KEY`
- **THEN** the command line holds the key name and no value, and `pnpm deploy:secrets list` names `OPENAI_API_KEY` afterwards
- **AND** the export put no variable named `OPENAI_API_KEY` into that session's environment

#### Scenario: A variable under the key's bare name is not read

- **WHEN** `AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs with no `DEPLOY_SECRET_AI_MODEL` in the environment and a standard input that is not a terminal
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, and the secrets file is unchanged

#### Scenario: Over SSH the value travels on standard input

- **WHEN** the target's `DEPLOY_SSH` is `ops@10.0.0.5` and `DEPLOY_SECRET_AI_MODEL=made-up-value-4711 pnpm deploy:secrets set AI_MODEL` runs
- **THEN** the arguments of the `ssh` process do not hold `made-up-value-4711`

#### Scenario: An unknown key is refused

- **WHEN** `DEPLOY_SECRET_NOT_A_KEY=made-up-value-4711 pnpm deploy:secrets set NOT_A_KEY` runs
- **THEN** the command exits non-zero with one line naming `NOT_A_KEY`, the output does not hold `made-up-value-4711`, and the secrets file is unchanged

#### Scenario: A generated key is refused

- **WHEN** `pnpm deploy:secrets set` runs for each of `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`, each with the value `made-up-value-4711` in its `DEPLOY_SECRET_` variable
- **THEN** each run exits non-zero with one line naming the key, the output does not hold `made-up-value-4711`, and the secrets file is unchanged

#### Scenario: NODE_ENV is not set by hand

- **WHEN** `DEPLOY_SECRET_NODE_ENV=development pnpm deploy:secrets set NODE_ENV` runs
- **THEN** the command exits non-zero with one line naming `NODE_ENV`, and the secrets file still holds `NODE_ENV` with the value `production`

#### Scenario: The log level can be changed

- **WHEN** `init` wrote `LOG_LEVEL` with the value `info` and `DEPLOY_SECRET_LOG_LEVEL=warn pnpm deploy:secrets set LOG_LEVEL` runs
- **THEN** the secrets file holds `LOG_LEVEL` with the value `warn`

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
- `DEPLOY_SITE_ADDRESS`: the site address, an IP address of the server or a name that resolves to it. It is the address Caddy serves ("Caddy serves HTTPS with its internal CA") and the address of the health request;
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

A `docker` command of a server-side step SHALL start with a cleared environment, cleared on the side where the command runs ("One secrets file on the server holds the production environment").

The scripts SHALL do nothing on a host other than the configured target. The health request is not a server-side step: the development machine sends it to the target's site address. The scripts SHALL be shell scripts under `scripts/deploy/`, each reachable through a `package.json` script.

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
3. Docker: Docker Engine is installed and its daemon answers the SSH user without `sudo`;
4. Compose: the compose plugin is installed;
5. directory: the deployment directory exists and the SSH user can write to it, or it does not exist and that user can create it under its nearest existing ancestor;
6. disk: the file system that holds the deployment directory, or its nearest existing ancestor while the directory does not exist, has at least 10 GB free;
7. ports: ports 80 and 443 are free or held by this stack;
8. site address: `DEPLOY_SITE_ADDRESS` is an IP address, or a name the development machine resolves.

The SSH and architecture checks SHALL apply to the `ssh` transport only. With the `local` transport both SHALL be skipped: where the host is not amd64 the stack runs under emulation.

A failed check SHALL end the command with one line that names the check and a non-zero exit. When every check passes the command SHALL exit 0. The command SHALL change nothing on the server: it SHALL NOT create the deployment directory, which `pnpm deploy:secrets init` and `pnpm deploy:ship` create when it is absent.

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

#### Scenario: Docker needs sudo

- **WHEN** the SSH user can reach the Docker daemon only with `sudo`
- **THEN** the command exits non-zero with one line naming the Docker check

#### Scenario: A deployment directory that does not exist yet

- **WHEN** `/opt/mindsprout` does not exist, the SSH user can create a directory under `/opt`, and the file system of `/opt` has 40 GB free
- **THEN** the directory check and the disk check pass, and `/opt/mindsprout` still does not exist after the command

#### Scenario: A deployment directory that cannot be created

- **WHEN** `/opt/mindsprout` does not exist and the SSH user cannot write to `/opt`
- **THEN** the command exits non-zero with one line naming the directory check

#### Scenario: A deployment directory that cannot be written

- **WHEN** `/opt/mindsprout` exists and the SSH user cannot write to it
- **THEN** the command exits non-zero with one line naming the directory check

#### Scenario: A site name that does not resolve

- **WHEN** `DEPLOY_SITE_ADDRESS` is `mindsprout.corp.example` and the development machine cannot resolve it
- **THEN** the command exits non-zero with one line naming the site address check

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
- **AND** the Docker, Compose, directory, disk, port and site address checks still run

### Requirement: deploy:build builds from a clean tree and tags with the commit

`pnpm deploy:build` SHALL build the app image for `linux/amd64` as `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. It SHALL pull the Postgres and Caddy images that `deploy/compose.yaml` pins, for `linux/amd64`, and give each its local tag ("Postgres and Caddy are the official images pinned by digest"). On the host-built path it SHALL build `.next` itself ("The build path is measured and the runbook records it").

It SHALL refuse a working tree for which `git status --porcelain` prints anything, that is a modified tracked file or an untracked file that is not ignored: one line, a non-zero exit, and no image built or tagged.

#### Scenario: A clean tree

- **WHEN** the working tree is clean at commit `0123456789abcdef0123456789abcdef01234567` and `pnpm deploy:build` runs
- **THEN** the local daemon holds the image `mindsprout-app:0123456789ab`, for `linux/amd64`
- **AND** it holds the pinned Postgres and Caddy images for `linux/amd64`, each under its local tag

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

`pnpm deploy:ship` SHALL send to the deployment directory the app image that was built, the pinned Postgres and Caddy images, `deploy/compose.yaml` and `deploy/Caddyfile`, by the route of "Images are built on the development machine and loaded on the server", and SHALL load the images on the server. It SHALL create the deployment directory, with mode 700, when it is absent. It SHALL send `deploy/Caddyfile` as it is: the site address is not written into it ("Caddy serves HTTPS with its internal CA").

After loading, it SHALL check that the target's daemon lists `mindsprout-app:<tag>` and the two pinned images under their local tags. A missing tag SHALL end the command with one line that names it and a non-zero exit.

A deployment SHALL keep the previous app image on the server, so that the previous tag can be started again.

#### Scenario: The stack files arrive

- **WHEN** `pnpm deploy:ship` runs with the `local` transport and the deployment directory `/tmp/ms-target`
- **THEN** `/tmp/ms-target` holds `compose.yaml` and `Caddyfile` with the contents of `deploy/compose.yaml` and `deploy/Caddyfile`

#### Scenario: The images load under their tags

- **WHEN** `pnpm deploy:ship` has run in the rehearsal after a build of commit `A`
- **THEN** the target's daemon lists `mindsprout-app` with tag `A` and the pinned Postgres and Caddy images under their local tags

#### Scenario: A tag missing after the load

- **WHEN** the load step has ended and the target's daemon does not list the local tag of the pinned Postgres image
- **THEN** the command exits non-zero with one line that names that tag

#### Scenario: A failed transfer

- **WHEN** the transfer to the target fails
- **THEN** the command exits non-zero with one line naming the transfer

#### Scenario: The previous app image stays

- **WHEN** the server runs tag `A` and tag `B` is shipped and deployed
- **THEN** the server's daemon still lists `mindsprout-app` with tag `A`

### Requirement: deploy:up checks keys, dumps, migrates, starts and waits for health

`pnpm deploy:up` SHALL deploy the tag of the development machine's current commit, or the tag given with `--tag <tag>`. The image `mindsprout-app:<tag>` SHALL already be on the server: a tag whose image is not there SHALL be refused with one line that names the tag, and no image SHALL be pulled.

It SHALL run these steps in this order:

1. key check: every required key is present in the secrets file, by name and without reading a value out;
2. image check: `mindsprout-app:<tag>` and the two pinned images are on the target ("Images are built on the development machine and loaded on the server");
3. environment check ("deploy:up refuses an invalid environment before it changes anything");
4. start `db` and wait for it;
5. schema check ("Going back is starting the previous image");
6. dump ("A dump precedes every migration");
7. migrate ("Migrations run in a one-off container before the new app starts");
8. set the app role's login ("The owner role migrates and mindsprout_app serves");
9. start `app` and `proxy` with the app image of the tag being deployed;
10. wait up to 120 s until the health request answers with the status `ok`.

Steps 1 to 3 SHALL change nothing on the target: when one of them fails, no service of the stack is started or replaced, no dump is written and no migration runs. The one-off container of step 3 is removed when its check ends.

The health request is the same in `pnpm deploy:up` and in `pnpm deploy:status`:

- the development machine SHALL request `https://<site address>/api/healthz` and SHALL resolve the site address itself; the request passes through Caddy;
- the request SHALL verify the served certificate against Caddy's root certificate, which the command reads from the target through the transport for that request, the read `pnpm deploy:ca` performs ("Caddy serves HTTPS with its internal CA");
- it SHALL NOT skip verification, SHALL NOT need an earlier `pnpm deploy:ca` and SHALL change no trust store;
- it SHALL need no tool on the server beyond Docker; the development machine needs `curl`;
- a certificate that does not verify SHALL count as no answer.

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
- **THEN** it passes the key, image and environment checks, starts `db`, migrates, sets the app role's login, starts `app` and `proxy` and exits 0 after `https://localhost/api/healthz` answered with the status `ok`

#### Scenario: The health request needs no earlier deploy:ca

- **WHEN** the first `pnpm deploy:up` of the rehearsal runs and `pnpm deploy:ca` has never run
- **THEN** it exits 0 after a health request whose certificate verified against the root certificate read from the target
- **AND** no trust store of the development machine was changed

#### Scenario: A certificate that does not verify is no answer

- **WHEN** `app` and `proxy` were started and, for 120 s, the certificate served at the site address does not verify against the root certificate read from the target
- **THEN** the command exits non-zero with one line naming the health check

#### Scenario: The health request starts on the development machine

- **WHEN** the target's `DEPLOY_SSH` is `ops@10.0.0.5`, its `DEPLOY_SITE_ADDRESS` is `mindsprout.corp.example`, and `pnpm deploy:status` runs
- **THEN** the request to `https://mindsprout.corp.example/api/healthz` is sent by a process of the development machine, and no `ssh` process carries it
- **AND** the only thing read from the target for it is Caddy's root certificate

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

### Requirement: deploy:up refuses an invalid environment before it changes anything

`/api/healthz` only pings the database: with an environment that the app rejects on its first account or AI request, health still answers `ok`. So before `pnpm deploy:up` starts or replaces a container, it SHALL run the environment check of the image being deployed ("The app image is linux/amd64 on Ubuntu 24.04") in a one-off container that is given the `app` service's environment, as `deploy/compose.yaml` and the secrets file define it. The command that starts that container runs with a cleared environment, like every `docker` command on the target ("One secrets file on the server holds the production environment"): the check sees the file's values, and never a variable of the shell that called the script.

When the check names a field, the command SHALL stop with one line that names the environment check and each invalid field, and no value, and SHALL exit non-zero. No dump SHALL be written, no migration SHALL run and no service of the stack SHALL be started or replaced; the running version SHALL keep running. The one-off container itself SHALL be removed when the check ends.

#### Scenario: An incomplete provider is refused before anything changes

- **WHEN** the secrets file holds the seven required keys, `AI_PROVIDER` with the value `openai-compatible` and `OPENAI_API_KEY`, and neither `OPENAI_BASE_URL` nor `AI_MODEL`, tag `A` is running, and `pnpm deploy:up` deploys tag `B`
- **THEN** the command exits non-zero with one line naming the environment check, `OPENAI_BASE_URL` and `AI_MODEL`
- **AND** no dump was written, no migration ran, no service of the stack was started or replaced, and tag `A` is still running

#### Scenario: A malformed encryption secret is refused

- **WHEN** the secrets file holds `PROVIDER_KEY_ENCRYPTION_SECRET` with the value `made-up-value-4711`, which is not the base64 of 32 bytes, and `pnpm deploy:up` runs
- **THEN** the command exits non-zero with one line naming `PROVIDER_KEY_ENCRYPTION_SECRET`, and `made-up-value-4711` is in no output

#### Scenario: A generated file passes

- **WHEN** the secrets file is what `pnpm deploy:secrets init` generated, with no other key set, and `pnpm deploy:up` runs
- **THEN** the environment check passes and the command goes on to start `db`

#### Scenario: The check sees what the app will see

- **WHEN** the one-off container of the environment check is started
- **THEN** its environment is the `app` service's: it holds `DATABASE_URL` and does not hold `MIGRATION_DATABASE_URL`
- **AND** its `DATABASE_URL` is the secrets file's, also when the shell that called the script exports another `DATABASE_URL`

### Requirement: Going back is starting the previous image

`pnpm deploy:up --tag <previous>` SHALL run the same steps with the previous app image. It SHALL roll no migration back and SHALL restore no dump.

An image SHALL NOT be started against a schema newer than its own. In its schema check, after `db` is up and before the dump, `pnpm deploy:up` SHALL compare the names in `schema_migrations` with the files of `db/migrations` in the image being deployed. When the table holds a name that the image lacks, the command SHALL refuse:

- one line that names the schema check, and a non-zero exit;
- no dump written, and no `app` or `proxy` container started or replaced;
- the running version left running and `schema_migrations` unchanged.

A database without a `schema_migrations` table SHALL pass the check. Without the check the migration step would skip what is applied and the old image would start against the newer schema.

Going back across a migration is therefore a restore, which "Destructive database operations are not deployment steps" keeps out of the scripts. The runbook SHALL state this in its section on going back.

#### Scenario: Back to the previous image

- **WHEN** tag `B` is running, the app image of tag `A` is on the server, no migration ran since `A`, and `pnpm deploy:up --tag A` runs
- **THEN** the command exits 0 after the health answer `ok`, and `pnpm deploy:status` prints the tag `A`

#### Scenario: Going back never undoes a migration

- **WHEN** the deployment of tag `B` applied a migration that the image of tag `A` lacks, tag `B` is running, and `pnpm deploy:up --tag A` runs
- **THEN** the command exits non-zero with one line naming the schema check
- **AND** no dump was written, no `app` or `proxy` container was started or replaced, and tag `B` is still running
- **AND** the rows of `schema_migrations` are what they were before the command, and no dump was restored

#### Scenario: A schema the image knows passes the check

- **WHEN** every name in `schema_migrations` is a file of `db/migrations` in the image being deployed
- **THEN** the schema check passes and the command goes on to the dump

#### Scenario: The runbook states when going back works

- **WHEN** the section on going back in `docs/engineering/deployment.md` is read
- **THEN** it says that `pnpm deploy:up --tag` refuses when a migration ran since that image, and that going back across a migration is a restore that loses newer data

### Requirement: deploy:status reports the running deployment

`pnpm deploy:status` SHALL print the running tag, the state of each of the three services and the answer of the health request ("deploy:up checks keys, dumps, migrates, starts and waits for health"). It SHALL change nothing on the target and SHALL print no secret.

#### Scenario: A healthy stack

- **WHEN** tag `A` was deployed and `pnpm deploy:status` runs
- **THEN** the output holds the tag `A`, a state for each of `app`, `db` and `proxy`, and the health answer `ok`

#### Scenario: Status changes nothing

- **WHEN** `pnpm deploy:status` has run
- **THEN** the containers, the secrets file and `backups/` are what they were

### Requirement: A changed key takes effect at the next deploy:up

`pnpm deploy:secrets set` SHALL change the secrets file only: a running container keeps the environment it was created with. `pnpm deploy:up --tag <running tag>` SHALL apply a changed key: it SHALL run the same steps and SHALL recreate each container whose environment changed. The runbook SHALL give this as its procedure for changing a key ("The runbook is the one home for how to deploy").

That a key update needs the owner's order, like any deployment, is `deployment-authorisation` "An agent deploys to production only on the owner's order and only by the runbook and the scripts".

#### Scenario: set alone changes no container

- **WHEN** tag `A` runs in the rehearsal with `LOG_LEVEL` `info`, and `DEPLOY_SECRET_LOG_LEVEL=warn pnpm deploy:secrets set LOG_LEVEL` has run
- **THEN** the secrets file holds `LOG_LEVEL` with the value `warn`, and the `LOG_LEVEL` of the running `app` container is still `info`

#### Scenario: deploy:up of the running tag applies the key

- **WHEN** `pnpm deploy:up --tag A` then runs
- **THEN** it exits 0 after the health answer `ok`, and the `LOG_LEVEL` of the running `app` container is `warn`
- **AND** `pnpm deploy:status` prints the tag `A`, and `schema_migrations` gained no row

### Requirement: Script tests prove the deploy scripts without Docker

`pnpm test:deploy` SHALL test the deploy scripts with the `local` transport, against a local directory in place of the server, and SHALL need no Docker. It SHALL prove at least:

- target parsing and its refusals: a missing file, a missing required key, an unknown key and a line of another shape;
- preflight: each failed check names itself, the directory, disk and site address checks among them; less than 10 GB free fails; a deployment directory that does not exist yet is checked on its nearest existing ancestor and is not created; the `local` transport skips the SSH and architecture checks;
- the `local` transport runs a step in a directory; with either transport a `docker` command of a step starts with a cleared environment, and with `ssh` the clearing is in the command the server runs ("One secrets file on the server holds the production environment");
- `deploy:secrets init` creates the deployment directory and a mode-600 file with its seven keys, never replaces a value, and generates values in their formats: the file it writes is accepted by `loadEnv` of `src/shared/env.ts` as the `app` service's environment;
- `deploy:secrets set` and `list` put no value in standard output, standard error or an argument list; the `DEPLOY_SECRET_<KEY>` variable wins over the prompt and a variable under the key's bare name is not read; `set` refuses a key outside the list, each of the five generated keys and `NODE_ENV`, a call with neither the variable nor a terminal, an empty value, and a value with a single quote; `set` refuses when no secrets file exists, before it asks for a value, and creates neither the file nor the deployment directory; a value with `$` and `#` is written literally;
- the environment check, built on the development machine the way the image builds it: it accepts a valid environment, names the fields of an incomplete provider and prints no value;
- `deploy:build` refuses a dirty tree, a modified tracked file and an untracked file that is not ignored alike; refuses a pinned reference without a digest; and on the host-built path deletes `.next` and builds it itself;
- `deploy:ship` creates the deployment directory, puts the stack files in it with `Caddyfile` byte for byte, stops on a failed transfer and stops when a tag is missing after the load;
- `deploy:up`:
  - refuses when a required key is missing; prints its note without `ADMIN_USERNAME` or `AI_PROVIDER` and goes on;
  - refuses a tag whose image is absent and a missing pinned image, and pulls nothing;
  - refuses when the environment check names a field, before anything changes;
  - refuses in the schema check when `schema_migrations` holds a name the image lacks: with a recorded migration of tag `B` that the image of tag `A` lacks, `deploy:up --tag A` writes no dump, starts nothing, removes no row and restores nothing ("Going back never undoes a migration");
  - stops when the dump or the migration step fails and starts nothing; gives the migration container `MIGRATION_DATABASE_URL` and no other key;
  - sets `SITE_ADDRESS` from the target file on every `docker compose` command;
  - lets no variable of the calling shell reach a `docker` command: with `OPENAI_API_KEY` and `DATABASE_URL` exported in the shell, neither value is in the environment or the arguments of a `docker` call, and the environment check receives the secrets file's values;
  - exits non-zero when the health wait runs out or the certificate does not verify, and rolls nothing back;
  - names the dump as "A dump precedes every migration" defines, and keeps 5 dumps.

The tests SHALL use made-up values for secrets and SHALL assert that each appears in no output and no argument list. A test may read a secrets file that it generated itself in its own temporary directory.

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
- the stack starts from the loaded local tags;
- `/api/healthz` answers `ok` through Caddy over HTTPS, with a certificate that names `localhost` and chains to Caddy's root, the file `pnpm deploy:ca` wrote;
- port 80 redirects to HTTPS and no response carries `Strict-Transport-Security`;
- `app` and `db` publish no port on the host ("The production stack is one Compose project of three services");
- each container holds only its own keys of the secrets file, and a key exported in the shell that runs the rehearsal does not replace the file's ("One secrets file on the server holds the production environment");
- sign-up and a saved map work in a browser;
- a second `pnpm deploy:up` writes a dump and migrates nothing;
- a changed key reaches `app` after `pnpm deploy:up --tag` of the running tag ("A changed key takes effect at the next deploy:up");
- `pnpm deploy:up --tag` restarts the previous image, and `pnpm deploy:status` prints the tag and the health answer.

The rehearsal needs every deploy script. It SHALL be the evidence of the task that lands the last of them, and no earlier task SHALL claim a result of the running stack.

Neither the rehearsal nor `pnpm test:deploy` proves these three things:

- the `ssh` transport against the real server;
- an event stream through Caddy with a real model;
- loading the images into a daemon that never pulled them: the rehearsal loads into the daemon that built them.

All three stay unproven until the first deployment, where `pnpm deploy:preflight`, the tag checks of `pnpm deploy:ship` and `pnpm deploy:up`, and the owner's generation (`release-regression` "The owner accepts the first deployment") cover them. None SHALL be reported as proven before that.

#### Scenario: Health through Caddy on localhost

- **WHEN** the rehearsal's stack is up and `https://localhost/api/healthz` is requested with the file `pnpm deploy:ca` wrote as the only trusted root
- **THEN** the answer is 200 with the status `ok` and the certificate verifies

#### Scenario: Port 80 redirects and no response carries HSTS

- **WHEN** the rehearsal's stack is up and `http://localhost/login` and `https://localhost/` are requested
- **THEN** the first answer is a redirect to `https://localhost/login`, and the second carries no `Strict-Transport-Security` header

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

- the preconditions on the server and on the development machine: Docker Engine with the compose plugin on the server, usable by the SSH user without `sudo`; a deployment directory that user can create or write; a site address that is an IP address of the server or a name that resolves to it; `curl` on the development machine; and the question whether the platform key belongs to a metered provider and, if so, whether its spending cap is set (`deployment-authorisation` "The spending cap stays a precondition for a metered platform key");
- the first deployment, step by step, in the order of `release-regression` "The first deployment is the runbook's steps in one session", with `pnpm deploy:ca <file>` among its commands. The section SHALL also say which platform AI keys to set for an intranet model; the two ways in which the owner's values reach `pnpm deploy:secrets set` ("deploy:secrets set sends one value on standard input"); the wait after `pnpm deploy:secrets init`, in which the owner makes the `set` calls of their own terminal and ticks the Epic before the agent runs `pnpm deploy:secrets list`; and that the owner registers the account named by `ADMIN_USERNAME` as soon as `pnpm deploy:status` shows a healthy stack, before the site address is given to anyone else and before the smoke walk;
- an upgrade, which ends at `pnpm deploy:status` and has no smoke walk (`release-regression` "A later deployment is accepted by deploy:status");
- changing a key ("A changed key takes effect at the next deploy:up");
- going back to the previous image, and its refusal across a migration ("Going back is starting the previous image");
- restoring a dump, which the owner carries out by hand, described with native commands because no script performs it;
- trusting Caddy's root certificate on a client, starting from `pnpm deploy:ca`;
- that DMXAPI is not a production provider ("The production platform AI is an intranet endpoint");
- how the owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server, by reading the file there by hand, because stored user keys are unreadable without it;
- what to do when a step fails. For each deploy script and for each step of `pnpm deploy:up` the section SHALL say what the failure leaves behind and whether running the command again is safe. It SHALL say that the agent stops, runs `pnpm deploy:status`, reports, and goes on only as the owner says (`deployment-authorisation` "An agent opens no shell on the server beyond the scripts and changes nothing outside the deployment directory"). It SHALL give the native commands with which the owner reads the containers' logs by hand, because no script reads them;
- what an agent may and may not do, as links to the homes of that rule (`deployment-authorisation` "Every place that states the production rule states the same rule"), not as a copy of it;
- `## Known Limitations`.

The runbook SHALL also:

- record the build path in use and the measured time ("The build path is measured and the runbook records it");
- say that migrations are forward-only and that going back across one is a restore that loses newer data;
- say under `## Known Limitations`:
  - that there is no scheduled or off-site backup, so a disk failure loses everything since the last dump and the dumps with it;
  - that every client must trust Caddy's root certificate once or click through a warning;
  - that each smoke walk leaves one account behind (`release-regression` "The smoke subset is walked on the intranet after the first deployment");
  - that no script reads the production logs, so an agent cannot diagnose a failure beyond the scripts' output;
- name under `## Known Limitations` the three things unproven before the first deployment ("The rehearsal proves the whole deployment locally"), until that deployment's evidence replaces them: the closing task removes the three items after the owner's acceptance (`release-regression` "The owner accepts the first deployment").

Every `pnpm` command the runbook names SHALL be a `package.json` script. The deployment section of `docs/engineering/database.md` SHALL point to the runbook. It SHALL no longer give `pnpm db:migrate && pnpm build && pnpm start` as the way to deploy, and SHALL no longer name a deployment platform's backup as the backup before a migration.

#### Scenario: The sections exist and the docs gate passes

- **WHEN** `docs/engineering/deployment.md` is read and `pnpm docs:check` runs
- **THEN** the document holds each section listed above, `## Known Limitations` among them, and `pnpm docs:check` exits 0

#### Scenario: The first-deployment section holds the whole order

- **WHEN** the runbook's first-deployment section is read
- **THEN** it names, in this order, `pnpm deploy:preflight`, `pnpm deploy:secrets init`, `pnpm deploy:secrets set`, the wait for the owner's tick on their own `set` calls, `pnpm deploy:secrets list`, `pnpm deploy:build`, `pnpm deploy:ship`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`, then the owner's registration of the account named by `ADMIN_USERNAME`, then the smoke walk
- **AND** it says that the registration comes before the site address is given to anyone else

#### Scenario: The section says how values reach deploy:secrets set

- **WHEN** the runbook's first-deployment section is read
- **THEN** it describes the two ways of "deploy:secrets set sends one value on standard input": the owner's export before the session starts, and the owner's own terminal
- **AND** it names no way in which a value is typed into the agent's session or written into a command

#### Scenario: The section puts the owner's own terminal after init

- **WHEN** the runbook's first-deployment section is read
- **THEN** it says that `pnpm deploy:secrets set` refuses until `pnpm deploy:secrets init` has run, and that the owner's own `set` calls come after `init`
- **AND** it says that the agent then waits for the owner's tick in the Epic, and runs `pnpm deploy:secrets list` only after it

#### Scenario: The failure section covers every step

- **WHEN** the runbook's section on a failed step is read
- **THEN** it has an entry for each of `pnpm deploy:preflight`, `pnpm deploy:secrets`, `pnpm deploy:build`, `pnpm deploy:ship`, `pnpm deploy:ca` and `pnpm deploy:status`, and for each of the ten steps of `pnpm deploy:up`
- **AND** each entry says what the failure leaves behind and whether running the command again is safe
- **AND** the section says that the agent stops, runs `pnpm deploy:status` and reports, and gives the owner the native commands that read the containers' logs

#### Scenario: A health wait that ran out has its entry

- **WHEN** the entry for the health wait of `pnpm deploy:up` is read
- **THEN** it says that the new containers stay as they are and that nothing was rolled back
- **AND** it says that going back is `pnpm deploy:up --tag <previous>` on the owner's word, and that it is refused when a migration ran since that image

#### Scenario: Changing a key has its section

- **WHEN** the runbook's section on changing a key is read
- **THEN** its steps are `pnpm deploy:secrets set <KEY>` and then `pnpm deploy:up --tag <running tag>`, and it says that the change needs the owner's order

#### Scenario: An upgrade ends at deploy:status

- **WHEN** the runbook's upgrade section is read
- **THEN** its last step is `pnpm deploy:status`, and it names no smoke walk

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
- **THEN** it says that there is no scheduled or off-site backup, that the certificate comes from Caddy's own CA and each client must trust it once, that smoke accounts accumulate, one per smoke walk, and that no script reads the production logs

#### Scenario: The three unproven things are named until the first deployment

- **WHEN** `## Known Limitations` of the runbook is read before the first deployment
- **THEN** it names as unproven the `ssh` transport against the real server, an event stream through Caddy with a real model, and loading the images into a daemon that never pulled them

#### Scenario: The first deployment's evidence replaces them

- **WHEN** `## Known Limitations` of the runbook is read after the closing task
- **THEN** it no longer names any of the three as unproven
