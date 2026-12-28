# production-deployment Specification

## Purpose

Deploy MindSprout to a server that has no internet access, from an offline bundle: an image, a three-service Compose stack served over HTTPS, a secrets file on the server, the bundle's commands, which run on the server and check the environment, dump, migrate, start and check health, and the commands of the development machine that build the bundle, carry it to the acceptance server and run its commands there.

In this capability:

- production is the intranet server, the acceptance server is the server that an agent working from the development machine deploys to, and a server is either of them;
- the bundle is the file `mindsprout-<tag>.tar` of "The bundle holds a fixed list of entries and nothing else";
- a bundle command is a subcommand of the bundle's `deploy` command. It runs on a server, in the directory the bundle was unpacked into, which is `bundle/` in the deployment directory, and is written `./deploy up` or by its name alone, `up`;
- a wrapper is one of `pnpm deploy:preflight`, `pnpm deploy:secrets`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`: a command of the development machine that runs the bundle command of the same name on the target;
- the target is what the target file names: the acceptance server with the `ssh` transport, a directory of the development machine with the `local` transport;
- the operator is whoever runs bundle commands on a server on site;
- the deployment directory is the directory on a server that holds the stack's files, `/opt/mindsprout` unless the variable `DEPLOY_DIR` names another when a bundle command runs;
- the stack files are the two compose files and the Caddyfile: `compose.yaml`, `compose.http.yaml` and `Caddyfile`;
- the secrets file is `secrets.env` in the deployment directory;
- a deployment is one tag started on a server by `up`;
- the tag of a commit is the first 12 characters of its hash, and in a scenario tag `A` is the tag of commit `A`;
- the pinned images are the Postgres and Caddy images under the local tags of "Postgres and Caddy are the official images pinned by digest";
- the health request is the request of "The health request is sent on the server and verifies Caddy's certificate";
- a script test is a test of `pnpm test:deploy`, and the rehearsal is the flow of "The rehearsal proves the whole deployment locally";
- the operator's document is `docs/engineering/deployment-operator.md` and the runbook is `docs/engineering/deployment.md`.

The behaviour of a step is stated once, for the bundle command. A scenario that runs the step through its wrapper says so and names the transport.

Who may deploy, and what an agent may do on a server, is `deployment-authorisation`. The regression checklist, its walks, the acceptance deployment and the hand-over are `release-regression`.

## Requirements

### Requirement: The stack is one Compose project of three services

The stack SHALL be one Docker Compose project, defined by `deploy/compose.yaml` and run in the deployment directory, with exactly three services:

- `app`: the MindSprout image, running `next start` on port 3000, publishing no port;
- `db`: Postgres 16, publishing no port, its data in a named volume;
- `proxy`: Caddy, configured by `deploy/Caddyfile`, the only service that publishes ports, its data in a named volume. Which ports it publishes, and on which address, is "Caddy listens on every interface or on loopback only, as LISTEN says".

`deploy/compose.http.yaml` SHALL add the publication of port 80 to `proxy` and SHALL define no service of its own.

`app` SHALL start only after `db` is healthy, and `proxy` SHALL start only after `app` is healthy. Every service SHALL restart unless stopped.

The one-off containers that `up` runs for the environment check and for the migration SHALL NOT be services of either compose file.

The two compose files and the Caddyfile SHALL live in `deploy/` in the repository and SHALL reach a server only in the bundle. The local `docker-compose.yml` SHALL NOT change.

#### Scenario: Only the proxy publishes ports

- **WHEN** `deploy/compose.yaml` and `deploy/compose.http.yaml` are read
- **THEN** the services of `deploy/compose.yaml` are exactly `app`, `db` and `proxy`, and `deploy/compose.http.yaml` names `proxy` and no other service
- **AND** `proxy` has published ports, and `app` and `db` have none

#### Scenario: The app and the database publish no port on the host

- **WHEN** the stack runs in the rehearsal
- **THEN** Docker lists no host port for the `app` container and none for the `db` container

#### Scenario: Data lives in named volumes

- **WHEN** `deploy/compose.yaml` is read
- **THEN** `db` keeps its data in a named volume and `proxy` keeps its data in another, both declared in the file

#### Scenario: Start order and restart policy

- **WHEN** `deploy/compose.yaml` is read
- **THEN** `app` depends on `db` being healthy, `proxy` depends on `app` being healthy, and each of the three services has the restart policy `unless-stopped`

#### Scenario: The local compose file is untouched

- **WHEN** the commits of this change are compared with `main`
- **THEN** `docker-compose.yml` has no difference and still holds the one service `postgres`

### Requirement: Caddy listens on every interface or on loopback only, as LISTEN says

Where `proxy` publishes its ports SHALL be decided by the setting `LISTEN` of the secrets file, which has two modes:

- `LISTEN` absent: HTTPS on port 443 and HTTP on port 80, on every interface of the server. This is production;
- `LISTEN=loopback:<port>`: HTTPS on `127.0.0.1:<port>`, and nothing on any other address or port. HTTP is not published: a redirect from another port would point at 443. This is the acceptance server and the rehearsal.

The two compose files divide the publication:

- `deploy/compose.yaml` SHALL publish HTTPS, and nothing else, at an address it takes from one Compose variable, and SHALL hold no published address of its own. The bundle commands SHALL set that variable from `LISTEN` on every `docker compose` command they run: port 443 on every interface when `LISTEN` is absent, `127.0.0.1:<port>` when it is `loopback:<port>`;
- `deploy/compose.http.yaml` SHALL add the publication of port 80 on every interface, and nothing else. The bundle commands SHALL name that file to Compose only when `LISTEN` is absent, and SHALL NOT name it with a loopback `LISTEN`.

A value that the calling shell holds for the variable SHALL NOT be used: the command's environment is cleared first ("The secrets file is the only source of a key").

`LISTEN` SHALL reach no container.

#### Scenario: Without LISTEN the proxy publishes 80 and 443 on every interface

- **WHEN** `docker compose config` runs on `deploy/compose.yaml` and `deploy/compose.http.yaml` together, with the variable set as the bundle commands set it for a secrets file without `LISTEN`
- **THEN** `proxy` publishes host port 443 for HTTPS and host port 80 for HTTP, neither bound to one address, and no other port
- **AND** `app` and `db` publish none

#### Scenario: A loopback LISTEN publishes one loopback port

- **WHEN** `docker compose config` runs on `deploy/compose.yaml` alone, with the variable set as the bundle commands set it for `LISTEN=loopback:8443`
- **THEN** `proxy` publishes `127.0.0.1:8443` for HTTPS and no other port: it publishes no HTTP port
- **AND** `app` and `db` publish none

#### Scenario: The commands set the address and choose the files from LISTEN

- **WHEN** the secrets file holds `LISTEN` with the value `loopback:8443` and a script test runs `up` with a stub `docker` that records the environment and the arguments of each call
- **THEN** the environment of every `docker compose` call holds the published address `127.0.0.1:8443`
- **AND** every `docker compose` call names `compose.yaml` and none names `compose.http.yaml`

#### Scenario: Without LISTEN the commands add the HTTP file

- **WHEN** the secrets file holds no `LISTEN` and the same script test runs `up` without `DEPLOY_REQUIRE_LOOPBACK`
- **THEN** every `docker compose` call names `compose.yaml` and `compose.http.yaml`, and its environment holds port 443 on every interface as the published address

#### Scenario: The one published port of the rehearsal is on loopback

- **WHEN** the rehearsal's stack is up with `LISTEN=loopback:8443`
- **THEN** the one host port Docker lists for the project is `127.0.0.1:8443`, of `proxy`

#### Scenario: The compose files hold no address of their own

- **WHEN** `deploy/compose.yaml` and `deploy/compose.http.yaml` are read
- **THEN** the published HTTPS port of `proxy` in `deploy/compose.yaml` is written with the Compose variable, and that file publishes no other port
- **AND** `deploy/compose.http.yaml` publishes port 80 of `proxy` and nothing else
- **AND** neither file holds `LISTEN` or a loopback address

### Requirement: Postgres and Caddy are the official images pinned by digest

The `db` and `proxy` services SHALL run the official Postgres and Caddy images, each pinned by digest. A server cannot resolve a registry reference ("Images are built on the development machine and loaded on the server"), so `deploy/compose.yaml` SHALL name each image by a local tag that carries the digest:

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
- The runtime stage SHALL hold the build output, the production dependencies, `db/migrations`, `scripts/db-migrate.mjs`, the environment check and what `next start` needs. It SHALL exclude development dependencies as defined in "Runtime contents".
- The build stage SHALL remove source maps under `.next/server` and `.next/build` before copying the output into the runtime stage. The image MAY retain generated types and diagnostics, `next.config.ts`, package metadata and lockfile, dependency patches and native installation scripts.
- The environment check SHALL be one command of the image that runs `loadEnv` of `src/shared/env.ts` on the container's environment, prints the name of each invalid field and no value, and exits non-zero when a field is invalid and 0 otherwise. The build stage SHALL compile it from `src/shared/env.ts` as that file is: the environment check SHALL change no file under `src/`, and the schema SHALL NOT be restated in another file. `up` runs it ("up refuses an invalid environment before it changes anything").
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
- **AND** it holds no `.env` file. For each name listed only under `devDependencies` in the root `package.json`, the image excludes the root's development version. It may hold a different version only if that exact name and version resolve from a production package's own `dependencies`. The image excludes `vitest` and the root's `postcss` pin but keeps the different version required by `next`.

#### Scenario: Every saved app layer excludes server and build source maps

- **WHEN** a saved layer of the app image contains a `*.map` under `app/.next/server/` or `app/.next/build/`, even if a later layer hides it, or the layer check cannot finish
- **THEN** bundling SHALL fail with one line naming the source map check and publish neither output file

#### Scenario: The environment check accepts a valid environment

- **WHEN** the environment check runs with `NODE_ENV=production`, `LOG_LEVEL=info`, a `DATABASE_URL` and a `PROVIDER_KEY_ENCRYPTION_SECRET` in the formats of "secrets init generates values on the server and never replaces one", and the nine optional keys of `app` empty
- **THEN** it exits 0

#### Scenario: The environment check names the field and no value

- **WHEN** the environment check runs with `AI_PROVIDER=openai-compatible` and `OPENAI_API_KEY=made-up-value-4711`, and neither `OPENAI_BASE_URL` nor `AI_MODEL`
- **THEN** it exits non-zero and its output names `OPENAI_BASE_URL` and `AI_MODEL`
- **AND** `made-up-value-4711` is in no line of its output

#### Scenario: The check is built from the application's schema

- **WHEN** the `Dockerfile` is read and the commits of this change are compared with `main`
- **THEN** the environment check is compiled from `src/shared/env.ts` in the build stage, and `src/shared/env.ts` has no difference
- **AND** any difference under `src/` is confined to the comment of `src/instrumentation.ts` that task 1.4b rewrites (`deployment-authorisation`, the metrics deferral)

#### Scenario: Next.js configuration is unchanged

- **WHEN** the commits of this change are compared with `main`
- **THEN** `next.config.ts` has no difference

### Requirement: The build context excludes secrets and local state

A `.dockerignore` at the repository root SHALL keep `.env*`, `.git`, `node_modules`, `.next`, test output, `deploy/target.conf` and `deploy/out/` out of the build context. It SHALL be the same file on both build paths of "The build path is measured and the runbook records it": the host-built path SHALL hand the host-built `.next` to the build as a second, named build context and SHALL NOT take `.next` out of `.dockerignore`.

#### Scenario: Excluded paths

- **WHEN** `.dockerignore` is read
- **THEN** it excludes `.env*`, `.git`, `node_modules`, `.next`, `deploy/target.conf` and `deploy/out/`

#### Scenario: A local env file does not reach the image

- **WHEN** the working directory holds an untracked `.env` and a `deploy/target.conf`, and the image is built
- **THEN** the image holds neither file

#### Scenario: An earlier bundle does not reach the image

- **WHEN** `deploy/out/` holds the bundle of an earlier commit and the image is built
- **THEN** the image holds no file of `deploy/out/`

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
- **THEN** the emulated path is the one in use, and `docs/engineering/deployment.md` names it as the path in use, with the measured time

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

Every image the stack runs SHALL be built or pulled on the development machine for `linux/amd64`, written with `docker save` into the bundle's `images.tar`, and loaded on the server by `load` with `docker load`. No bundle command SHALL need network access on the server, and none SHALL pull an image from a registry.

The server SHALL never need to resolve a registry reference or a digest reference. `docker load` restores a tag in every image store but a digest reference only in some, so:

- every service of `deploy/compose.yaml` SHALL name its image by a local tag: `mindsprout-app:<tag>` and the two pinned images;
- every service SHALL have `pull_policy: never`;
- `load` SHALL check the images before and after it loads them ("load checks the images against MANIFEST and puts the stack files in place");
- `up` SHALL check the three tags again in its image check, which is its step 2 and runs before anything on the server changes, and SHALL refuse when one is absent ("up deploys the tag of MANIFEST in eleven steps").

Docker Engine with the compose plugin on the server, usable by the user without `sudo`, SHALL be a precondition that `preflight` checks. No command SHALL install, upgrade or configure Docker.

A deployment SHALL keep the previous app image on the server, so that the previous tag can be started again: no command removes an image.

#### Scenario: A deployment on a server without internet access

- **WHEN** the three images were loaded by `load` and `up` runs on a server that reaches no registry
- **THEN** the stack starts from the loaded images

#### Scenario: No service can pull

- **WHEN** `deploy/compose.yaml` is read
- **THEN** each of the three services has `pull_policy: never`
- **AND** no image reference holds a registry host or `@sha256:`

#### Scenario: A missing pinned image is refused, not pulled

- **WHEN** `up` runs and the server's daemon holds no image under the local tag of the pinned Caddy image
- **THEN** the command exits non-zero with one line that names that tag
- **AND** no image was pulled, no dump was written, no migration ran and no container was started or replaced

#### Scenario: No command installs Docker

- **WHEN** the files under `deploy/bundle/` and `scripts/deploy/` are searched for a command that installs a package or downloads an installer
- **THEN** nothing is found

#### Scenario: The previous app image stays

- **WHEN** the server runs tag `A`, and the bundle of tag `B` is loaded and deployed
- **THEN** the server's daemon still lists `mindsprout-app` with tag `A`

### Requirement: The bundle holds a fixed list of entries and nothing else

Everything a deployment needs SHALL travel in one file, the bundle `mindsprout-<tag>.tar`. Its top-level entries SHALL be those of this table and no other:

| Entry               | What                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `deploy`, `lib/`    | the command, with its subcommands, and the shell files it reads                               |
| `images.tar`        | the three images of "Images are built on the development machine and loaded on the server"    |
| `compose.yaml`      | `deploy/compose.yaml`, byte for byte as committed                                             |
| `compose.http.yaml` | `deploy/compose.http.yaml`, byte for byte as committed                                        |
| `Caddyfile`         | `deploy/Caddyfile`, byte for byte as committed                                                |
| `MANIFEST`          | the tag, the three image references and the SHA-256 of `images.tar`                           |
| `DEPLOY.md`         | the operator's document, byte for byte `docs/engineering/deployment-operator.md` as committed |

The bundle SHALL hold no secrets file, no target file, no key, nothing of `.git` and no loose `src/` tree. The image within `images.tar` carries the runtime files described in “The app image is linux/amd64 on Ubuntu 24.04”. Every saved app layer SHALL exclude server and build source maps. `lib/` SHALL hold shell files that `deploy` reads and nothing else.

`deploy` SHALL be executable: in the directory the bundle was unpacked into, `./deploy <subcommand>` runs a bundle command.

The tag in `MANIFEST` SHALL be the tag of the commit the app image was built from. A bundle command SHALL take the tag from `MANIFEST` and never from git.

#### Scenario: The entries of a bundle

- **WHEN** `pnpm deploy:bundle` has written the bundle of commit `A` and its top-level entries are listed
- **THEN** they are exactly `deploy`, `lib/`, `images.tar`, `compose.yaml`, `compose.http.yaml`, `Caddyfile`, `MANIFEST` and `DEPLOY.md`

#### Scenario: Nothing private travels

- **WHEN** the working tree holds a `deploy/target.conf`, an untracked `.env` and a `.git` directory, and the bundle of commit `A` is listed in full
- **THEN** the listing names no `secrets.env`, no `target.conf`, no `.env`, no path under `.git` and no path under `src/`

#### Scenario: The stack files and the document are the committed ones

- **WHEN** the working tree is clean at commit `A` and the bundle of commit `A` is unpacked
- **THEN** `compose.yaml`, `compose.http.yaml` and `Caddyfile` are byte for byte `deploy/compose.yaml`, `deploy/compose.http.yaml` and `deploy/Caddyfile` of commit `A`
- **AND** `DEPLOY.md` is byte for byte `docs/engineering/deployment-operator.md` of commit `A`

#### Scenario: MANIFEST names the tag, the images and the checksum

- **WHEN** `MANIFEST` of the bundle of commit `A` is read
- **THEN** it holds the tag `A`, the reference `mindsprout-app` with tag `A`, the two references of the pinned images as `deploy/compose.yaml` names them, and the SHA-256 of the bundle's `images.tar`

#### Scenario: images.tar holds the three images

- **WHEN** `images.tar` of the bundle of commit `A` is loaded into a daemon with `docker load`
- **THEN** the daemon lists `mindsprout-app` with tag `A` and the two pinned images under their local tags

#### Scenario: The command runs from the unpacked bundle

- **WHEN** the bundle is unpacked into a directory and `./deploy secrets list` runs there
- **THEN** the bundle command `secrets list` runs

### Requirement: A bundle command needs Docker, a shell and curl on the server and nothing else

A bundle command SHALL run on amd64 Linux with a POSIX shell and the usual core utilities, `curl`, and Docker Engine with the compose plugin, usable by the user without `sudo`. It SHALL need no Node, no pnpm, no git, no repository and no network.

A bundle command SHALL touch the server it runs on and no other host. It SHALL be the only implementation of its step: no command of the development machine implements a step of a deployment ("The wrappers add nothing to the bundle commands").

The bundle's `deploy` command and the shell files it reads, which are the bundle's `lib/`, SHALL be shell and SHALL live in `deploy/bundle/` in the repository.

#### Scenario: No node, pnpm or git on the PATH

- **WHEN** a script test runs each of `preflight`, `secrets init`, `secrets set`, `secrets list`, `load`, `up`, `status` and `ca` with a `PATH` that holds no `node`, no `pnpm` and no `git`
- **THEN** each command runs as it does with them on the `PATH`

#### Scenario: No repository around the bundle

- **WHEN** the bundle of commit `A` is unpacked in a directory that is in no git repository, and `up` runs there
- **THEN** the tag it deploys is `A`, read from `MANIFEST`

#### Scenario: A bundle command reaches no other host

- **WHEN** the files under `deploy/bundle/` are searched for `ssh`, `scp`, and a host name or an IP address other than `localhost`, the loopback addresses and the Compose service names `app` and `db`
- **THEN** nothing is found

#### Scenario: The only request goes to the loopback address

- **WHEN** a script test runs `up` and `status` with a stub `curl` that records each call
- **THEN** every recorded call connects to `127.0.0.1`, and none to another address

#### Scenario: The command is shell under deploy/bundle/

- **WHEN** the files under `deploy/bundle/` are listed
- **THEN** they are the `deploy` command and, under `lib/`, the shell files it reads, and none is run by `node`

### Requirement: deploy:bundle writes the bundle and its checksum file

`pnpm deploy:bundle` SHALL write, on the development machine, the bundle of the current commit's tag from the images that `pnpm deploy:build` built: `deploy/out/mindsprout-<tag>.tar`, and beside it `deploy/out/mindsprout-<tag>.tar.sha256`, which holds the SHA-256 of that bundle.

It SHALL refuse a working tree that `pnpm deploy:build` would refuse ("deploy:build builds from a clean tree and tags with the commit"): the stack files and the command come from the tree, and the tag names its commit. The refusal is one line and a non-zero exit, and it writes nothing.

It SHALL build nothing and pull nothing. When an image of that tag is not in the local daemon, that is the app image `mindsprout-app:<tag>` or one of the two pinned images, it SHALL exit non-zero with one line that names `pnpm deploy:build`, and SHALL leave no bundle of that tag in `deploy/out/`.

A tag SHALL be bundled once: a second bundle of a tag is not guaranteed to hold the same bytes, and so the same checksum, as the one that was shipped. When `deploy/out/` already holds the bundle of the current commit's tag or its checksum file, `pnpm deploy:bundle` SHALL exit non-zero with one line that names the file and SHALL leave both files as they are. It SHALL write the two files under temporary names and rename them when both are complete, so that a run that fails leaves neither. The freeze of the hand-over rests on this refusal (`release-regression` "The accepted bundle is handed over for production").

It SHALL read no target file, SHALL start no container of the stack and SHALL reach no server.

`.gitignore` SHALL ignore `deploy/out/`. Neither the bundle nor its checksum file SHALL be committed.

#### Scenario: The two files

- **WHEN** `pnpm deploy:build` has run at commit `0123456789abcdef0123456789abcdef01234567` and `pnpm deploy:bundle` runs at that commit
- **THEN** `deploy/out/` holds `mindsprout-0123456789ab.tar` and `mindsprout-0123456789ab.tar.sha256`
- **AND** the checksum file holds the SHA-256 of `mindsprout-0123456789ab.tar`

#### Scenario: An image that was not built

- **WHEN** the working tree is clean, the local daemon holds no `mindsprout-app` image of the current commit's tag, and `pnpm deploy:bundle` runs
- **THEN** the command exits non-zero with one line that names `pnpm deploy:build`, builds and pulls nothing, and `deploy/out/` holds no bundle of that tag

#### Scenario: A tag is bundled once

- **WHEN** `deploy/out/` holds `mindsprout-0123456789ab.tar` and its checksum file, the images of that tag are in the local daemon, and `pnpm deploy:bundle` runs at that commit
- **THEN** the command exits non-zero with one line that names the bundle
- **AND** both files hold the bytes they held before

#### Scenario: One of the two files is enough to refuse

- **WHEN** `deploy/out/` holds the checksum file of the current commit's tag and no bundle, and `pnpm deploy:bundle` runs
- **THEN** the command exits non-zero with one line that names the file, and writes nothing

#### Scenario: A failed run leaves neither file

- **WHEN** `pnpm deploy:bundle` fails after it began to write the bundle
- **THEN** `deploy/out/` holds neither the bundle of that tag nor its checksum file

#### Scenario: A dirty tree is refused

- **WHEN** a tracked file has an uncommitted change, or the working tree holds an untracked file that no ignore rule covers, the images of the current commit's tag are in the local daemon, and `pnpm deploy:bundle` runs
- **THEN** the command prints one line saying the working tree is not clean, exits non-zero and writes no file to `deploy/out/`

#### Scenario: The bundle is ignored

- **WHEN** `deploy/out/` holds a bundle and its checksum file
- **THEN** `git check-ignore deploy/out/mindsprout-0123456789ab.tar` exits 0, and `git status --porcelain` lists nothing under `deploy/out/`
- **AND** `git ls-files deploy/out` prints nothing on the branch of any pull request of this change

#### Scenario: Bundling needs no target

- **WHEN** `deploy/target.conf` does not exist and `pnpm deploy:bundle` runs after a build
- **THEN** it exits 0, and no `ssh` process was started

### Requirement: load checks the images against MANIFEST and puts the stack files in place

`load` SHALL, in this order:

1. compare the SHA-256 of the bundle's `images.tar` with the value in `MANIFEST`. When they differ it SHALL exit non-zero with one line that names `images.tar`, and SHALL load nothing;
2. load `images.tar` into the server's daemon with `docker load`;
3. check that the daemon lists the three image references of `MANIFEST`. A missing tag SHALL end the command with one line that names it and a non-zero exit;
4. copy the bundle's stack files, `compose.yaml`, `compose.http.yaml` and `Caddyfile`, byte for byte, into the deployment directory.

When a step fails, the stack files of the deployment directory SHALL be the ones that were there. `load` SHALL pull nothing, SHALL start, stop or replace no container, and SHALL send `Caddyfile` as it is: the site address is not written into it ("Caddy serves HTTPS with its internal CA").

#### Scenario: The images load under their tags

- **WHEN** `load` has run in the rehearsal from the bundle of commit `A`
- **THEN** the daemon lists `mindsprout-app` with tag `A` and the pinned Postgres and Caddy images under their local tags

#### Scenario: The stack files arrive

- **WHEN** a script test runs `load` with the deployment directory `/tmp/ms-target`
- **THEN** `/tmp/ms-target` holds `compose.yaml`, `compose.http.yaml` and `Caddyfile`, byte for byte the bundle's

#### Scenario: A changed images.tar is not loaded

- **WHEN** the SHA-256 of the bundle's `images.tar` differs from the value in `MANIFEST` and `load` runs
- **THEN** the command exits non-zero with one line that names `images.tar`
- **AND** no `docker load` ran, and the stack files of the deployment directory are what they were

#### Scenario: A tag missing after the load

- **WHEN** the deployment directory holds the stack files of tag `A`, `load` runs from the bundle of tag `B`, `docker load` has ended and the daemon does not list the local tag of the pinned Postgres image
- **THEN** the command exits non-zero with one line that names that tag
- **AND** the stack files of the deployment directory are still those of tag `A`

#### Scenario: Loading changes no container

- **WHEN** tag `A` is running and `load` runs from the bundle of tag `B`
- **THEN** the containers of the stack are what they were, and tag `A` is still running

### Requirement: Caddy serves HTTPS with its internal CA

The `proxy` service SHALL serve the site address with `tls internal`: Caddy's own local CA signs the certificate. It SHALL proxy to `app:3000` and SHALL add nothing the app reads.

The site address SHALL reach Caddy as a variable. `deploy/Caddyfile` is one committed file and SHALL NOT be rendered or edited for a server:

- `deploy/Caddyfile` SHALL take its site address from the placeholder `{$SITE_ADDRESS}` and SHALL hold no site address of its own: beside its upstream `app:3000` it names no host and no IP address;
- `deploy/compose.yaml` SHALL give `proxy` the variable `SITE_ADDRESS`, and Compose SHALL fill it from the setting `SITE_ADDRESS` of the secrets file, like every other key ("One secrets file on the server holds the deployment's configuration");
- a `SITE_ADDRESS` of the shell that called a bundle command SHALL NOT be used ("The secrets file is the only source of a key");
- `up`, `status` and `ca` SHALL read the same setting.

The site address is a host name or an IP address, without scheme and without port. Caddy SHALL match it whatever the port of the request: with a loopback `LISTEN` the site address is `localhost`, and the site is opened as `https://localhost:<port>`.

- Where HTTP is published, which is only when `LISTEN` is absent ("Caddy listens on every interface or on loopback only, as LISTEN says"), a request over HTTP SHALL be redirected to HTTPS. With a loopback `LISTEN` there is no HTTP port to redirect from.
- No response SHALL carry a `Strict-Transport-Security` header.
- The Caddyfile SHALL always set the site address as the default SNI. A client that connects by IP address sends no server name; for a name the setting changes nothing.
- A `text/event-stream` response SHALL pass through unbuffered; the Caddyfile SHALL NOT turn response buffering on.

#### Scenario: HTTPS on the loopback port

- **WHEN** the rehearsal's secrets file holds `SITE_ADDRESS` with the value `localhost` and `LISTEN` with the value `loopback:8443`, the stack is deployed, and a client requests `https://localhost:8443/api/healthz`
- **THEN** the answer is 200 with the status `ok`, served with a certificate that names `localhost` and chains to Caddy's root certificate

#### Scenario: The Caddyfile leaves the redirect on

- **WHEN** `deploy/Caddyfile` is read
- **THEN** it holds no option that turns off Caddy's redirect from HTTP to HTTPS
- **AND** no task of this change reports a served redirect as proven: the rehearsal publishes no HTTP port ("The rehearsal proves the whole deployment locally")

#### Scenario: No HSTS

- **WHEN** a client of the rehearsal requests `https://localhost:8443/`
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

#### Scenario: The address comes from the secrets file

- **WHEN** the secrets file holds `SITE_ADDRESS` with the value `mindsprout.corp.example`, and a script test runs `up` from a shell that exports `SITE_ADDRESS=made-up.example`, with a stub `docker` that records the environment and the arguments of each call
- **THEN** `made-up.example` is in the environment and in the argument list of no `docker` call
- **AND** the `environment:` of `proxy` in `deploy/compose.yaml` names `SITE_ADDRESS`, which Compose fills from the file named with `--env-file`

#### Scenario: The Caddyfile turns no buffering on

- **WHEN** `deploy/Caddyfile` is read
- **THEN** it holds no directive that buffers responses or sets a flush interval
- **AND** that an event stream passes through Caddy with a real model is proven only by the owner's generation on the acceptance server (`release-regression` "The owner accepts the acceptance deployment through a tunnel")

### Requirement: ca prints Caddy's root certificate

`ca` SHALL print Caddy's root certificate, which is public, on standard output. It SHALL read the certificate from the `proxy` container, SHALL change nothing on the server and SHALL print no secret.

`pnpm deploy:ca <file>` SHALL run `ca` on the target and SHALL write the certificate to `<file>` on the development machine. `<file>` is the wrapper's own argument: the bundle command it runs is `ca`, with no argument ("The wrappers add nothing to the bundle commands").

When the project has no `proxy` container, or the certificate cannot be read from it, `ca` SHALL print one line that names `proxy`, SHALL print no certificate and SHALL exit non-zero. `pnpm deploy:ca <file>` SHALL then exit non-zero and SHALL write no file.

Users trust the CA once; until then the browser warns. The operator's document SHALL say how a client installs the certificate ("The operator's document is the one home for every step on a server").

#### Scenario: ca prints one certificate

- **WHEN** the stack is up and `ca` runs
- **THEN** its standard output is one PEM certificate, the root certificate of the `proxy` container's CA
- **AND** the containers, the secrets file and `backups/` are what they were

#### Scenario: deploy:ca writes the certificate to a file

- **WHEN** the rehearsal's stack is up and `pnpm deploy:ca /tmp/ms-root.crt` runs with the `local` transport
- **THEN** `/tmp/ms-root.crt` on the development machine holds Caddy's root certificate, and the certificate served at `https://localhost:8443` verifies with that file as the only trusted root

#### Scenario: ca without a proxy container

- **WHEN** no `up` has run on the server, so the project has no `proxy` container, and `ca` runs
- **THEN** the command exits non-zero with one line that names `proxy`, and its standard output holds no certificate

#### Scenario: deploy:ca writes no file when ca fails

- **WHEN** the same server is the target and `pnpm deploy:ca /tmp/ms-root.crt` runs
- **THEN** the command exits non-zero and `/tmp/ms-root.crt` does not exist

#### Scenario: The certificate is no secret of the file

- **WHEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711` and `ca` runs
- **THEN** `made-up-value-4711` is in neither standard output nor standard error

### Requirement: The owner role migrates and mindsprout_app serves

The stack SHALL use two database roles. The owner role SHALL run migrations, through `MIGRATION_DATABASE_URL`. The `app` service SHALL connect as `mindsprout_app`, through `DATABASE_URL`, and SHALL NOT connect as the owner role.

Migration `0001` creates `mindsprout_app` without login. After the migrations of every deployment, `up` SHALL set that role's login, and its password from `APP_DB_PASSWORD` of the secrets file. The step SHALL be idempotent: run again with an unchanged secrets file, it SHALL succeed and leave the role as it was. The password SHALL NOT appear in a command line or in a log.

#### Scenario: The app role can sign in after the first migration

- **WHEN** the first `up` against an empty database has finished
- **THEN** `mindsprout_app` has the login attribute, and a sign-up through the site succeeds

#### Scenario: A later deployment sets the login again

- **WHEN** `up` runs a second time with an unchanged secrets file
- **THEN** the role-login step runs again and exits 0, and a sign-in through the site still succeeds

#### Scenario: The app does not run as the owner

- **WHEN** the running `app` container's database session is inspected
- **THEN** its user is `mindsprout_app`

#### Scenario: The role's password stays out of command lines and output

- **WHEN** the secrets file holds `APP_DB_PASSWORD` with the value `made-up-value-4711` and `up` sets the role's login
- **THEN** `made-up-value-4711` is in no argument list of a process the command starts
- **AND** it is in no line of the command's standard output or standard error

### Requirement: A dump precedes every migration

Before running migrations, `up` SHALL write a `pg_dump` of the database in custom format to `backups/` under the deployment directory, named `<UTC time as yyyymmddThhmmssZ>-<tag being deployed>.dump`. The dump SHALL be skipped only when the database holds no `schema_migrations` table: that database is empty.

`backups/` SHALL have mode 700 and every dump mode 600, whatever the umask of the shell that runs `up`: a dump holds every user's maps and the ciphertext of their keys.

The newest 5 dumps SHALL be kept and older ones removed.

When the dump fails, the deployment SHALL stop: no migration SHALL run, the new `app` SHALL NOT start, and the running version SHALL keep running.

No command SHALL schedule a dump or copy a dump off the server.

#### Scenario: An empty database gets no dump

- **WHEN** `up` runs against a database that holds no `schema_migrations` table
- **THEN** no file is written to `backups/` and the migrations run

#### Scenario: A later deployment writes a dump first

- **WHEN** `up` deploys the tag `0123456789ab` at 09:30:00 UTC on 2026-12-12 to a database that holds a `schema_migrations` table
- **THEN** `backups/` gains the custom-format dump `20261212T093000Z-0123456789ab.dump`
- **AND** the dump is complete before the migration step starts

#### Scenario: The dumps are readable by their owner only

- **WHEN** `up` has written its first dump from a shell whose umask is 022
- **THEN** `backups/` has mode 700 and the dump has mode 600

#### Scenario: A deployment that migrates nothing still dumps

- **WHEN** `up` runs a second time with the same image
- **THEN** `backups/` gains one dump and no migration is applied

#### Scenario: The sixth dump removes the oldest

- **WHEN** `backups/` holds 5 dumps and a deployment writes a sixth
- **THEN** `backups/` holds 5 dumps: the new one and the 4 newest of the earlier ones

#### Scenario: A failed dump stops the deployment

- **WHEN** the dump step fails while tag `A` is running
- **THEN** `up` exits non-zero with one line naming the dump
- **AND** the migration step has not run, no `app` or `proxy` container was started or replaced, and tag `A` is still running

#### Scenario: No scheduled or off-site backup

- **WHEN** the tracked files under `deploy/` and `scripts/deploy/` are searched for a timer, a cron entry or a step that sends a dump to another host
- **THEN** nothing is found

### Requirement: Migrations run in a one-off container before the new app starts

`up` SHALL run the migrations (`cloud-map-storage` "Schema is managed by ordered migrations") in a one-off container of the image being deployed, as the owner role, before the new `app` container starts.

The one-off container SHALL be started on the stack's network and SHALL NOT be a service of either compose file. Its environment SHALL hold `MIGRATION_DATABASE_URL` and no other key of the secrets file, and that value SHALL NOT appear in an argument list.

A statement in a committed file under `db/migrations` that this step applies is a forward migration, whatever it holds, a `drop` or a `truncate` included (`0004_drop_ai_usage.sql` drops a table). It is not one of the operations of "Destructive database operations are not deployment steps". The step SHALL apply the files of the image's `db/migrations` and nothing else, and it runs after the dump of "A dump precedes every migration"; an empty database has no dump because it has no data.

When a migration fails, the deployment SHALL stop: the new `app` SHALL NOT start and the running version SHALL keep running.

#### Scenario: An empty database is migrated, then the app starts

- **WHEN** `up` runs against an empty database
- **THEN** every migration under `db/migrations` is recorded in `schema_migrations` before the `app` container starts

#### Scenario: A committed migration that drops a table is applied

- **WHEN** the first `up` against an empty database has finished
- **THEN** `schema_migrations` holds `0004_drop_ai_usage.sql`, and the database holds no table `ai_usage`

#### Scenario: The migration container holds only its URL

- **WHEN** the migration step of `up` starts its one-off container
- **THEN** the container is given `MIGRATION_DATABASE_URL` and no other key of the secrets file
- **AND** the value is in no argument list of a process the command starts

#### Scenario: A failed migration stops the deployment

- **WHEN** the migration step fails while tag `A` is running and tag `B` is being deployed
- **THEN** `up` exits non-zero with one line naming the migration step
- **AND** no `app` container of tag `B` was started, and tag `A` is still running
- **AND** the dump written before the migration is still in `backups/`

### Requirement: Destructive database operations are not deployment steps

No bundle command and no `pnpm deploy:*` command SHALL restore a dump, drop or truncate a database object, or roll a migration back. Applying the committed files of `db/migrations` in the migration step is none of these ("Migrations run in a one-off container before the new app starts"): this requirement is about what the commands and the stack files do themselves.

The operator's document SHALL describe the restore as a procedure the owner carries out by hand, with native commands. That no agent runs one of these operations, whatever the order or the authorisation, is `deployment-authorisation` (the rule on destructive database operations).

#### Scenario: No command restores, drops, truncates or rolls back

- **WHEN** the tracked files under `deploy/` and `scripts/deploy/` are searched for `pg_restore`, a `drop` or `truncate` statement, or a step that removes a row of `schema_migrations`
- **THEN** nothing is found
- **AND** `db/migrations` is not part of the search: its files are forward migrations

#### Scenario: The restore is in the operator's document, not in a command

- **WHEN** `package.json` and the bundle's `deploy` command are read
- **THEN** `package.json` holds no `deploy:*` script other than `deploy:build`, `deploy:bundle`, `deploy:ship`, `deploy:preflight`, `deploy:secrets`, `deploy:load`, `deploy:up`, `deploy:status`, `deploy:ca` and `deploy:tunnel`
- **AND** the `deploy` command has no subcommand other than `preflight`, `secrets`, `load`, `up`, `status` and `ca`
- **AND** `docs/engineering/deployment-operator.md` holds a section on restoring a dump

### Requirement: One secrets file on the server holds the deployment's configuration

A deployment's whole configuration on a server SHALL live in one file there, `secrets.env` in the deployment directory, with mode 600: the secrets and the two site settings. It SHALL hold these keys and no other:

- written by `secrets init`: `POSTGRES_PASSWORD` (the owner role), `APP_DB_PASSWORD` (`mindsprout_app`), `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` with the value `production`, and `LOG_LEVEL` with the value `info`;
- written by `secrets set`: the two site settings `SITE_ADDRESS` and `LISTEN`, and the app's ten keys: `ADMIN_USERNAME` (`account-auth` "The administrator is the account named by ADMIN_USERNAME"), `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `AI_CONTEXT_TOKENS`, `LOG_LEVEL` and `OTEL_EXPORTER_OTLP_ENDPOINT`, the address the app exports its traces to.

That is eighteen keys: `LOG_LEVEL` is in both lists. A command that names another key SHALL be refused ("secrets set writes one key to a secrets file that exists").

No service SHALL read the file whole. `deploy/compose.yaml` SHALL list each service's variables under `environment:`, filled from the file, which the bundle commands name to Compose with `--env-file`; no service SHALL have an `env_file`. Each container SHALL hold these keys of the file and no other:

| Container                       | Keys of the file in its environment                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| `db`                            | `POSTGRES_PASSWORD`                                                                 |
| `app`                           | `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the app's ten keys |
| the one-off migration container | `MIGRATION_DATABASE_URL`                                                            |
| `proxy`                         | `SITE_ADDRESS`                                                                      |

Two keys SHALL be in no container's environment:

- `APP_DB_PASSWORD`: the role-login step reads it on the server and passes it on standard input ("The owner role migrates and mindsprout_app serves");
- `LISTEN`: the bundle commands turn it into the published address and the choice of compose files ("Caddy listens on every interface or on loopback only, as LISTEN says").

So `app` never holds the owner role's credentials, and `proxy` never holds a model key or the encryption secret.

Four of the keys of `app` are always in the file, because `init` writes them: `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and `LOG_LEVEL`. The other nine are optional: one that the file lacks SHALL reach `app` empty or not at all, and `src/shared/env.ts` reads an empty value of an optional key as unset. `OTEL_EXPORTER_OTLP_ENDPOINT` is read by the tracing setup that `src/instrumentation.ts` starts, not by `src/shared/env.ts`: unset or empty, the exporter keeps its default address, port 4318 of the container's own loopback address, where nothing listens, so no trace leaves the container; set, the app exports to that address.

Every value in the file SHALL be single-quoted, so that neither Compose nor a shell expands a `$` in it or cuts it at a `#`.

Compose reads the file with its own parser, which takes a second statement from a line and reads a backslash before a closing quote as escaping it. So that Compose reads nothing the commands did not, a bundle command that reads the file SHALL first check it whole: every line SHALL be `KEY='value'`, with a key of capital letters, digits and underscores at the start of the line that does not begin with a digit, a value that is not empty and holds no single quote, no backslash and no line break, and nothing after the closing quote; the file SHALL hold no other line, no carriage return, no NUL byte, and no key twice. For a file of another shape the command SHALL exit non-zero with one line that names the number of the line and nothing of its content, and SHALL run no `docker` command.

The file SHALL be written only by `secrets init` and `secrets set`. It SHALL NOT be committed, it SHALL NOT travel in the bundle, and no command SHALL copy it off the server ("secrets list prints names only and no command discloses a value").

#### Scenario: Path and mode

- **WHEN** `secrets init` has run on a server whose deployment directory is `/opt/mindsprout`
- **THEN** `/opt/mindsprout/secrets.env` exists with mode 600

#### Scenario: Each service lists only its own keys

- **WHEN** `deploy/compose.yaml` is read
- **THEN** no service has an `env_file`, and `deploy/compose.yaml` itself holds no value of a key of the file
- **AND** the `environment:` of `db` names `POSTGRES_PASSWORD` and no other key of the file
- **AND** the `environment:` of `app` names `DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and the app's ten keys, and names none of `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `SITE_ADDRESS` and `LISTEN`
- **AND** the `environment:` of `proxy` names `SITE_ADDRESS` and no other key of the file

#### Scenario: The app container holds no credential of the owner role

- **WHEN** the rehearsal's stack is up and the names of the variables in the running `app` container's environment are listed
- **THEN** `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` are not among them

#### Scenario: The proxy holds the site address and no other key

- **WHEN** the rehearsal's stack is up and the names of the variables in the running `proxy` container's environment are listed
- **THEN** `SITE_ADDRESS` is among them, and none of the other seventeen keys of the secrets file is

#### Scenario: LISTEN and the app role's password reach no container

- **WHEN** the rehearsal's stack is up and the names of the variables in the environment of each of the three containers are listed
- **THEN** neither `LISTEN` nor `APP_DB_PASSWORD` is among them

#### Scenario: A file of another shape is refused whole

- **WHEN** a line of the secrets file is `SITE_ADDRESS='localhost'LISTEN='loopback:8443'`, from which Compose reads both keys, and a bundle command that runs Compose is called with `docker` a stub
- **THEN** the command exits non-zero with one line that names the line's number and holds neither `localhost` nor `loopback`, and the stub is not called
- **AND** the same holds for a line `LISTEN: 'loopback:8443'`, for a value that ends in a backslash, for a comment line, for a carriage return, and for a key that the file holds twice

#### Scenario: Compose reads from an accepted file what the commands read

- **WHEN** the secrets file passes the check, with values that hold `$`, `#`, `"`, `=`, `:`, blanks and bytes outside ASCII, and `docker compose config --environment` reads it through `--env-file` from an environment that holds none of its keys
- **THEN** Compose reads from the file its keys and no other, each with exactly the value between the quotes of its line

#### Scenario: The installed Compose parser is checked before each start

- **WHEN** all static file checks of `up` succeed, including on a later deployment or with `--tag`
- **THEN** before starting any container the command SHALL verify the installed Compose parser with a synthetic file of this dialect and the cleared environment, without exposing real configuration values
- **AND** a missing, extra or changed entry or failure to complete the check SHALL stop the command with one line naming Compose, without a value, leaving the running stack unchanged
- **AND** the check SHALL remove its temporary files and SHALL require neither a network nor a running stack

#### Scenario: A value with special characters reaches the app unchanged

- **WHEN** `secrets set OPENAI_API_KEY` wrote the value `made-up$value#4711` and the rehearsal's stack is deployed
- **THEN** a comparison run inside the `app` container finds that its `OPENAI_API_KEY` is exactly `made-up$value#4711`

#### Scenario: The file holds no key outside the list

- **WHEN** `secrets init` has run and `secrets set` has run for each of its twelve keys
- **THEN** `secrets list` prints the eighteen key names of the two lists above and no other

### Requirement: The secrets file is the only source of a key

Compose fills a variable from the environment of the process that runs it before it looks in the file named with `--env-file`. An agent's shell holds names such as `OPENAI_API_KEY` for its own tools, and a login profile on a server can export them. So a bundle command SHALL start every `docker` command with a cleared environment, `docker compose` and the commands that start the two one-off containers included. That environment SHALL hold these variables and no other:

- `PATH`, `HOME` and the variables whose names begin `DOCKER_`, with the values they have where the command runs;
- what the step sets itself: the published address ("Caddy listens on every interface or on loopback only, as LISTEN says"), the tag being deployed, and, for a command that starts a one-off container, the keys that "One secrets file on the server holds the deployment's configuration" gives that container, which the step reads from the secrets file.

The step SHALL assign such a key inside the cleared shell. Its value SHALL NOT be an argument of the command that clears the environment or of any other process ("Migrations run in a one-off container before the new app starts").

A variable of the shell that called the bundle command SHALL neither replace a key of the file nor fill one that the file lacks, whatever put it there: an agent's session, a login profile of the server, or the session a wrapper opens.

`pnpm deploy:build` and `pnpm deploy:bundle` are not covered: they build, pull and save on the development machine and start no container of the stack.

#### Scenario: A variable of the calling shell reaches no docker command

- **WHEN** a script test runs `up` from a shell that exports `OPENAI_API_KEY=made-up-shell-4711` and `DATABASE_URL=made-up-shell-4712`, the secrets file holds other values for both keys, and `docker` is a stub that records the environment and the arguments of each call
- **THEN** neither `made-up-shell-4711` nor `made-up-shell-4712` is in the environment or in the argument list of any `docker` call
- **AND** the environment of each call holds `PATH`, `HOME`, the variables whose names begin `DOCKER_` and what the step set itself, and no other variable

#### Scenario: The environment check receives the file's values, not the shell's

- **WHEN** the same script test runs, and the stub fills the variables of the environment check's container as Compose does, from its own environment first and then from the file named with `--env-file`
- **THEN** the environment check, built on the development machine the way the image builds it, receives the `DATABASE_URL` and the `OPENAI_API_KEY` of the secrets file

#### Scenario: A variable of the shell does not fill a key the file lacks

- **WHEN** the secrets file holds no `AI_PROVIDER`, the shell that runs `up` exports `AI_PROVIDER=openai-compatible`, and the same stub is in place
- **THEN** the environment check receives no `AI_PROVIDER`, or an empty one, and `up` prints its note for a missing `AI_PROVIDER`

#### Scenario: Every bundle command that runs docker clears the environment

- **WHEN** a script test runs each of `preflight`, `load`, `up`, `status` and `ca` from a shell that exports `OPENAI_API_KEY=made-up-shell-4711`, as a login profile on a server could
- **THEN** `made-up-shell-4711` is in the environment and in the argument list of no `docker` call of any of them

#### Scenario: The rehearsal's shell does not replace a key of the file

- **WHEN** the shell that runs the rehearsal's `up` exports `OPENAI_API_KEY=made-up-shell-4711`, and the secrets file holds `OPENAI_API_KEY` with the value `made-up$value#4711`
- **THEN** the `OPENAI_API_KEY` of the running `app` container is exactly `made-up$value#4711`

#### Scenario: A one-off container's key is no argument

- **WHEN** a script test runs `up` and the stub records the argument list of every process the command starts
- **THEN** the value of `MIGRATION_DATABASE_URL` in the secrets file is in none of them

### Requirement: Seven keys are secret keys and ten are plain settings

The secret keys SHALL be the five keys that hold a generated value, `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`, and the two keys that end in `_API_KEY`: `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`.

Every other key that `secrets set` writes SHALL be a plain setting, which is an address, a name or a number: `SITE_ADDRESS`, `LISTEN`, `ADMIN_USERNAME`, `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`, `AI_CONTEXT_TOKENS`, `LOG_LEVEL` and `OTEL_EXPORTER_OTLP_ENDPOINT`.

The value of a plain setting MAY be written in a command. The value of a secret key SHALL never be an argument of any process, SHALL never be logged and SHALL never be echoed, by a bundle command or by a command of the development machine. What an agent may say or ask for in its conversation is `deployment-authorisation` (the rule on the secrets file).

#### Scenario: A plain setting is written from an argument

- **WHEN** the secrets file exists and `./deploy secrets set AI_MODEL made-up-model` runs
- **THEN** the secrets file holds `AI_MODEL` with the value `made-up-model`

#### Scenario: A secret key with a value argument is refused before anything is read

- **WHEN** `./deploy secrets set OPENAI_API_KEY made-up-value-4711` runs with a line waiting on standard input
- **THEN** the command exits non-zero with one line that names `OPENAI_API_KEY` and not the value
- **AND** standard input was not read, and the secrets file is unchanged

#### Scenario: Both API keys are secret keys

- **WHEN** `./deploy secrets set ANTHROPIC_API_KEY made-up-value-4711` runs
- **THEN** the command exits non-zero with one line that names `ANTHROPIC_API_KEY`, and the secrets file is unchanged

#### Scenario: Each plain setting takes an argument

- **WHEN** `./deploy secrets set <KEY> <value>` runs for each of the ten plain settings with a value of that key's form
- **THEN** each run exits 0 and the secrets file holds that key with that value

### Requirement: secrets init generates values on the server and never replaces one

`secrets init` SHALL create the secrets file with mode 600 and SHALL write its seven keys:

- it SHALL generate `PROVIDER_KEY_ENCRYPTION_SECRET` on the server: 32 bytes from the server's random source, written as padded standard base64, 44 characters, the form `src/shared/env.ts` requires;
- it SHALL generate `POSTGRES_PASSWORD` and `APP_DB_PASSWORD` on the server: 32 random bytes each, written as 64 lowercase hexadecimal characters, which need no escaping in a URL or in the file;
- it SHALL write, on the server as well, `DATABASE_URL` as `postgres://mindsprout_app:<APP_DB_PASSWORD>@db:5432/mindsprout` and `MIGRATION_DATABASE_URL` as `postgres://mindsprout:<POSTGRES_PASSWORD>@db:5432/mindsprout`;
- it SHALL write `NODE_ENV` with the value `production` and `LOG_LEVEL` with the value `info`.

The owner role and the database are both named `mindsprout`. `deploy/compose.yaml` SHALL give `db` those two names, which are not secrets.

`init` SHALL be the only command that creates the secrets file. When the deployment directory is absent, `init` SHALL create it, with mode 700, before it creates the file. `init` and `pnpm deploy:ship` SHALL be the only commands that create the deployment directory ("deploy:ship copies the bundle to the target and unpacks it"). On site no `pnpm deploy:ship` runs and the bundle has to be unpacked before `init` can run: there the operator creates the directory by hand, with mode 700, as the operator's document says ("The operator's document is the one home for every step on a server"), and `init` finds it. No command SHALL create anything else on a server outside the deployment directory, except what Docker keeps for this Compose project: its images, containers, volumes and network.

No command SHALL send a generated value off the server, and none SHALL appear in the command's output.

`init` SHALL never replace a value that exists: replacing `PROVIDER_KEY_ENCRYPTION_SECRET` would make every stored user key unreadable. No command SHALL rotate a generated value: `secrets` SHALL have the subcommands `init`, `set` and `list` and no other. A generated value therefore cannot be repaired by a command, so `pnpm test:deploy` SHALL prove the formats above ("Script tests prove the bundle commands and the wrappers without Docker").

#### Scenario: A first init

- **WHEN** `secrets init` runs for a deployment directory that exists and holds no secrets file
- **THEN** the file exists with mode 600 and `secrets list` prints exactly `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`, `NODE_ENV` and `LOG_LEVEL`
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

- **WHEN** `secrets init` runs with `DEPLOY_DIR=/tmp/ms-target`, which does not exist
- **THEN** `/tmp/ms-target` exists with mode 700, and `/tmp/ms-target/secrets.env` exists with mode 600

#### Scenario: init leaves an existing deployment directory as it is

- **WHEN** `/tmp/ms-target` exists with mode 700 and holds `bundle/`, and `secrets init` runs with `DEPLOY_DIR=/tmp/ms-target`
- **THEN** the directory keeps its mode and its `bundle/`, and gains `secrets.env`

#### Scenario: init through the wrapper

- **WHEN** the target file holds `DEPLOY_TRANSPORT=local` and `DEPLOY_DIR=/tmp/ms-target`, `pnpm deploy:ship` has run, and `pnpm deploy:secrets init` runs
- **THEN** `/tmp/ms-target/secrets.env` exists with mode 600

#### Scenario: A second init changes nothing

- **WHEN** `secrets init` runs a second time
- **THEN** the secrets file is byte for byte what it was, and its mode is 600

#### Scenario: An existing encryption secret survives init

- **WHEN** the secrets file holds `PROVIDER_KEY_ENCRYPTION_SECRET` with the value `made-up-value-4711` and lacks `APP_DB_PASSWORD`, and `secrets init` runs
- **THEN** `PROVIDER_KEY_ENCRYPTION_SECRET` still has the value `made-up-value-4711`

#### Scenario: No command rotates a generated value

- **WHEN** the bundle's `deploy` command is read
- **THEN** the subcommands of `secrets` are `init`, `set` and `list`, and none replaces an existing value of one of the five keys that hold a generated value

### Requirement: secrets set writes one key to a secrets file that exists

`secrets set <KEY> [<value>]` SHALL write one key to the secrets file and SHALL change nothing else: the value is written under `<KEY>`, single-quoted, every other key stays as it was, and the file keeps mode 600. Where the value comes from is "secrets set takes its value from an argument, a DEPLOY_SECRET variable or standard input".

`set` SHALL write only to a secrets file that exists. When the deployment directory holds no secrets file, or does not exist, it SHALL refuse with one line that names `secrets init` and a non-zero exit, before it reads or asks for a value. It SHALL create neither the file nor the deployment directory: only `init` creates the file, and no command but `init` and `pnpm deploy:ship` creates the directory ("secrets init generates values on the server and never replaces one").

`set` SHALL write only the twelve keys that "One secrets file on the server holds the deployment's configuration" lists for it. Every other `<KEY>` SHALL be refused with one line that names the key and a non-zero exit, and the file SHALL stay unchanged:

- a key outside the closed list;
- each of the five keys that hold a generated value: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`;
- `NODE_ENV`, which only `init` writes.

`set` SHALL refuse a value it cannot write, with one line that names the key, a non-zero exit and an unchanged file. The line SHALL NOT hold the value of a secret key. Such a value is:

- an empty value;
- a value that holds a single quote, a backslash, a carriage return or a line break;
- a `SITE_ADDRESS` that is not a host name or an IP address. A value with a scheme or a port is neither;
- a `LISTEN` that is not `loopback:<port>` with a port from 1024 to 65535.

`set` SHALL change the file only. A running container keeps its environment until the next `up` ("A changed key takes effect at the next up").

#### Scenario: set before init is refused and creates nothing

- **WHEN** `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4711 ./deploy secrets set OPENAI_API_KEY` runs with `DEPLOY_DIR=/tmp/ms-target`, which does not exist
- **THEN** the command exits non-zero with one line that names `secrets init`, and `made-up-value-4711` is in no output
- **AND** `/tmp/ms-target` still does not exist

#### Scenario: set in a terminal before init asks for no value

- **WHEN** the deployment directory exists and holds no `secrets.env`, and `./deploy secrets set OPENAI_API_KEY` runs in a terminal with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment
- **THEN** the command exits non-zero with one line that names `secrets init`, shows no prompt and creates no `secrets.env`

#### Scenario: init, then set

- **WHEN** `secrets init` has run and `./deploy secrets set AI_MODEL made-up-model` then runs
- **THEN** the secrets file holds `AI_MODEL` with that value beside the seven keys `init` wrote, each unchanged, and its mode is 600
- **AND** `secrets list` names `AI_MODEL`

#### Scenario: An unknown key is refused

- **WHEN** `./deploy secrets set NOT_A_KEY made-up-value` runs
- **THEN** the command exits non-zero with one line naming `NOT_A_KEY`, and the secrets file is unchanged

#### Scenario: A generated key is refused

- **WHEN** `secrets set` runs for each of `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVIDER_KEY_ENCRYPTION_SECRET`, each with the value `made-up-value-4711` in its `DEPLOY_SECRET_` variable
- **THEN** each run exits non-zero with one line naming the key, the output does not hold `made-up-value-4711`, and the secrets file is unchanged

#### Scenario: NODE_ENV is not set by hand

- **WHEN** `./deploy secrets set NODE_ENV development` runs
- **THEN** the command exits non-zero with one line naming `NODE_ENV`, and the secrets file still holds `NODE_ENV` with the value `production`

#### Scenario: The log level can be changed

- **WHEN** `init` wrote `LOG_LEVEL` with the value `info` and `./deploy secrets set LOG_LEVEL warn` runs
- **THEN** the secrets file holds `LOG_LEVEL` with the value `warn`

#### Scenario: An empty value is refused

- **WHEN** `./deploy secrets set AI_MODEL ''` runs
- **THEN** the command exits non-zero with one line naming `AI_MODEL`, and the secrets file is unchanged

#### Scenario: A value that cannot be written literally is refused

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs with the value `made-up'value-4711` in `DEPLOY_SECRET_OPENAI_API_KEY`
- **THEN** the command exits non-zero with one line naming `OPENAI_API_KEY`, the output does not hold `made-up'value-4711`, and the secrets file is unchanged

#### Scenario: A dollar sign and a hash are written literally

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs with the value `made-up$value#4711` in `DEPLOY_SECRET_OPENAI_API_KEY`
- **THEN** the secrets file holds the line `OPENAI_API_KEY='made-up$value#4711'`

#### Scenario: A site address is a host name or an IP address

- **WHEN** `./deploy secrets set SITE_ADDRESS <value>` runs for each of `mindsprout.corp.example`, `10.0.0.5` and `localhost`
- **THEN** each run exits 0 and the secrets file holds `SITE_ADDRESS` with that value

#### Scenario: A site address with a scheme or a port is refused

- **WHEN** `./deploy secrets set SITE_ADDRESS <value>` runs for each of `https://mindsprout.corp.example` and `mindsprout.corp.example:8443`
- **THEN** each run exits non-zero with one line naming `SITE_ADDRESS`, and the secrets file is unchanged

#### Scenario: LISTEN takes a loopback port from 1024 to 65535

- **WHEN** `./deploy secrets set LISTEN <value>` runs for each of `loopback:1024`, `loopback:8443` and `loopback:65535`
- **THEN** each run exits 0 and the secrets file holds `LISTEN` with that value

#### Scenario: Another LISTEN is refused

- **WHEN** `./deploy secrets set LISTEN <value>` runs for each of `loopback:1023`, `loopback:65536`, `loopback:https`, `8443` and `0.0.0.0:8443`
- **THEN** each run exits non-zero with one line naming `LISTEN`, and the secrets file is unchanged

### Requirement: secrets set takes its value from an argument, a DEPLOY_SECRET variable or standard input

`secrets set <KEY>` SHALL take the value from the first of these sources that applies:

1. the command's second argument, `secrets set <KEY> <value>`, for a plain setting only. A secret key with a value argument SHALL be refused before anything is read ("Seven keys are secret keys and ten are plain settings");
2. the variable `DEPLOY_SECRET_<KEY>` of the command's environment, when it is set and not empty;
3. standard input: a prompt without echo when it is a terminal, otherwise its first line.

It SHALL NOT read a variable under the key's bare name: names such as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `AI_PROVIDER` are read by an agent's own tools and by the repository's local commands, and a value exported under them for a deployment would repoint those.

When no source gives a value, `set` SHALL refuse with one line that names the key and a non-zero exit, and SHALL leave the file unchanged.

#### Scenario: The argument wins over the variable

- **WHEN** `DEPLOY_SECRET_AI_MODEL=made-up-model-b ./deploy secrets set AI_MODEL made-up-model-a` runs
- **THEN** the secrets file holds `AI_MODEL` with the value `made-up-model-a`

#### Scenario: A value from the variable

- **WHEN** the secrets file exists and `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4711 ./deploy secrets set OPENAI_API_KEY` runs
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`
- **AND** `made-up-value-4711` is in no line of standard output or standard error, and in no argument list of a process the command starts

#### Scenario: A value from the prompt

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs in a terminal with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and the value `made-up-value-4711` is typed at the prompt
- **THEN** the typed characters are not echoed, and the secrets file holds `OPENAI_API_KEY` with that value

#### Scenario: The variable wins over the prompt

- **WHEN** `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4711 ./deploy secrets set OPENAI_API_KEY` runs in a terminal
- **THEN** no prompt is shown, and the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`

#### Scenario: The first line of a standard input that is not a terminal

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and a piped standard input whose lines are `made-up-value-4711` and `made-up-second-line`
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`, and `made-up-second-line` is nowhere in the file

#### Scenario: An empty variable counts as absent

- **WHEN** `DEPLOY_SECRET_OPENAI_API_KEY= ./deploy secrets set OPENAI_API_KEY` runs with a piped standard input whose first line is `made-up-value-4711`
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`

#### Scenario: No source of a value

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and a standard input that is not a terminal and holds no line
- **THEN** the command exits non-zero with one line naming `OPENAI_API_KEY`, and the secrets file is unchanged

#### Scenario: Nothing typed at the prompt

- **WHEN** `./deploy secrets set OPENAI_API_KEY` runs in a terminal with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and nothing is typed before the line ends
- **THEN** the command exits non-zero with one line naming `OPENAI_API_KEY`, and the secrets file is unchanged

#### Scenario: A variable under the key's bare name is not read

- **WHEN** `OPENAI_API_KEY=made-up-value-4711 ./deploy secrets set OPENAI_API_KEY` runs with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and a standard input that is not a terminal and holds no line
- **THEN** the command exits non-zero with one line naming `OPENAI_API_KEY`, and the secrets file is unchanged

### Requirement: The deploy:secrets set wrapper sends the value on standard input

`pnpm deploy:secrets set <KEY>` SHALL find the value on the development machine and SHALL send it to the bundle command `secrets set <KEY>` on standard input. The value, a plain setting's included, SHALL never be an argument of `ssh` or of another process. The wrapper SHALL never print or expand it.

It SHALL take the value from the first of these sources that applies:

1. a value argument, `pnpm deploy:secrets set <KEY> <value>`, for a plain setting only. With a secret key and a value argument the wrapper SHALL refuse with one line that names the key, before it starts the transport;
2. `--from-env <NAME>`, which reads the variable `<NAME>` of the development machine. When that variable is unset or empty the wrapper SHALL refuse with one line that names `<NAME>`, and SHALL NOT go on to the next source;
3. the variable `DEPLOY_SECRET_<KEY>` of the development machine, when it is set and not empty;
4. a prompt without echo, when standard input is a terminal.

With none of them it SHALL refuse with one line that names the key. A refusal of the wrapper SHALL run no bundle command and SHALL change nothing on the target. The wrapper SHALL NOT read a variable under the key's bare name.

The value the wrapper chose SHALL be the value the bundle command writes. The bundle command takes a `DEPLOY_SECRET_<KEY>` of its own environment before standard input, so the transport gives it no `DEPLOY_SECRET_` variable, with `local` as with `ssh` ("One transport function runs a bundle command on the target").

`--from-env` is how the DMXAPI key reaches the acceptance server: `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`, or the same for `ANTHROPIC_API_KEY` when the owner names that protocol. The command line names two variables and no value.

`pnpm deploy:secrets init` and `pnpm deploy:secrets list` are plain wrappers ("The wrappers add nothing to the bundle commands").

#### Scenario: A secret key from a named variable

- **WHEN** the target file holds `DEPLOY_TRANSPORT=local`, the secrets file exists, the shell holds `MADE_UP_SOURCE` with the value `made-up-value-4711`, and `pnpm deploy:secrets set OPENAI_API_KEY --from-env MADE_UP_SOURCE` runs
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`
- **AND** the command line holds two variable names and no value, and `made-up-value-4711` is in no line of standard output or standard error

#### Scenario: Over SSH the value travels on standard input

- **WHEN** the target's `DEPLOY_SSH` is `ops@acceptance.example`, `ssh` is a stub that records its arguments and its standard input, and `pnpm deploy:secrets set OPENAI_API_KEY --from-env MADE_UP_SOURCE` runs with `MADE_UP_SOURCE` holding `made-up-value-4711`
- **THEN** the arguments of the `ssh` process do not hold `made-up-value-4711`, and its standard input does
- **AND** the command it runs on the server is the bundle command `secrets set OPENAI_API_KEY`, with no value argument

#### Scenario: A plain setting from an argument travels on standard input too

- **WHEN** the same stub is in place and `pnpm deploy:secrets set AI_MODEL made-up-model` runs
- **THEN** `made-up-model` is in the standard input of the `ssh` process and not in its arguments

#### Scenario: A secret key with a value argument never leaves the machine

- **WHEN** the same stub is in place and `pnpm deploy:secrets set OPENAI_API_KEY made-up-value-4711` runs
- **THEN** the command exits non-zero with one line that names `OPENAI_API_KEY` and not the value
- **AND** no `ssh` process was started

#### Scenario: A named variable that is not set

- **WHEN** the shell holds no `MADE_UP_SOURCE`, it holds `DEPLOY_SECRET_OPENAI_API_KEY`, and `pnpm deploy:secrets set OPENAI_API_KEY --from-env MADE_UP_SOURCE` runs
- **THEN** the command exits non-zero with one line that names `MADE_UP_SOURCE`
- **AND** no bundle command ran and the secrets file is unchanged

#### Scenario: A named variable that is empty

- **WHEN** the shell holds `MADE_UP_SOURCE` with an empty value and `DEPLOY_SECRET_OPENAI_API_KEY` with the value `made-up-value-4712`, and `pnpm deploy:secrets set OPENAI_API_KEY --from-env MADE_UP_SOURCE` runs in a terminal
- **THEN** the command exits non-zero with one line that names `MADE_UP_SOURCE`, and shows no prompt
- **AND** no bundle command ran, and the secrets file does not hold `made-up-value-4712`

#### Scenario: The named variable wins over DEPLOY_SECRET

- **WHEN** the shell holds `MADE_UP_SOURCE=made-up-value-4711` and `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4712`, and `pnpm deploy:secrets set OPENAI_API_KEY --from-env MADE_UP_SOURCE` runs with the `local` transport
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`

#### Scenario: A value from DEPLOY_SECRET on the development machine

- **WHEN** `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4711 pnpm deploy:secrets set OPENAI_API_KEY` runs with the `local` transport
- **THEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711`, and that value is in no argument list of a process the wrapper starts

#### Scenario: A value from the prompt of the development machine

- **WHEN** `pnpm deploy:secrets set OPENAI_API_KEY` runs in a terminal with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and the value `made-up-value-4711` is typed at the prompt
- **THEN** the typed characters are not echoed, and the secrets file of the target holds `OPENAI_API_KEY` with that value

#### Scenario: No source on the development machine

- **WHEN** `OPENAI_API_KEY=made-up-value-4711 pnpm deploy:secrets set OPENAI_API_KEY` runs with no `DEPLOY_SECRET_OPENAI_API_KEY` in the environment and a standard input that is not a terminal
- **THEN** the command exits non-zero with one line naming `OPENAI_API_KEY`
- **AND** no bundle command ran and the secrets file is unchanged

### Requirement: secrets list prints names only and no command discloses a value

`secrets list` SHALL print the names of the keys in the secrets file and nothing of their values. No command SHALL print a secret value, in success or in failure, and no command SHALL copy the file off the server.

The owner keeps a copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server by reading the file there by hand, as the operator's document describes. No command SHALL make that copy; that no agent makes it is `deployment-authorisation` (the rule on the secrets file).

#### Scenario: List shows names

- **WHEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711` and `secrets list` runs
- **THEN** standard output holds the line `OPENAI_API_KEY`
- **AND** `made-up-value-4711` is in neither standard output nor standard error

#### Scenario: No command discloses a value

- **WHEN** the secrets file holds `OPENAI_API_KEY` with the value `made-up-value-4711` and `up` and `status` run, each to success and each to a failed step
- **THEN** `made-up-value-4711` is in no output of either

#### Scenario: The file stays on the server

- **WHEN** every wrapper has run with the `local` transport and `DEPLOY_DIR=/tmp/ms-target`
- **THEN** no file outside `/tmp/ms-target` holds the contents of `/tmp/ms-target/secrets.env`

#### Scenario: No command reads the encryption secret out

- **WHEN** the files under `deploy/bundle/` and `scripts/deploy/` are searched for a step that prints, copies or downloads the value of `PROVIDER_KEY_ENCRYPTION_SECRET`
- **THEN** nothing is found

### Requirement: The production platform AI is an intranet endpoint

The platform AI in production SHALL be the intranet model endpoint, supplied on site. On the acceptance server it is DMXAPI, which SHALL NOT be used in production. The operator's document and the runbook SHALL both say so. No command SHALL enforce it.

#### Scenario: The operator's document names the intranet endpoint

- **WHEN** `docs/engineering/deployment-operator.md` is read
- **THEN** it says to set the platform AI keys to the intranet model endpoint, and that DMXAPI is not a production provider

#### Scenario: The runbook names DMXAPI for the acceptance server only

- **WHEN** `docs/engineering/deployment.md` is read
- **THEN** it says that the acceptance server's platform AI is DMXAPI and that DMXAPI is not used in production

#### Scenario: No command checks for the provider

- **WHEN** the tracked files under `deploy/` and `scripts/deploy/` are searched for `dmxapi`, ignoring case
- **THEN** nothing is found

### Requirement: The target file names the server and holds no secret

The commands of the development machine that reach a target, which are `pnpm deploy:ship`, `pnpm deploy:tunnel` and the wrappers, SHALL read the target from `deploy/target.conf`, a file of `KEY=value` lines that holds these keys and no other, and no secret:

- `DEPLOY_SSH`: the SSH destination of the acceptance server. It is required for the `ssh` transport;
- `DEPLOY_DIR`: the deployment directory on the target, `/opt/mindsprout` when the key is absent;
- `DEPLOY_TRANSPORT`: `ssh` when the key is absent, or `local` ("One transport function runs a bundle command on the target");
- `DEPLOY_TUNNEL_PORT`: the port of "deploy:tunnel opens an SSH tunnel to the target's loopback port", 8443 when the key is absent. It SHALL be an integer from 1024 to 65535: the acceptance server's `LISTEN` holds the same port, and that is the range `secrets set` accepts for it ("secrets set writes one key to a secrets file that exists").

The site address and `LISTEN` are not keys of this file: they are settings of the secrets file on the server.

A missing file, a missing required key, an unknown key, a `DEPLOY_TRANSPORT` value other than `ssh` or `local`, a `DEPLOY_TUNNEL_PORT` that is not an integer from 1024 to 65535, or a line of another shape SHALL be refused: the command SHALL print one line and exit non-zero before anything runs on a target.

`.gitignore` SHALL ignore `deploy/target.conf`. `deploy/target.conf.example` SHALL be committed and SHALL hold example values only. The acceptance server's SSH destination and its address SHALL appear in no committed file.

Production has no target file: the operator works on the server.

#### Scenario: A complete target

- **WHEN** `deploy/target.conf` holds `DEPLOY_SSH=ops@acceptance.example` and no other line, and `pnpm deploy:status` runs
- **THEN** the bundle command `status` runs over SSH at `ops@acceptance.example`, with the deployment directory `/opt/mindsprout`

#### Scenario: A missing target

- **WHEN** `deploy/target.conf` does not exist and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `deploy/target.conf`, exits non-zero and runs nothing on any host

#### Scenario: The ssh transport needs a destination

- **WHEN** `deploy/target.conf` holds `DEPLOY_DIR=/opt/mindsprout` and no `DEPLOY_SSH`, and `pnpm deploy:up` runs
- **THEN** the command prints one line that names `DEPLOY_SSH`, exits non-zero and runs nothing on any host

#### Scenario: The local transport needs no destination

- **WHEN** `deploy/target.conf` holds `DEPLOY_TRANSPORT=local` and `DEPLOY_DIR=/tmp/ms-target` and no other line, and `pnpm deploy:preflight` runs
- **THEN** the target is accepted and the bundle command `preflight` runs

#### Scenario: An unknown transport

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_TRANSPORT=rsync` beside `DEPLOY_SSH`, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `DEPLOY_TRANSPORT`, exits non-zero and runs nothing on any host

#### Scenario: An unknown key

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_PORT=2222` beside `DEPLOY_SSH`, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `DEPLOY_PORT`, exits non-zero and runs nothing on any host

#### Scenario: A tunnel port that is not a number

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_TUNNEL_PORT=https` beside `DEPLOY_SSH`, and `pnpm deploy:tunnel` runs
- **THEN** the command prints one line that names `DEPLOY_TUNNEL_PORT`, exits non-zero and starts no `ssh` process

#### Scenario: A tunnel port outside the range of LISTEN

- **WHEN** `deploy/target.conf` holds the line `DEPLOY_TUNNEL_PORT=443` beside `DEPLOY_SSH`, and again with `DEPLOY_TUNNEL_PORT=65536`, and `pnpm deploy:tunnel` runs
- **THEN** each run prints one line that names `DEPLOY_TUNNEL_PORT`, exits non-zero and starts no `ssh` process

#### Scenario: The ends of the range are accepted

- **WHEN** `deploy/target.conf` holds `DEPLOY_TUNNEL_PORT=1024` beside `DEPLOY_SSH`, and again with `DEPLOY_TUNNEL_PORT=65535`, and `pnpm deploy:tunnel` runs against a stub `ssh`
- **THEN** each run forwards that port, and `./deploy secrets set LISTEN loopback:<port>` accepts the same two ports

#### Scenario: A line of another shape

- **WHEN** `deploy/target.conf` holds the line `ops@acceptance.example` with no key, and `pnpm deploy:preflight` runs
- **THEN** the command prints one line that names `deploy/target.conf`, exits non-zero and runs nothing on any host

#### Scenario: The target is ignored and its example is committed

- **WHEN** `deploy/target.conf` exists in the working tree
- **THEN** `git check-ignore deploy/target.conf` exits 0, and `git ls-files deploy/` lists `deploy/target.conf.example` and not `deploy/target.conf`
- **AND** `git status --porcelain` does not list `deploy/target.conf`

#### Scenario: The destination is in no committed file

- **WHEN** the tracked files are searched for the value that `DEPLOY_SSH` has in `deploy/target.conf`
- **THEN** nothing is found
- **AND** the `DEPLOY_SSH` of `deploy/target.conf.example` is a made-up destination, for example `ops@acceptance.example`

### Requirement: One transport function runs a bundle command on the target

One function SHALL run a bundle command on the target, with two transports, chosen by `DEPLOY_TRANSPORT` of the target file:

- `ssh`: the command runs on the SSH destination of the target, in `<DEPLOY_DIR>/bundle/` on the server;
- `local`: the command runs in `<DEPLOY_DIR>/bundle/` on the development machine. The script tests and the rehearsal use it.

The function SHALL pass these variables to the bundle command:

- `DEPLOY_DIR`, with either transport;
- `DEPLOY_EMULATED=1`, with `local` only ("preflight runs seven checks and changes nothing");
- `DEPLOY_REQUIRE_LOOPBACK=1`, with `ssh` only: the `ssh` transport only ever reaches the acceptance server ("up requires a loopback LISTEN over the ssh transport and stops proxy off loopback").

The function SHALL give the bundle command no variable whose name begins `DEPLOY_SECRET_`, with either transport: a `DEPLOY_SECRET_<KEY>` of the development machine SHALL NOT be in the environment of the bundle command, so the value a wrapper sends on standard input is the one the command takes ("The deploy:secrets set wrapper sends the value on standard input").

The function carries a whole bundle command and no single step of one. Every wrapper SHALL reach the target through it and by no other way. The commands of the development machine SHALL do nothing on a host other than the configured target.

#### Scenario: The ssh transport addresses only the target

- **WHEN** the target's `DEPLOY_SSH` is `ops@acceptance.example` and each wrapper, `pnpm deploy:ship` and `pnpm deploy:tunnel` run with the `ssh` transport
- **THEN** every `ssh` process they start has the destination `ops@acceptance.example`, and none has another

#### Scenario: Over ssh the command runs in the bundle directory of the server

- **WHEN** the target file holds `DEPLOY_SSH=ops@acceptance.example` and `DEPLOY_DIR=/srv/mindsprout`, `ssh` is a stub that records the command it is asked to run, and `pnpm deploy:status` runs
- **THEN** the recorded command runs `./deploy status` in `/srv/mindsprout/bundle/` with `DEPLOY_DIR=/srv/mindsprout` and `DEPLOY_REQUIRE_LOOPBACK=1`
- **AND** it sets no `DEPLOY_EMULATED`

#### Scenario: The local transport runs the command in a directory

- **WHEN** the target file holds `DEPLOY_TRANSPORT=local` and `DEPLOY_DIR=/tmp/ms-target`, and `pnpm deploy:status` runs
- **THEN** `./deploy status` runs in `/tmp/ms-target/bundle/` with `DEPLOY_DIR=/tmp/ms-target` and `DEPLOY_EMULATED=1`, and without `DEPLOY_REQUIRE_LOOPBACK`
- **AND** no `ssh` process was started

#### Scenario: No DEPLOY_SECRET variable crosses the transport

- **WHEN** the shell exports `DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4712`, and `pnpm deploy:secrets list` runs once with the `local` transport and once with the `ssh` transport against a stub `ssh` that records the command it is asked to run
- **THEN** the environment of the bundle command of the first run holds no variable whose name begins `DEPLOY_SECRET_`
- **AND** the command recorded in the second run sets none, and `made-up-value-4712` is in no argument of the `ssh` process

#### Scenario: No host is written into a command

- **WHEN** the files under `scripts/deploy/` are searched for a host name or an IP address other than `localhost`, the loopback addresses and the made-up names under `.example` that the tests use
- **THEN** nothing is found

### Requirement: The wrappers add nothing to the bundle commands

Each of `pnpm deploy:preflight`, `pnpm deploy:secrets`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca` SHALL read the target file, run the one bundle command of the same name on the target through the transport, with its arguments except those a wrapper consumes itself, and pass that command's output and exit status on. No step of a deployment SHALL be implemented on the development machine.

Two wrappers consume arguments and do one thing beside running the bundle command, each stated in its own requirement and neither a step of a deployment:

- `pnpm deploy:secrets set` consumes the value argument and `--from-env <NAME>`. It finds the value and sends it on standard input, and the bundle command it runs is `secrets set <KEY>` with no value argument ("The deploy:secrets set wrapper sends the value on standard input");
- `pnpm deploy:ca <file>` consumes `<file>`. The bundle command it runs is `ca`, and the wrapper writes the certificate it received to that file ("ca prints Caddy's root certificate").

Every other argument of a wrapper SHALL be passed on unchanged, as `--tag` of `pnpm deploy:up` is.

`pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship` and `pnpm deploy:tunnel` are not wrappers: they run no bundle command.

The wrappers, the other commands of the development machine and the script tests SHALL live in `scripts/deploy/`. The commands SHALL be shell, each reachable through a `package.json` script.

#### Scenario: One bundle command for one wrapper

- **WHEN** `ssh` is a stub that records each command it is asked to run, and `pnpm deploy:up --tag 0123456789ab` runs with the `ssh` transport
- **THEN** exactly one command is recorded: `./deploy up --tag 0123456789ab`

#### Scenario: A wrapper keeps the arguments it consumes

- **WHEN** `ssh` is the same stub, and `pnpm deploy:ca /tmp/ms-root.crt` and `pnpm deploy:secrets set AI_MODEL made-up-model` run with the `ssh` transport
- **THEN** the two recorded commands are `./deploy ca` and `./deploy secrets set AI_MODEL`
- **AND** neither `/tmp/ms-root.crt` nor `made-up-model` is in an argument of an `ssh` process

#### Scenario: The exit status and the output pass through

- **WHEN** the bundle command `preflight` prints one line naming the disk check and exits non-zero, and `pnpm deploy:preflight` ran it
- **THEN** `pnpm deploy:preflight` prints that line and exits non-zero

#### Scenario: Nothing of a deployment runs on the development machine

- **WHEN** `ssh` is the same stub, `docker` and `curl` of the development machine are stubs that record each call, and each of the six wrappers runs with the `ssh` transport
- **THEN** no call of `docker` and none of `curl` is recorded on the development machine

#### Scenario: The same command with either transport

- **WHEN** `pnpm deploy:load` runs once with the `ssh` transport against the stub and once with the `local` transport
- **THEN** both runs execute `./deploy load`, the first on the SSH destination and the second in the local directory

### Requirement: A command stops at its first failed step

Each bundle command and each command of the development machine SHALL stop at the first failed step, SHALL print a one-line reason that names the step, SHALL exit non-zero and SHALL NOT run a later step. No command SHALL print a secret, in the reason or anywhere else.

#### Scenario: A failed step ends the command

- **WHEN** the copy step of `pnpm deploy:ship` fails
- **THEN** the command prints one line naming the copy, exits non-zero and unpacks nothing

#### Scenario: The reason holds no secret

- **WHEN** the secrets file holds `APP_DB_PASSWORD` with the value `made-up-value-4711` and the role-login step of `up` fails
- **THEN** the one-line reason names the step and `made-up-value-4711` is in no output

### Requirement: preflight runs seven checks and changes nothing

`preflight` SHALL run these checks on the server, each as a named check:

1. architecture: the host is amd64. With `DEPLOY_EMULATED=1` a host of another architecture SHALL be a note in the output and not a failure: the rehearsal runs the stack under emulation;
2. Docker: Docker Engine is installed and its daemon answers the user without `sudo`;
3. Compose: the compose plugin is installed;
4. directory: the deployment directory exists and the user can write to it, or it does not exist and the user can create it under its nearest existing ancestor;
5. disk: the file system of the deployment directory has at least 10 GB free. While the directory does not exist, the file system is that of its nearest existing ancestor;
6. ports: the ports that `LISTEN` names are free or held by this stack. Those are 80 and 443 when `LISTEN` is absent, and the one loopback port when `LISTEN` is `loopback:<port>`. Without a secrets file the check SHALL be for 80 and 443, and its output SHALL say so;
7. `curl`: `curl` is installed.

A failed check SHALL end the command with one line that names the check and a non-zero exit. When every check passes the command SHALL exit 0. The command SHALL change nothing on the server: it creates no directory and no file, and installs nothing.

In a deployment `preflight` runs after the settings are written, so that its port check reads `LISTEN`: after `secrets init`, `secrets set` and `secrets list`, and before `load`. The documents give that order ("The operator's document is the one home for every step on a server", "The runbook covers the development machine and links to the operator's document").

`pnpm deploy:preflight` runs it on the target ("The wrappers add nothing to the bundle commands").

#### Scenario: Every check passes

- **WHEN** `preflight` runs on an amd64 server with Docker Engine, the compose plugin, `curl`, a writable deployment directory, 40 GB free on its file system and nothing on ports 80 and 443
- **THEN** the command exits 0 and the server's files and containers are what they were

#### Scenario: The wrong architecture

- **WHEN** the server reports the architecture `aarch64` and `DEPLOY_EMULATED` is not set
- **THEN** the command exits non-zero with one line naming the architecture check

#### Scenario: Another architecture under emulation is a note

- **WHEN** `pnpm deploy:preflight` runs with the `local` transport on an arm64 development machine
- **THEN** the output holds one line that names the architecture, and the architecture check does not fail the command
- **AND** the other six checks still run

#### Scenario: Docker needs sudo

- **WHEN** the user can reach the Docker daemon only with `sudo`
- **THEN** the command exits non-zero with one line naming the Docker check

#### Scenario: Docker without the compose plugin

- **WHEN** the server has Docker Engine and `docker compose version` fails there
- **THEN** the command exits non-zero with one line naming the Compose check, and installs nothing

#### Scenario: A deployment directory that does not exist yet passes

- **WHEN** `/opt/mindsprout` does not exist, the user can create it under `/opt`, the file system of `/opt` has 40 GB free, and `preflight` runs
- **THEN** the directory check and the disk check pass
- **AND** `/opt/mindsprout` still does not exist

#### Scenario: A deployment directory that cannot be created

- **WHEN** `/opt/mindsprout` does not exist and the user cannot write to `/opt`, its nearest existing ancestor
- **THEN** the command exits non-zero with one line naming the directory check
- **AND** `/opt/mindsprout` still does not exist

#### Scenario: A deployment directory that cannot be written

- **WHEN** `/opt/mindsprout` exists and the user cannot write to it
- **THEN** the command exits non-zero with one line naming the directory check

#### Scenario: Too little free space under the ancestor

- **WHEN** `/opt/mindsprout` does not exist and the file system of `/opt` has 9 GB free
- **THEN** the command exits non-zero with one line naming the disk check

#### Scenario: Too little free space

- **WHEN** the file system of the deployment directory has 9 GB free
- **THEN** the command exits non-zero with one line naming the disk check

#### Scenario: Exactly enough free space

- **WHEN** the file system of the deployment directory has 10 GB free
- **THEN** the disk check passes

#### Scenario: A port held by something else

- **WHEN** the secrets file holds no `LISTEN` and another process on the server listens on port 443
- **THEN** the command exits non-zero with one line naming the port check and port 443

#### Scenario: Ports held by this stack

- **WHEN** the secrets file holds no `LISTEN` and the stack's own `proxy` holds ports 80 and 443
- **THEN** the port check passes

#### Scenario: A loopback LISTEN names the one port to check

- **WHEN** the secrets file holds `LISTEN` with the value `loopback:8443`, other processes listen on ports 80, 443 and 8444, and nothing listens on 8443
- **THEN** the port check passes

#### Scenario: A loopback port held by something else

- **WHEN** the secrets file holds `LISTEN` with the value `loopback:8443` and another process listens on port 8443
- **THEN** the command exits non-zero with one line naming the port check and port 8443

#### Scenario: Without a secrets file the check is for 80 and 443

- **WHEN** the deployment directory holds no secrets file and `preflight` runs
- **THEN** the port check tests ports 80 and 443, and the output says that it did so because there is no secrets file

#### Scenario: curl is missing

- **WHEN** the server has no `curl` command
- **THEN** the command exits non-zero with one line naming the `curl` check

### Requirement: deploy:build builds from a clean tree and tags with the commit

`pnpm deploy:build` SHALL build the app image for `linux/amd64` as `mindsprout-app:<tag>`, where the tag is the first 12 characters of the commit it was built from. It SHALL pull the Postgres and Caddy images that `deploy/compose.yaml` pins, for `linux/amd64`, and give each its local tag ("Postgres and Caddy are the official images pinned by digest"). On the host-built path it SHALL build `.next` itself ("The build path is measured and the runbook records it").

It SHALL refuse a working tree for which `git status --porcelain` prints anything, that is a modified tracked file or an untracked file that is not ignored: one line, a non-zero exit, and no image built or tagged.

It SHALL read no target file and SHALL reach no server.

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

#### Scenario: The ignored target and bundles do not make the tree dirty

- **WHEN** `git status --porcelain` prints nothing and the working tree holds the ignored `deploy/target.conf` and a bundle in the ignored `deploy/out/`
- **THEN** `pnpm deploy:build` does not refuse

### Requirement: deploy:ship copies the bundle to the target and unpacks it

`pnpm deploy:ship` SHALL bring the bundle of the current commit's tag from `deploy/out/` to the target and unpack it into `<deployment directory>/bundle/`, replacing the bundle that was there. It SHALL, in this order:

1. refuse when `deploy/out/` holds no bundle of the current commit's tag: one line that names `pnpm deploy:bundle`, a non-zero exit, and nothing done on the target;
2. create the deployment directory, with mode 700, when it is absent;
3. copy the bundle to the target, over SSH with the `ssh` transport;
4. check the SHA-256 of the copy against the bundle's checksum file;
5. unpack the bundle into `<deployment directory>/bundle/`.

A failed copy, or a checksum that differs, SHALL stop the command with one line and a non-zero exit and SHALL leave the previous bundle in place.

After a successful run `<deployment directory>/bundle/` SHALL hold the entries of the new bundle and nothing of the previous one.

`pnpm deploy:ship` SHALL run no bundle command, SHALL load no image and SHALL start, stop or replace no container: `load` and `up` do that. It SHALL leave the secrets file, the stack files and `backups/` of the deployment directory as they were.

#### Scenario: The bundle is unpacked on the target

- **WHEN** `deploy/out/` holds the bundle of the current commit `A`, the target file holds `DEPLOY_TRANSPORT=local` and `DEPLOY_DIR=/tmp/ms-target`, and `pnpm deploy:ship` runs
- **THEN** `/tmp/ms-target/bundle/` holds `deploy`, `lib/`, `images.tar`, `compose.yaml`, `compose.http.yaml`, `Caddyfile`, `MANIFEST` and `DEPLOY.md`, and `MANIFEST` names the tag `A`

#### Scenario: ship creates the deployment directory

- **WHEN** `/tmp/ms-target` does not exist and `pnpm deploy:ship` runs with the `local` transport and `DEPLOY_DIR=/tmp/ms-target`
- **THEN** `/tmp/ms-target` exists with mode 700

#### Scenario: A new bundle replaces the previous one

- **WHEN** `/tmp/ms-target/bundle/` holds the bundle of tag `A`, and `pnpm deploy:ship` runs at commit `B`
- **THEN** `MANIFEST` in `/tmp/ms-target/bundle/` names the tag `B`, and the directory holds no entry that the bundle of tag `B` lacks

#### Scenario: No bundle of the current commit's tag

- **WHEN** the development machine is at commit `B`, `deploy/out/` holds only the bundle of tag `A`, and `pnpm deploy:ship` runs
- **THEN** the command exits non-zero with one line that names `pnpm deploy:bundle`
- **AND** nothing was copied, and the target is what it was

#### Scenario: A failed copy leaves the previous bundle

- **WHEN** `/tmp/ms-target/bundle/` holds the bundle of tag `A` and the copy of the bundle of tag `B` fails
- **THEN** the command exits non-zero with one line naming the copy
- **AND** `MANIFEST` in `/tmp/ms-target/bundle/` still names the tag `A`

#### Scenario: A checksum that differs leaves the previous bundle

- **WHEN** `/tmp/ms-target/bundle/` holds the bundle of tag `A`, and the SHA-256 of the copied bundle of tag `B` differs from its checksum file
- **THEN** the command exits non-zero with one line naming the checksum, and unpacks nothing
- **AND** `MANIFEST` in `/tmp/ms-target/bundle/` still names the tag `A`

#### Scenario: Shipping changes nothing else

- **WHEN** tag `A` is running, the deployment directory holds a secrets file and dumps, and `pnpm deploy:ship` brings the bundle of tag `B`
- **THEN** the secrets file, the stack files and `backups/` of the deployment directory are what they were, and tag `A` is still running

### Requirement: up deploys the tag of MANIFEST in eleven steps

`up` SHALL deploy the tag that `MANIFEST` of the unpacked bundle names, or an earlier tag given with `--tag <tag>`. It SHALL NOT take a tag from git or from the development machine. The image `mindsprout-app:<tag>` SHALL already be on the server: a tag whose image is not there SHALL be refused with one line that names the tag, and no image SHALL be pulled.

It SHALL run these steps in this order:

1. key check: every required key is present in the secrets file, by name and without reading a value out. Where a loopback `LISTEN` is required, the file's `LISTEN` is checked too ("up requires a loopback LISTEN over the ssh transport and stops proxy off loopback");
2. image check: `mindsprout-app:<tag>` and the two pinned images are on the server ("Images are built on the development machine and loaded on the server");
3. environment check ("up refuses an invalid environment before it changes anything");
4. start `db` and wait up to 120 s for its health check;
5. schema check ("Going back is starting the previous image");
6. dump ("A dump precedes every migration");
7. migrate ("Migrations run in a one-off container before the new app starts");
8. set the app role's login ("The owner role migrates and mindsprout_app serves");
9. start `app` and `proxy` with the app image of the tag being deployed;
10. listen check ("up requires a loopback LISTEN over the ssh transport and stops proxy off loopback");
11. wait up to 120 s until the health request answers with the status `ok`.

Steps 1 to 3 SHALL change nothing on the server: when one of them fails, no service of the stack is started or replaced, no dump is written and no migration runs. The one-off container of step 3 is removed when its check ends. When a step before step 9 fails, the running version SHALL keep running: its `app` and `proxy` containers are not touched.

When the health check of `db` has not passed after the 120 s of step 4, the command SHALL stop with one line that names the `db` step and SHALL exit non-zero. No dump SHALL be written and no migration SHALL run. `db` is left as the step left it: started, or recreated when its pinned image or its environment changed. Running `up` again is safe.

The required keys are the seven that `secrets init` writes and `SITE_ADDRESS`. When one is missing, the command SHALL stop before anything else runs, with one line that names the missing key.

`ADMIN_USERNAME` and `AI_PROVIDER` are not required. Without `ADMIN_USERNAME` the command SHALL print one line saying so and go on: the app runs with no admin designation. Without `AI_PROVIDER` it SHALL print one line saying so and go on: the app runs with `AI 未配置`.

When the health wait runs out, the command SHALL exit non-zero with one line naming the health check and SHALL leave the stack as it is. It SHALL roll nothing back.

`pnpm deploy:up` runs it on the target and passes `--tag` on ("The wrappers add nothing to the bundle commands").

#### Scenario: A missing required key stops before anything runs

- **WHEN** the secrets file lacks `DATABASE_URL` and `up` runs
- **THEN** the command exits non-zero with one line naming `DATABASE_URL`
- **AND** no dump was written, no migration ran and no container was started or replaced

#### Scenario: A missing site address stops before anything runs

- **WHEN** the secrets file holds the seven keys `init` wrote and no `SITE_ADDRESS`, and `up` runs
- **THEN** the command exits non-zero with one line naming `SITE_ADDRESS`
- **AND** no dump was written, no migration ran and no container was started or replaced

#### Scenario: A missing admin name is a note

- **WHEN** the secrets file holds the eight required keys and no `ADMIN_USERNAME`, and `up` runs
- **THEN** the output holds one line naming `ADMIN_USERNAME`, and the command goes on to the next step

#### Scenario: A missing provider is a note

- **WHEN** the secrets file holds the eight required keys and no `AI_PROVIDER`, and `up` runs
- **THEN** the output holds one line naming `AI_PROVIDER`, and the command goes on to the next step

#### Scenario: A database that never becomes healthy

- **WHEN** tag `A` is running, `up` deploys tag `B`, and the health check of `db` has not passed 120 s after step 4 started it
- **THEN** the command exits non-zero with one line naming the `db` step
- **AND** no dump was written, no migration ran, and no `app` or `proxy` container was started, stopped or replaced

#### Scenario: The steps run in their order

- **WHEN** a script test runs `up` against stubs that record each step
- **THEN** the recorded order is the key check, the image check, the environment check, the start of `db`, the schema check, the dump, the migration, the role login, the start of `app` and `proxy`, the listen check and the health request

#### Scenario: A deployment to an empty database

- **WHEN** `up` runs in the rehearsal against an empty database with `SITE_ADDRESS` `localhost` and `LISTEN` `loopback:8443`
- **THEN** it passes the key, image and environment checks, starts `db`, migrates, sets the app role's login, starts `app` and `proxy`, passes the listen check and exits 0 after the health request answered with the status `ok`

#### Scenario: A second deployment with the same image

- **WHEN** `up` runs again
- **THEN** it writes one dump, applies no migration and exits 0 after the health answer `ok`

#### Scenario: The tag is the one MANIFEST names

- **WHEN** `MANIFEST` of the unpacked bundle names the tag `0123456789ab` and `up` runs without `--tag`
- **THEN** the `app` container it starts runs the image `mindsprout-app:0123456789ab`

#### Scenario: The development machine's commit does not choose the tag

- **WHEN** the bundle of tag `A` is unpacked on the target, the development machine is at commit `B`, and `pnpm deploy:up` runs
- **THEN** the tag deployed is `A`

#### Scenario: Health never answers

- **WHEN** `app` and `proxy` were started and `/api/healthz` has not answered `ok` through Caddy after 120 s
- **THEN** the command exits non-zero with one line naming the health check
- **AND** the containers this run started are still there with the image of the tag being deployed, no dump was restored and no row of `schema_migrations` was removed

#### Scenario: A tag that is not on the server

- **WHEN** `up --tag C` runs and the server's daemon holds no image `mindsprout-app` with tag `C`
- **THEN** the command exits non-zero with one line naming the tag `C`
- **AND** no image was pulled, no dump was written, no migration ran and no container was started or replaced

### Requirement: up refuses an invalid environment before it changes anything

`/api/healthz` only pings the database: with an environment that the app rejects on its first account or AI request, health still answers `ok`. So before `up` starts or replaces a container, it SHALL run the environment check of the image being deployed ("The app image is linux/amd64 on Ubuntu 24.04") in a one-off container that is given the `app` service's environment, as `deploy/compose.yaml` and the secrets file define it. The command that starts that container runs with a cleared environment, like every `docker` command of a bundle command ("The secrets file is the only source of a key"): the check sees the file's values, and never a variable of the shell that called the command.

When the check names a field, `up` SHALL stop with one line that names the environment check and each invalid field, and no value, and SHALL exit non-zero. No dump SHALL be written, no migration SHALL run and no service of the stack SHALL be started or replaced; the running version SHALL keep running. The one-off container itself SHALL be removed when the check ends.

#### Scenario: An incomplete provider is refused before anything changes

- **WHEN** the secrets file holds the eight required keys, `AI_PROVIDER` with the value `openai-compatible` and `OPENAI_API_KEY`, and neither `OPENAI_BASE_URL` nor `AI_MODEL`, tag `A` is running, and `up` deploys tag `B`
- **THEN** the command exits non-zero with one line naming the environment check, `OPENAI_BASE_URL` and `AI_MODEL`
- **AND** no dump was written, no migration ran, no service of the stack was started or replaced, and tag `A` is still running

#### Scenario: A malformed encryption secret is refused

- **WHEN** the secrets file holds `PROVIDER_KEY_ENCRYPTION_SECRET` with the value `made-up-value-4711`, which is not the base64 of 32 bytes, and `up` runs
- **THEN** the command exits non-zero with one line naming `PROVIDER_KEY_ENCRYPTION_SECRET`, and `made-up-value-4711` is in no output

#### Scenario: A base URL that is not a URL is refused

- **WHEN** the secrets file holds `OPENAI_BASE_URL` with the value `made-up-not-a-url` and `up` runs
- **THEN** the command exits non-zero with one line naming the environment check and `OPENAI_BASE_URL`

#### Scenario: A generated file with a site address passes

- **WHEN** the secrets file is what `secrets init` generated, with `SITE_ADDRESS` and no other key set, and `up` runs
- **THEN** the environment check passes and the command goes on to start `db`

#### Scenario: The check sees what the app will see

- **WHEN** the one-off container of the environment check is started
- **THEN** its environment is the `app` service's: it holds `DATABASE_URL` and does not hold `MIGRATION_DATABASE_URL`
- **AND** its `DATABASE_URL` is the secrets file's, also when the shell that called the command exports another `DATABASE_URL`

### Requirement: up requires a loopback LISTEN over the ssh transport and stops proxy off loopback

The acceptance server has a public address, so a stack that is reached over the `ssh` transport SHALL listen on the loopback address only. Two steps of `up` hold that:

- step 1, the key check: when `DEPLOY_REQUIRE_LOOPBACK=1` is in the command's environment, `up` SHALL refuse a secrets file whose `LISTEN` is absent, with one line that names `LISTEN` and a non-zero exit, before anything on the server changes. The transport sets that variable for every bundle command it runs over `ssh` ("One transport function runs a bundle command on the target");
- step 10, the listen check: with a loopback `LISTEN`, after `app` and `proxy` have started, `up` SHALL check that every port a container of this project publishes is bound to `127.0.0.1`. Anything else SHALL stop the command with one line that names the listen check and a non-zero exit, and the command SHALL stop `proxy`: a stack that listens off loopback is not left running.

Without `DEPLOY_REQUIRE_LOOPBACK=1`, which is the operator on site, a file without `LISTEN` SHALL pass the key check, and the stack listens as "Caddy listens on every interface or on loopback only, as LISTEN says" defines for production. With `LISTEN` absent the listen check has nothing to check.

That no agent sets another `LISTEN` on the acceptance server, or publishes a port of the stack by other means, is `deployment-authorisation` (the loopback rule).

#### Scenario: Over ssh a file without LISTEN is refused

- **WHEN** the secrets file holds the eight required keys and no `LISTEN`, tag `A` is running, and `up` runs with `DEPLOY_REQUIRE_LOOPBACK=1`
- **THEN** the command exits non-zero with one line naming `LISTEN`
- **AND** no dump was written, no migration ran, no container was started or replaced, and tag `A` is still running

#### Scenario: The wrapper sets the requirement over ssh

- **WHEN** `ssh` is a stub that records the command it is asked to run and `pnpm deploy:up` runs with the `ssh` transport
- **THEN** the recorded command runs `./deploy up` with `DEPLOY_REQUIRE_LOOPBACK=1`

#### Scenario: On site a file without LISTEN is accepted

- **WHEN** the secrets file holds the eight required keys and no `LISTEN`, and a script test runs `./deploy up` without `DEPLOY_REQUIRE_LOOPBACK`
- **THEN** the key check passes, the published address the command sets is port 443 on every interface, and it names `compose.http.yaml` to Compose, which adds port 80

#### Scenario: Every published port on loopback passes

- **WHEN** the secrets file holds `LISTEN` with the value `loopback:8443`, and after the start of `app` and `proxy` the stub `docker` reports the one published port `127.0.0.1:8443`
- **THEN** the listen check passes and the command goes on to the health wait

#### Scenario: A port off loopback stops the proxy

- **WHEN** the secrets file holds `LISTEN` with the value `loopback:8443`, and after the start of `app` and `proxy` the stub `docker` reports a published port bound to `0.0.0.0`
- **THEN** the command exits non-zero with one line naming the listen check
- **AND** it ran a `docker` command that stops `proxy`, and sent no health request

### Requirement: The health request is sent on the server and verifies Caddy's certificate

`up`, in its last step, and `status` SHALL send the same health request:

- the bundle command SHALL send it on the server, with `curl`, to the published HTTPS port on the loopback address: port 443 when `LISTEN` is absent, `<port>` when `LISTEN` is `loopback:<port>`;
- it SHALL request `/api/healthz` with the site address as the server name, so the request passes through Caddy;
- it SHALL verify the served certificate against Caddy's root certificate, which the command reads from the `proxy` container for that request, the read `ca` performs ("ca prints Caddy's root certificate");
- it SHALL NOT skip verification, SHALL NOT need an earlier `ca`, SHALL change no trust store and SHALL resolve no name;
- it SHALL be the same request in both `LISTEN` modes;
- a certificate that does not verify, and a root certificate that cannot be read from `proxy`, SHALL count as no answer.

The development machine SHALL send no health request: `pnpm deploy:up` and `pnpm deploy:status` pass on what the bundle command found.

#### Scenario: The request in the loopback mode

- **WHEN** the secrets file holds `SITE_ADDRESS` `localhost` and `LISTEN` `loopback:8443`, and a script test runs `status` with a stub `curl` that records its arguments
- **THEN** the recorded request is for `/api/healthz` over HTTPS with the server name `localhost`, connects to `127.0.0.1` on port 8443, and names a file that holds the root certificate read from the `proxy` container as its only trusted root

#### Scenario: The request for a name, without resolving it

- **WHEN** the secrets file holds `SITE_ADDRESS` `mindsprout.corp.example` and no `LISTEN`, and the same script test runs `status`
- **THEN** the recorded request has the server name `mindsprout.corp.example` and connects to `127.0.0.1` on port 443
- **AND** the arguments give `curl` the address to connect to, so that it resolves no name

#### Scenario: The request for an IP address

- **WHEN** the secrets file holds `SITE_ADDRESS` `10.0.0.5` and no `LISTEN`, and the same script test runs `status`
- **THEN** the recorded request connects to `127.0.0.1` on port 443, not to `10.0.0.5`, and the certificate is verified for `10.0.0.5`

#### Scenario: Verification is never skipped

- **WHEN** the arguments of every `curl` call of `up` and `status` are recorded
- **THEN** none of them turns certificate verification off

#### Scenario: The health request needs no earlier ca

- **WHEN** the first `up` of the rehearsal runs and neither `ca` nor `pnpm deploy:ca` has ever run
- **THEN** it exits 0 after a health request whose certificate verified against the root certificate read from the `proxy` container
- **AND** no trust store of the machine was changed

#### Scenario: A certificate that does not verify is no answer

- **WHEN** `app` and `proxy` were started and, for 120 s, the certificate served on the loopback port does not verify against the root certificate read from the `proxy` container
- **THEN** `up` exits non-zero with one line naming the health check

#### Scenario: The development machine sends no request

- **WHEN** the target's `DEPLOY_SSH` is `ops@acceptance.example`, `ssh` and the development machine's `curl` are stubs, and `pnpm deploy:status` runs
- **THEN** no `curl` call is recorded on the development machine, and the health answer in the output is the one the bundle command printed

### Requirement: Going back is starting the previous image

`up --tag <previous>` SHALL run the same steps with the previous app image. It SHALL roll no migration back and SHALL restore no dump.

An image SHALL NOT be started against a schema newer than its own. In its schema check, after `db` is up and before the dump, `up` SHALL compare the names in `schema_migrations` with the files of `db/migrations` in the image being deployed. When the table holds a name that the image lacks, the command SHALL refuse:

- one line that names the schema check, and a non-zero exit;
- no dump written, and no `app` or `proxy` container started or replaced;
- the running version left running and `schema_migrations` unchanged.

A database without a `schema_migrations` table SHALL pass the check. Without the check the migration step would skip what is applied and the old image would start against the newer schema.

Going back across a migration is therefore a restore, which "Destructive database operations are not deployment steps" keeps out of the commands. The operator's document SHALL state this in its section on going back.

#### Scenario: Back to the previous image

- **WHEN** tag `B` is running, the app image of tag `A` is on the server, no migration ran since `A`, and `up --tag A` runs
- **THEN** the command exits 0 after the health answer `ok`, and `status` prints the tag `A`

#### Scenario: Going back never undoes a migration

- **WHEN** the deployment of tag `B` applied a migration that the image of tag `A` lacks, tag `B` is running, and `up --tag A` runs
- **THEN** the command exits non-zero with one line naming the schema check
- **AND** no dump was written, no `app` or `proxy` container was started or replaced, and tag `B` is still running
- **AND** the rows of `schema_migrations` are what they were before the command, and no dump was restored

#### Scenario: A schema the image knows passes the check

- **WHEN** every name in `schema_migrations` is a file of `db/migrations` in the image being deployed
- **THEN** the schema check passes and the command goes on to the dump

#### Scenario: The operator's document states when going back works

- **WHEN** the section on going back in `docs/engineering/deployment-operator.md` is read
- **THEN** it says that `up --tag` refuses when a migration ran since that image, and that going back across a migration is a restore that loses newer data

### Requirement: status reports the running deployment

`status` SHALL print the running tag, the state of each of the three services, the published addresses and the answer of the health request ("The health request is sent on the server and verifies Caddy's certificate"). It SHALL change nothing on the server and SHALL print no secret.

`status` SHALL send the health request once. It SHALL NOT wait and SHALL NOT retry. Its exit status SHALL say whether the deployment is healthy:

- 0: the three services run and the health answer is `ok`;
- 1, with one line saying that no deployment is running: the project has no container, as on a server where no `up` has started one. No health request is sent;
- 1, with the tag, the state of each service, the published addresses and the health answer `no answer`: a service does not run, or the health request got no `ok` ("The health request is sent on the server and verifies Caddy's certificate").

A non-zero `status` is a report and not a failed step of a deployment. `status` is the command an agent runs after another command failed, also before any `up` has run, and the agent reports its output whatever the exit status (`deployment-authorisation` "An agent opens no shell on a server beyond the commands and changes nothing outside the deployment directory").

A deployment SHALL count as accepted by `status` only when `status` exits 0 (`release-regression` "A later deployment is accepted by deploy:status").

`pnpm deploy:status` runs it on the target and passes its exit status on ("The wrappers add nothing to the bundle commands").

#### Scenario: A healthy stack

- **WHEN** tag `A` was deployed with `LISTEN` `loopback:8443` and `status` runs
- **THEN** the output holds the tag `A`, a state for each of `app`, `db` and `proxy`, the one published address `127.0.0.1:8443`, and the health answer `ok`
- **AND** the command exits 0

#### Scenario: No deployment is running

- **WHEN** `pnpm deploy:ship`, `secrets init` and `load` have run on a server, no `up` has run, and `status` runs
- **THEN** it prints one line saying that no deployment is running and exits 1
- **AND** it sent no health request

#### Scenario: A service that does not run

- **WHEN** tag `A` was deployed, the `app` container has stopped, and `status` runs
- **THEN** it prints the tag `A`, a state for each of the three services, that of `app` not running, the published address and the health answer `no answer`, and exits 1

#### Scenario: Health gives no answer and status does not wait

- **WHEN** the three services run, the health request gets no `ok`, and `status` runs
- **THEN** it prints the health answer `no answer` and exits 1 after that one request

#### Scenario: A root certificate that cannot be read

- **WHEN** the `db` and `app` containers run, the `proxy` container is absent, and `status` runs
- **THEN** it prints the states, `proxy` among them as absent, and the health answer `no answer`, and exits 1

#### Scenario: Status changes nothing

- **WHEN** `status` has run
- **THEN** the containers, the secrets file and `backups/` are what they were

#### Scenario: Status through the wrapper

- **WHEN** the rehearsal's stack runs tag `A` and `pnpm deploy:status` runs with the `local` transport
- **THEN** its output holds the tag `A` and the health answer `ok`, and it exits 0

### Requirement: A changed key takes effect at the next up

`secrets set` SHALL change the secrets file only: a running container keeps the environment it was created with. The next `up` SHALL apply a changed key: it SHALL run the same steps and SHALL recreate each container whose environment changed. To change a key and no version, the tag deployed is the running one: plain `up` when `MANIFEST` names it, `up --tag <running tag>` otherwise.

The operator's document and the runbook SHALL each have a section for changing a key.

Whether a key update needs the owner's order or is covered by the standing authorisation is `deployment-authorisation` (the order rule and the standing authorisation).

#### Scenario: set alone changes no container

- **WHEN** tag `A` runs in the rehearsal with `LOG_LEVEL` `info`, and `./deploy secrets set LOG_LEVEL warn` has run
- **THEN** the secrets file holds `LOG_LEVEL` with the value `warn`, and the `LOG_LEVEL` of the running `app` container is still `info`

#### Scenario: up applies the key

- **WHEN** `up` then runs from the bundle of tag `A`
- **THEN** it exits 0 after the health answer `ok`, and the `LOG_LEVEL` of the running `app` container is `warn`
- **AND** `status` prints the tag `A`, and `schema_migrations` gained no row

#### Scenario: Both documents have the section

- **WHEN** `docs/engineering/deployment-operator.md` and `docs/engineering/deployment.md` are read
- **THEN** each has a section on changing a key, whose steps are `secrets set` and then `up`, with bundle commands in the first and the wrappers in the second

### Requirement: deploy:tunnel opens an SSH tunnel to the target's loopback port

`pnpm deploy:tunnel` SHALL open an SSH tunnel from `127.0.0.1:<port>` of the development machine to the same port of the target's loopback address, where `<port>` is `DEPLOY_TUNNEL_PORT` of the target file, and SHALL keep it open until it is interrupted. It SHALL listen on no other address of the development machine.

It SHALL run no bundle command and SHALL change nothing on the target. It is how the acceptance server's site is opened: with `LISTEN=loopback:<port>` on the server and the same `<port>` in the target file, the site is `https://localhost:<port>` on the development machine.

With the `local` transport there is no SSH destination: the command SHALL exit non-zero with one line and SHALL start no `ssh` process.

#### Scenario: The default port

- **WHEN** the target file holds `DEPLOY_SSH=ops@acceptance.example` and no `DEPLOY_TUNNEL_PORT`, `ssh` is a stub that records its arguments, and `pnpm deploy:tunnel` runs
- **THEN** the one `ssh` process has the destination `ops@acceptance.example` and forwards `127.0.0.1:8443` of the development machine to `127.0.0.1:8443` of the server
- **AND** it is asked to run no command on the server

#### Scenario: A port from the target file

- **WHEN** the target file holds `DEPLOY_TUNNEL_PORT=9443` beside `DEPLOY_SSH`, and `pnpm deploy:tunnel` runs
- **THEN** the `ssh` process forwards `127.0.0.1:9443` of the development machine to `127.0.0.1:9443` of the server

#### Scenario: The tunnel stays until it is interrupted

- **WHEN** `pnpm deploy:tunnel` is running and receives an interrupt
- **THEN** the `ssh` process ends and the command exits

#### Scenario: The local transport has no tunnel

- **WHEN** the target file holds `DEPLOY_TRANSPORT=local` and `pnpm deploy:tunnel` runs
- **THEN** the command exits non-zero with one line, and no `ssh` process was started

### Requirement: Script tests prove the bundle commands and the wrappers without Docker

`pnpm test:deploy` SHALL test the bundle commands and the commands of the development machine with the `local` transport, against a local directory in place of a server, and SHALL need no Docker: a stub stands for `docker`, and for `ssh` where a wrapper is tested. It SHALL prove at least:

- target parsing and its refusals: a missing file, a missing `DEPLOY_SSH` with the `ssh` transport, an unknown key, an unknown transport, a tunnel port that is not an integer from 1024 to 65535 and a line of another shape;
- preflight: each failed check names itself; less than 10 GB free fails; a deployment directory that does not exist passes the directory check when the user can create it, fails it otherwise, and is not created; `DEPLOY_EMULATED=1` turns the architecture failure into a note; the port check follows `LISTEN`, with a loopback `LISTEN` it is for the one port, and without a secrets file it is for 80 and 443 and says so;
- `secrets init`: creates a mode-600 file with its seven keys, creates an absent deployment directory with mode 700, never replaces a value, and generates values in their formats: the file it writes is accepted by the real `loadEnv` of `src/shared/env.ts` as the `app` service's environment, and the encryption secret decodes to 32 bytes;
- `secrets set` and `secrets list`:
  - they put no secret value in standard output, standard error or an argument list;
  - `set` takes a plain setting as an argument and refuses an argument for a secret key; the `DEPLOY_SECRET_<KEY>` variable wins over standard input, and a variable under the key's bare name is not read;
  - `set` refuses a key outside the list, each of the five generated keys and `NODE_ENV`; an empty value and a value with a single quote; a malformed `SITE_ADDRESS` and a malformed `LISTEN`; a call with no source of a value; and a call before `init`, which creates nothing;
  - a value with `$` and `#` is written literally;
- the `pnpm deploy:secrets set` wrapper: it reads `--from-env`, then `DEPLOY_SECRET_<KEY>`, sends the value on standard input and puts it in no argument of the stubbed `ssh`; it refuses a secret key with a value argument and a named variable that is unset or empty, without going on to `DEPLOY_SECRET_<KEY>`, and starts no transport for either;
- the wrappers and the transport: a wrapper runs one bundle command with its arguments, except the value argument and `--from-env` of `set` and the `<file>` of `pnpm deploy:ca`, which it keeps, and passes the output and the exit status on; over `ssh` the command runs in `<DEPLOY_DIR>/bundle/` with `DEPLOY_REQUIRE_LOOPBACK=1`, and with `local` it runs with `DEPLOY_EMULATED=1`; with either, the command receives no `DEPLOY_SECRET_` variable;
- the cleared environment: a bundle command starts every `docker` command with it ("The secrets file is the only source of a key");
- the environment check, built on the development machine the way the image builds it: it accepts a valid environment, names the fields of an incomplete provider and prints no value;
- `pnpm deploy:build`: refuses a dirty tree, a modified tracked file and an untracked file that is not ignored alike; refuses a pinned reference without a digest; and on the host-built path deletes `.next` and builds it itself;
- `pnpm deploy:bundle`: refuses a dirty tree; refuses when an image of the tag is absent, and names `pnpm deploy:build`; writes exactly the entries of "The bundle holds a fixed list of entries and nothing else", with no secrets file, no target file, no key and nothing of `.git`; writes the checksum file; refuses a tag whose bundle or checksum file is in `deploy/out/` and leaves both as they are; leaves neither file when it fails;
- `pnpm deploy:ship`: refuses without a bundle of the tag; creates the deployment directory with mode 700; stops when the copy fails or the checksum differs, and leaves the previous bundle;
- `load`: stops when `images.tar` does not match `MANIFEST` and when a tag is missing after the load, and leaves the stack files that were there; puts the three stack files in the deployment directory byte for byte;
- `up`:
  - refuses when a required key is missing, `SITE_ADDRESS` among them, and, with `DEPLOY_REQUIRE_LOOPBACK=1`, when `LISTEN` is absent; prints its note without `ADMIN_USERNAME` or `AI_PROVIDER` and goes on;
  - deploys the tag of `MANIFEST`; refuses a tag whose image is absent and a missing pinned image, and pulls nothing;
  - refuses when the environment check names a field, an incomplete provider among the cases, before anything changes;
  - refuses in the schema check when `schema_migrations` holds a name the image lacks: with a recorded migration of tag `B` that the image of tag `A` lacks, `up --tag A` writes no dump, starts nothing, removes no row and restores nothing;
  - stops, naming the `db` step, when the health check of `db` has not passed after 120 s, and touches neither `app` nor `proxy`;
  - stops when the dump or the migration step fails and starts nothing; gives the migration container `MIGRATION_DATABASE_URL` and no other key;
  - lets no variable of the calling shell reach a `docker` command or the environment check: with `OPENAI_API_KEY` and `DATABASE_URL` exported in the shell, neither value is in the environment or the arguments of a `docker` call, and the environment check receives the secrets file's values;
  - sets the published address from `LISTEN` and names `compose.http.yaml` to Compose only when `LISTEN` is absent; stops `proxy` when a published port is not on loopback;
  - sends the health request to the loopback address with the site address as the server name; exits non-zero when the health wait runs out or the certificate does not verify, and rolls nothing back;
  - names the dump as "A dump precedes every migration" defines, writes it with mode 600 into a `backups/` of mode 700, and keeps 5 dumps;
- `status` and `ca`: `status` exits 0 for a healthy stack; with no container it prints one line and exits 1; with a service that does not run, no health answer or an unreadable root certificate it prints `no answer`, exits 1 and does not wait; `ca` without a `proxy` container exits non-zero with one line naming `proxy`, and `pnpm deploy:ca` then writes no file;
- `pnpm deploy:tunnel`: forwards the port of the target file between the two loopback addresses and refuses the `local` transport;
- every bundle command runs with a `PATH` that holds no `node`, no `pnpm` and no `git`.

The tests SHALL use made-up values for secrets and SHALL assert that each appears in no output and no argument list. A test may read a secrets file that it generated itself in its own temporary directory.

#### Scenario: The tests run without Docker

- **WHEN** `pnpm test:deploy` runs on a machine where no `docker` command exists
- **THEN** it exits 0

#### Scenario: The tests touch no server

- **WHEN** `pnpm test:deploy` runs
- **THEN** no `ssh` connection to another host is opened and nothing outside the test's own temporary directories is written

#### Scenario: A broken refusal fails the tests

- **WHEN** `pnpm deploy:build` is changed so that it accepts a dirty tree and `pnpm test:deploy` runs
- **THEN** it exits non-zero

#### Scenario: A leaked value fails the tests

- **WHEN** `secrets set` is changed so that it prints the value it was given for a secret key and `pnpm test:deploy` runs
- **THEN** it exits non-zero

#### Scenario: A bundle command that needs node fails the tests

- **WHEN** a step of `up` is changed so that it calls `node` and `pnpm test:deploy` runs
- **THEN** it exits non-zero

#### Scenario: A bundle with an entry outside the list fails the tests

- **WHEN** `pnpm deploy:bundle` is changed so that it adds `deploy/target.conf` to the bundle and `pnpm test:deploy` runs
- **THEN** it exits non-zero

### Requirement: CI runs the script tests

`pnpm test:deploy` SHALL run as a step of the `Unit + contract tests` job (`layer2-unit-tests`) in `.github/workflows/ci.yml`, a job that the required check `All checks passed` aggregates. The step SHALL land in a task of its own, right after the task that creates `pnpm test:deploy` and before every other task that adds a command, so that each of those is gated. In `tasks.md` these are 3.5 and 3.1a.

#### Scenario: The step exists

- **WHEN** `.github/workflows/ci.yml` is read
- **THEN** the job `layer2-unit-tests` has a step that runs `pnpm test:deploy`, and the job `all-checks-passed` lists `layer2-unit-tests` under `needs`

#### Scenario: A failing script test fails the required check

- **WHEN** a pull request makes a test of `pnpm test:deploy` fail
- **THEN** the `Unit + contract tests` job fails and `All checks passed` fails

### Requirement: The rehearsal proves the whole deployment locally

The rehearsal SHALL run the whole flow on the development machine with the `local` transport and Docker, from the bundle, in a deployment directory outside the repository, with `SITE_ADDRESS=localhost` and a loopback `LISTEN`: `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:secrets init`, `set` and `list`, `pnpm deploy:preflight`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`, in that order. The bundle commands SHALL run there with a `PATH` that holds no `node`, no `pnpm` and no `git`.

It SHALL prove:

- the image builds for `linux/amd64`;
- the stack starts from the loaded local tags;
- `/api/healthz` answers `ok` through Caddy over HTTPS, with a certificate that names `localhost` and chains to Caddy's root, the file `pnpm deploy:ca` wrote;
- no response carries `Strict-Transport-Security`;
- the one published port is on `127.0.0.1`, and `app` and `db` publish no port on the host;
- each container holds only its own keys of the secrets file, and a key exported in the shell that runs the rehearsal does not replace the file's;
- sign-up and a saved map work in a browser that accepts the certificate only through the fetched root (below);
- a second `up` writes a dump and migrates nothing;
- a changed key reaches `app` after `up`.

The browser of the rehearsal SHALL run in an isolated profile and SHALL accept the site's certificate only through the root certificate in the file `pnpm deploy:ca` wrote. Either that file is the only root added to the profile, or, where the browser takes no root for one profile, the served chain is first verified against that file as the only trusted root and the browser is then started with a pin on the public key of a certificate of that verified chain. It SHALL NOT run with an option that accepts every certificate, and the rehearsal SHALL change no trust store of the development machine. A page whose certificate is not accepted this way SHALL fail to load.

The rehearsal needs every command except `pnpm deploy:tunnel`, which refuses the `local` transport. Its output SHALL be the evidence of the task that finishes `up`, 3.4b in `tasks.md`, which lands after every other command the rehearsal runs; `pnpm deploy:tunnel` may land before or after it. No earlier task SHALL claim a result of the running stack.

Neither the rehearsal nor `pnpm test:deploy` tests these three things:

- the `ssh` transport against a real server;
- an event stream through Caddy with a real model;
- loading the images into a daemon that never pulled them: the rehearsal loads into the daemon that built them.

The acceptance deployment proves them, and none is reported as proven before it (`release-regression` "The acceptance deployment is the agent's steps in one session").

This change does not prove production itself. Its host, its mode without `LISTEN` on ports 80 and 443, with the HTTP redirect and a name or an IP address as the site address, and its intranet model endpoint are exercised only by the build checks of "Caddy listens on every interface or on loopback only, as LISTEN says" and "Caddy serves HTTPS with its internal CA", and by the deployment on site. The rehearsal publishes no HTTP port and checks no redirect. No task of this change SHALL report them as proven, and the operator's document SHALL list them under `## Known Limitations` ("The operator's document is the one home for every step on a server").

#### Scenario: The flow starts from the bundle, outside the repository

- **WHEN** the rehearsal runs
- **THEN** its deployment directory is not inside the repository's working tree, and holds the bundle that `pnpm deploy:ship` unpacked
- **AND** the stack files it runs with are the ones `load` copied from that bundle, and the images are the ones `load` loaded from its `images.tar`

#### Scenario: No node, pnpm or git for the bundle commands

- **WHEN** the rehearsal runs a bundle command
- **THEN** the `PATH` of that command holds no `node`, no `pnpm` and no `git`

#### Scenario: Health through Caddy on localhost

- **WHEN** the rehearsal's stack is up with `LISTEN` `loopback:8443` and `https://localhost:8443/api/healthz` is requested with the file `pnpm deploy:ca` wrote as the only trusted root
- **THEN** the answer is 200 with the status `ok` and the certificate verifies

#### Scenario: The steps run in the order of a deployment

- **WHEN** the log of the rehearsal is read
- **THEN** `pnpm deploy:secrets init` and every `pnpm deploy:secrets set` ran after `pnpm deploy:ship` and before `pnpm deploy:preflight`, and `pnpm deploy:load` ran after `pnpm deploy:preflight`
- **AND** the port check of that `preflight` was for the one loopback port of `LISTEN`

#### Scenario: No response carries HSTS and no HTTP port is published

- **WHEN** the rehearsal's stack is up with `LISTEN` `loopback:8443` and `https://localhost:8443/` is requested
- **THEN** the answer carries no `Strict-Transport-Security` header
- **AND** Docker lists no published HTTP port for the project, and the rehearsal's evidence reports no redirect

#### Scenario: Sign-up and a saved map

- **WHEN** a browser opens `https://localhost:8443`, registers an account, creates a map and reloads the page
- **THEN** the map is there after the reload

#### Scenario: The browser accepts the certificate through the fetched root only

- **WHEN** the rehearsal's browser is started
- **THEN** it runs in a profile of its own and accepts the certificate served at `https://localhost:8443` through the file `pnpm deploy:ca` wrote: as the profile's only added root, or by a pin taken from the chain that was verified against that file
- **AND** no option accepts every certificate, and no trust store of the development machine has changed
- **AND** started the same way from another root certificate, or with a pin that is not of the served chain, it fails to load `https://localhost:8443`

#### Scenario: The second run

- **WHEN** `pnpm deploy:up` runs a second time in the rehearsal
- **THEN** `backups/` in the rehearsal's deployment directory gains one dump and `schema_migrations` gains no row

#### Scenario: A changed key reaches the app

- **WHEN** `pnpm deploy:secrets set LOG_LEVEL warn` and then `pnpm deploy:up` run in the rehearsal
- **THEN** the `LOG_LEVEL` of the running `app` container is `warn`

#### Scenario: The rehearsal uses neither SSH nor a model

- **WHEN** the rehearsal runs
- **THEN** no `ssh` process is started and no request is sent to a model endpoint

#### Scenario: Production's mode is exercised by the build checks only

- **WHEN** the evidence of this change is read
- **THEN** no task reports a running stack that listens on ports 80 and 443 or a served HTTP redirect, and the mode without `LISTEN` appears only in `docker compose config` and in Caddy's validation of the Caddyfile

### Requirement: The deployment commands are in the rules file and its mirror

Each of these eleven commands SHALL be a `package.json` script and SHALL have a row in the daily commands table of `AGENTS.md`: `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:preflight`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status`, `pnpm deploy:secrets`, `pnpm deploy:ca`, `pnpm deploy:tunnel` and `pnpm test:deploy`.

The names SHALL be `deploy:*` and not `release:*`: `release` already names the changesets workflow that versions packages.

The bundle commands are not commands of the repository's workflow. None SHALL be a `package.json` script and none SHALL have a row in the daily commands table. An agent of the development machine runs a bundle command only through its wrapper, which is a `package.json` script (`deployment-authorisation` "Agents deploy to the acceptance server under the owner's standing authorisation until this change is archived"), so the rule of `AGENTS.md` that all commands route through `package.json` scripts SHALL stay true. On site there is no repository.

The Verification Matrix of `AGENTS.md` SHALL gain a row for a deployment: verified with `pnpm deploy:status`, the evidence being the running tag and the health answer through Caddy. `constraints.yaml` `verification` SHALL mirror that row with the same command and evidence.

The limits `AGENTS.md` must stay within, and the owner's acceptance of each edit to it, are `deployment-authorisation` (the write guard's limits and the owner's acceptance of edits to the rules file).

#### Scenario: Eleven scripts, eleven table entries

- **WHEN** `package.json` and the daily commands table of `AGENTS.md` are read
- **THEN** each of `deploy:build`, `deploy:bundle`, `deploy:ship`, `deploy:preflight`, `deploy:load`, `deploy:up`, `deploy:status`, `deploy:secrets`, `deploy:ca`, `deploy:tunnel` and `test:deploy` is a script of `package.json` and is named in a row of the table

#### Scenario: No release script is added

- **WHEN** `package.json` is read
- **THEN** it holds no script whose name begins `release:`

#### Scenario: The bundle commands stay out of the workflow

- **WHEN** `package.json`, the daily commands table of `AGENTS.md` and the runbook are read after the last task that adds a command
- **THEN** no script of `package.json` and no row of the table runs `./deploy` other than through a wrapper under `scripts/deploy/`, and the runbook names no `./deploy` command for an agent of the development machine to run
- **AND** the rule that all commands route through `package.json` scripts is still stated, in `AGENTS.md` or in a document it links, and holds for every command the runbook gives an agent

#### Scenario: The matrix row and its mirror

- **WHEN** the Verification Matrix of `AGENTS.md` and `constraints.yaml` `verification` are read
- **THEN** the matrix has a row for a deployment whose command is `pnpm deploy:status` and whose evidence is the running tag and the health answer through Caddy
- **AND** `constraints.yaml` `verification.surfaces` has an entry for a deployment whose `command` is `pnpm deploy:status`

#### Scenario: The gates accept the mirror

- **WHEN** `pnpm test:guardrails` and `pnpm anti-drift` run after the rows were added
- **THEN** both exit 0

### Requirement: The operator's document is the one home for every step on a server

`docs/engineering/deployment-operator.md` SHALL be the one home for what happens on a server. `pnpm deploy:bundle` copies it into the bundle as `DEPLOY.md` ("The bundle holds a fixed list of entries and nothing else"). It is written for an operator that has the bundle and nothing else, so:

- it SHALL link to no file outside itself;
- every command it names SHALL be a bundle command or a native command, and none a `pnpm` command.

It SHALL hold these sections:

- what the bundle contains and what the server needs ("A bundle command needs Docker, a shell and curl on the server and nothing else"), and how to check the bundle against its checksum file;
- where the bundle goes, with native commands, because no bundle command can run before the bundle is unpacked:
  - the deployment directory is `/opt/mindsprout` unless `DEPLOY_DIR` names another, and then `DEPLOY_DIR` is set for every bundle command;
  - when it is absent the operator creates it with mode 700 (`mkdir -m 700`);
  - the bundle file is copied into it, checked against its checksum file and unpacked into `bundle/` there; every bundle command runs from that `bundle/`. That is the layout of "deploy:ship copies the bundle to the target and unpacks it", a command the document does not name;
  - `backups/` has mode 700 and a dump mode 600 ("A dump precedes every migration");
- deploying to a server for the first time, step by step and in this order: unpacking the bundle, `secrets init`, the settings and keys to `set`, `secrets list`, `preflight`, `load`, `up`, `status` and `ca`. The section SHALL say:
  - which settings and keys to `set`: the site address, for production no `LISTEN`, the platform AI keys of an intranet model, and the administrator's username;
  - the platform AI settings key by key, because the reader has no other file:
    - `AI_PROVIDER` and its two production values, `anthropic` and `openai-compatible`; `mock` is refused in production, and without the key the app runs with `AI 未配置`;
    - the keys `up` requires for each protocol ("up refuses an invalid environment before it changes anything"): `ANTHROPIC_API_KEY` and `AI_MODEL` for `anthropic`, with `ANTHROPIC_BASE_URL` optional; `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `AI_MODEL` for `openai-compatible`;
    - that a base URL begins `http://` or `https://`, and that an API key is required and not empty even for an endpoint that asks for none;
    - `AI_CONTEXT_TOKENS`: a positive whole number, 500000 when unset, to set when the model's context length differs;
    - `OTEL_EXPORTER_OTLP_ENDPOINT`: optional, set only when the network has a trace collector; without it no trace leaves the server;
    - which of these are secret keys, typed at the prompt or exported as `DEPLOY_SECRET_<KEY>`, and which are plain settings, given as a value argument ("Seven keys are secret keys and ten are plain settings");
  - that the administrator's account is registered before the address is given to anyone;
  - what accepts the deployment on site, where this change holds no walk (`release-regression` "This change holds no production deployment and no walk in production"): the administrator registered, the certificate trusted on a client, and one generation with the intranet model;
- how a secret value reaches `secrets set` without entering an agent's conversation: the operator runs `./deploy secrets set <KEY>` with a value argument for a plain setting, and for an API key the person the agent works for types the value at the prompt or exports `DEPLOY_SECRET_<KEY>` before the session ("secrets set takes its value from an argument, a DEPLOY_SECRET variable or standard input");
- an upgrade from a newer bundle: the new bundle is checked against its checksum file and replaces `bundle/` whole, the old directory removed before the new one is unpacked, so that nothing of the previous bundle stays; then `load` and `up`. It ends at `status`, and only an exit status of 0 accepts the upgrade ("status reports the running deployment");
- changing a key ("A changed key takes effect at the next up");
- going back to the previous tag, and its refusal across a migration ("Going back is starting the previous image");
- restoring a dump, which the owner carries out by hand, described with native commands because no command performs it. The section SHALL name no step of it for an agent;
- stopping the stack, which the owner does by hand with `docker compose down`, and that the data volume stays;
- trusting Caddy's root certificate on a client, starting from `ca`;
- that DMXAPI is not a production provider ("The production platform AI is an intranet endpoint"); the question whether the platform key belongs to a metered provider and, if so, whether its spending cap is set (`deployment-authorisation`, the spending cap); and how the owner keeps a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server, by reading the file there by hand, because stored user keys are unreadable without it;
- what to do when a step fails. For each bundle command and for each of the eleven steps of `up` the section SHALL say what the failure leaves behind and whether running the command again is safe. The entry for step 4 of `up` SHALL say that `app` and `proxy` were not touched and that `db` is as the step left it; the entry for `status` SHALL give its two non-zero outcomes. It SHALL give the native commands with which the owner reads the containers' logs by hand, because no command reads them. What an agent does after a failed command is one of the rules the document states (`deployment-authorisation` "Every place that states the rules for a server states the same rules");
- the rules that bind an agent on site, in the document's own words and with no link to another file. Which rules the section states is `deployment-authorisation` "Every place that states the rules for a server states the same rules";
- `## Known Limitations`, which SHALL name these two things and SHALL NOT name the smoke accounts, which are the acceptance server's ("The runbook covers the development machine and links to the operator's document"):
  - what this change could not prove for production ("The rehearsal proves the whole deployment locally"): the host, the mode without `LISTEN` on ports 80 and 443, with the HTTP redirect and a name or an IP address as the site address, and the intranet model endpoint;
  - that there is no backup between deployments: no scheduled and no off-site copy, so a disk failure loses everything since the last dump, and the dumps with it.

The document SHALL say that migrations are forward-only and that going back across one is a restore that loses newer data.

#### Scenario: The sections exist and the docs gate passes

- **WHEN** `docs/engineering/deployment-operator.md` is read and `pnpm docs:check` runs
- **THEN** the document holds each section listed above, `## Known Limitations` among them, and `pnpm docs:check` exits 0

#### Scenario: The document stands alone

- **WHEN** `docs/engineering/deployment-operator.md` is searched for a link to another file and for `pnpm`
- **THEN** neither is found
- **AND** every command it names is `./deploy` with a subcommand, or a native command such as `docker`, `tar` or `sha256sum`

#### Scenario: The document travels as DEPLOY.md

- **WHEN** the bundle of commit `A` is unpacked on a server with no repository
- **THEN** `DEPLOY.md` there is the operator's document of commit `A`, and every step it describes can be followed with the bundle and the server alone

#### Scenario: The document says where the bundle goes

- **WHEN** the passage on unpacking the bundle is read
- **THEN** it gives native commands that create an absent deployment directory with mode 700, check the bundle against its checksum file and unpack it into `bundle/` in the deployment directory
- **AND** it says that the directory is `/opt/mindsprout` unless `DEPLOY_DIR` names another for every bundle command, and that bundle commands run from `bundle/`
- **AND** it gives mode 700 for `backups/` and mode 600 for a dump

#### Scenario: The unpacking commands give the layout of deploy:ship

- **WHEN** the native commands of that passage are run by hand with a bundle in an empty directory of the development machine
- **THEN** the deployment directory has mode 700 and its `bundle/` holds the eight entries of the bundle, and `./deploy preflight` runs from it

#### Scenario: The document names the platform AI settings

- **WHEN** the passage on the platform AI settings is read beside `src/shared/env.ts`
- **THEN** it names `AI_PROVIDER` with the values `anthropic` and `openai-compatible` and says that `mock` is refused in production
- **AND** it gives `ANTHROPIC_API_KEY` and `AI_MODEL` as required for `anthropic` and `ANTHROPIC_BASE_URL` as optional, and `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `AI_MODEL` as required for `openai-compatible`
- **AND** it says that a base URL begins `http://` or `https://`, gives `AI_CONTEXT_TOKENS` with its default of 500000 and when to set it, and names `OTEL_EXPORTER_OTLP_ENDPOINT` as optional
- **AND** it marks `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` as secret keys and every other key of the passage as a plain setting, as "Seven keys are secret keys and ten are plain settings" has them
- **AND** what it says of the values of `AI_PROVIDER`, of the keys each protocol requires, of the scheme of a base URL and of the default of `AI_CONTEXT_TOKENS` is what `src/shared/env.ts` enforces
- **AND** what it says of `OTEL_EXPORTER_OTLP_ENDPOINT` is what "One secrets file on the server holds the deployment's configuration" says of the tracing setup, which reads that key where `src/shared/env.ts` does not

#### Scenario: The first-time section holds the whole order

- **WHEN** the section on deploying to a server for the first time is read
- **THEN** it names, in this order, unpacking the bundle, `secrets init`, `secrets set`, `secrets list`, `preflight`, `load`, `up`, `status` and `ca`, then the registration of the administrator's account
- **AND** it says that the registration comes before the address is given to anyone

#### Scenario: The document gives the acceptance on site

- **WHEN** the same section is read
- **THEN** it gives the person on site the acceptance of a production deployment: the administrator registered, the certificate trusted on a client, and one generation with the intranet model
- **AND** it names no walk of a checklist

#### Scenario: The section names production's settings

- **WHEN** the same section is read
- **THEN** it says to set `SITE_ADDRESS`, the platform AI keys of the intranet model and `ADMIN_USERNAME`, and to set no `LISTEN` in production

#### Scenario: The document says how a secret value reaches set

- **WHEN** the section on secret values is read
- **THEN** it gives the value argument for a plain setting, and for an API key the prompt, at which the person the agent works for types the value, and `DEPLOY_SECRET_<KEY>`, exported before the session
- **AND** it names no way in which a secret value is typed into an agent's conversation or written into a command

#### Scenario: The failure section covers every command and step

- **WHEN** the section on a failed step is read
- **THEN** it has an entry for each of `preflight`, `secrets`, `load`, `ca` and `status`, and for each of the eleven steps of `up`
- **AND** each entry says what the failure leaves behind and whether running the command again is safe
- **AND** the section gives the owner the native commands that read the containers' logs

#### Scenario: A health wait that ran out has its entry

- **WHEN** the entry for the health wait of `up` is read
- **THEN** it says that the new containers stay as they are and that nothing was rolled back
- **AND** it says that going back is `up --tag <previous>` on the owner's word, and that it is refused when a migration ran since that image

#### Scenario: A database that did not become healthy has its entry

- **WHEN** the entry for step 4 of `up` is read
- **THEN** it says that the command waited 120 s for `db`, that `app` and `proxy` were not touched, that `db` is as the step left it, and that running `up` again is safe

#### Scenario: A status that is not healthy has its entry

- **WHEN** the entry for `status` is read
- **THEN** it gives the two non-zero outcomes, no deployment running and a stack that is not healthy, and says that `status` changed nothing

#### Scenario: A failed listen check has its entry

- **WHEN** the entry for the listen check of `up` is read
- **THEN** it says that the command stopped `proxy`, and whether running `up` again is safe

#### Scenario: Changing a key has its section

- **WHEN** the section on changing a key is read
- **THEN** its steps are `secrets set <KEY>` and then `up`

#### Scenario: An upgrade ends at status

- **WHEN** the upgrade section is read
- **THEN** it starts from a newer bundle, which is checked against its checksum file and replaces `bundle/` whole, names `load` and `up`, ends at `status`, and names no walk
- **AND** it says that only an exit status of 0 of `status` accepts the upgrade

#### Scenario: The restore is native commands

- **WHEN** the section on restoring a dump is read
- **THEN** it gives the restore as native commands, `pg_restore` among them, names no bundle command that performs it, and addresses the owner, who carries it out by hand
- **AND** it names no step of the restore for an agent

#### Scenario: Stopping the stack keeps the data

- **WHEN** the section on stopping the stack is read
- **THEN** it gives `docker compose down` as the owner's command, run by hand, and says that the data volume stays

#### Scenario: Trusting the certificate starts from ca

- **WHEN** the section on trusting Caddy's root certificate is read
- **THEN** its first step is `ca`, and it says how a client installs the certificate

#### Scenario: The copy of the encryption secret is the owner's

- **WHEN** the passage on keeping a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` is read
- **THEN** it addresses the owner, who reads the file on the server by hand, says that stored user keys are unreadable without the secret, and names no step for an agent

#### Scenario: The rules for an agent on site are in the document

- **WHEN** `docs/engineering/deployment-operator.md` is read
- **THEN** it has a section on what an agent on site may and may not do, which states the rules itself and links to no other file for them
- **AND** the rules it states are those that `deployment-authorisation` "Every place that states the rules for a server states the same rules" lists for it

#### Scenario: Known Limitations names what stays unproven and accepted

- **WHEN** `## Known Limitations` of the operator's document is read
- **THEN** it names as not proven by this change the production host, the mode without `LISTEN` on ports 80 and 443, with the HTTP redirect and a name or an IP address as the site address, and the intranet model endpoint
- **AND** it says that there is no backup between deployments
- **AND** it does not name the smoke accounts

#### Scenario: Migrations are forward-only

- **WHEN** `docs/engineering/deployment-operator.md` is read
- **THEN** it says that migrations are forward-only and that going back across one is a restore that loses newer data

### Requirement: The runbook covers the development machine and links to the operator's document

`docs/engineering/deployment.md` SHALL be the runbook of the development machine. Every `pnpm` command it names SHALL be a `package.json` script. One home per fact: what happens on a server is in the operator's document, and the runbook SHALL link to it and SHALL NOT copy it.

The runbook SHALL hold:

- building and bundling: `pnpm deploy:build` and `pnpm deploy:bundle`, the build path in use and its measured time ("The build path is measured and the runbook records it"), and handing the bundle and its checksum file in `deploy/out/` to the owner;
- the acceptance server:
  - the target file ("The target file names the server and holds no secret");
  - `pnpm deploy:ship` and the order of the wrappers after it: `pnpm deploy:secrets init`, `pnpm deploy:secrets set`, `pnpm deploy:secrets list`, `pnpm deploy:preflight`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`;
  - the settings `SITE_ADDRESS=localhost` and `LISTEN=loopback:<port>`, with the port that the target file holds as `DEPLOY_TUNNEL_PORT`;
  - the plain settings written with a value argument, and the DMXAPI key through `--from-env` ("The deploy:secrets set wrapper sends the value on standard input");
  - the tunnel on the port `LISTEN` names ("deploy:tunnel opens an SSH tunnel to the target's loopback port") and the acceptance walk through it, with how the walk's browser accepts Caddy's certificate through the file `pnpm deploy:ca` wrote (`release-regression` "The smoke subset is walked on the acceptance server through the tunnel");
- that the acceptance server's stack never listens off loopback, and why: the decisions not to build SSRF protection and login throttling rest on it (`deployment-authorisation` "The acceptance server's stack listens on loopback only");
- a later deployment to the acceptance server, each kind with its own order, each ending at `pnpm deploy:status` and accepted only when that command exits 0 (`release-regression` "A later deployment is accepted by deploy:status"):
  - an upgrade: `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status`;
  - changing a key ("A changed key takes effect at the next up"): `pnpm deploy:secrets set`, `pnpm deploy:up`, `pnpm deploy:status`, with `pnpm deploy:up --tag <running tag>` when the unpacked bundle names another tag;
  - going back: `pnpm deploy:up --tag <previous tag>`, `pnpm deploy:status`. What the command does and when it refuses is the operator's document's;
- that a tag is bundled once ("deploy:bundle writes the bundle and its checksum file"): a tag whose bundle is in `deploy/out/` is neither built nor bundled again, and its deployment starts at `pnpm deploy:ship` with the bundle that is there;
- that the acceptance server's platform AI is DMXAPI, which is not used in production ("The production platform AI is an intranet endpoint");
- what to do when `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship` or `pnpm deploy:tunnel` fails: for each of the four, what the failure leaves behind and whether running the command again is safe. The entry for `pnpm deploy:bundle` SHALL cover its refusal of a tag that is already bundled: both files stay, running it again is refused again, and the two files of a tag are removed by hand, to bundle it again, only while that tag has not been shipped to the acceptance server. These four run no bundle command, so the operator's document does not cover them;
- a link to the operator's document for every step on a server: what a bundle command does, a failed bundle command, going back, restoring a dump and trusting the certificate;
- what an agent may and may not do, as links to the homes of those rules (`deployment-authorisation`), not as a copy of them;
- `## Known Limitations`, which SHALL name:
  - the three things that are not tested before the acceptance deployment ("The rehearsal proves the whole deployment locally"): the `ssh` transport against a real server, an event stream through Caddy with a real model, and loading the images into a daemon that never pulled them. Each SHALL stay listed until the evidence of the acceptance deployment replaces it;
  - the smoke accounts on the acceptance server: an acceptance walk leaves one account behind, and MindSprout has no account deletion.

The runbook SHALL name the acceptance server by no alias and no address ("The target file names the server and holds no secret").

The introduction of `docs/engineering/database.md` SHALL no longer present the page as the home of the deployment's order of operations, and its deployment section SHALL link to the runbook and to the operator's document. That section SHALL no longer give `pnpm db:migrate && pnpm build && pnpm start` as the way to deploy, and the page SHALL no longer name a deployment platform as the source of a backup or of a secret. The lines of `docs/TECH.md` and `README.md` that send a reader to that page for deployment SHALL name the runbook.

#### Scenario: The sections exist and the docs gate passes

- **WHEN** `docs/engineering/deployment.md` is read and `pnpm docs:check` runs
- **THEN** the document holds each section listed above, `## Known Limitations` among them, and `pnpm docs:check` exits 0

#### Scenario: Every command is a script

- **WHEN** every `pnpm <name>` the runbook names is looked up in `package.json`
- **THEN** each is a key of `scripts`

#### Scenario: The acceptance server's section holds the order

- **WHEN** the runbook is read
- **THEN** it names, in this order, `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:secrets init`, `pnpm deploy:secrets set`, `pnpm deploy:secrets list`, `pnpm deploy:preflight`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`, then `pnpm deploy:tunnel` and the acceptance walk
- **AND** it gives `SITE_ADDRESS=localhost` and `LISTEN=loopback:<port>`, and says that the port is the one of `DEPLOY_TUNNEL_PORT`
- **AND** it says how the walk's browser accepts the certificate through the file `pnpm deploy:ca` wrote, and names no option that accepts every certificate and no change to a trust store

#### Scenario: A later deployment has its own order

- **WHEN** the runbook's section on a later deployment is read
- **THEN** it gives an upgrade as `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:load`, `pnpm deploy:up` and `pnpm deploy:status`, a key update as `pnpm deploy:secrets set`, `pnpm deploy:up` and `pnpm deploy:status`, and going back as `pnpm deploy:up --tag <previous tag>` and `pnpm deploy:status`
- **AND** it says that each is accepted only when `pnpm deploy:status` exits 0

#### Scenario: The later-deployment orders work as written

- **WHEN** the three orders are carried out in the rehearsal with the `local` transport, the upgrade from commit `A` to a commit `B` that holds no migration `A` lacks
- **THEN** the upgrade ends at a `pnpm deploy:status` that prints the tag `B` and the health answer `ok` and exits 0
- **AND** the key update ends at a `pnpm deploy:status` that exits 0 with the same tag, and going back ends at one that prints the tag `A` and exits 0

#### Scenario: A tag that is already bundled starts at deploy:ship

- **WHEN** the runbook is read
- **THEN** it says that a tag is bundled once, and that a deployment of a tag whose bundle is in `deploy/out/` starts at `pnpm deploy:ship`
- **AND** its entry for a failed `pnpm deploy:bundle` covers the refusal of a tag that is already bundled

#### Scenario: The key travels by the name of a variable

- **WHEN** the same section is read
- **THEN** it gives `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`, or the same for `ANTHROPIC_API_KEY`, and no way in which the key's value is written into a command

#### Scenario: The loopback rule and its reason

- **WHEN** the runbook is read
- **THEN** it says that the acceptance server's stack never listens off loopback, and that the decisions not to build SSRF protection and login throttling rest on it

#### Scenario: Steps on a server are linked, not copied

- **WHEN** the runbook is read
- **THEN** it holds no section of its own on a failed bundle command, on restoring a dump or on trusting the certificate, and links to the operator's document for each
- **AND** for going back it gives the order of its two wrappers and links to the operator's document for what the command does and when it refuses

#### Scenario: The runbook covers a failure of its own four commands

- **WHEN** the runbook's section on a failed command is read
- **THEN** it has an entry for each of `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship` and `pnpm deploy:tunnel`
- **AND** each entry says what the failure leaves behind and whether running the command again is safe
- **AND** the entry for `pnpm deploy:ship` says that a failed copy or a checksum that differs leaves the previous bundle in place

#### Scenario: Handing over the bundle

- **WHEN** the runbook's section on building and bundling is read
- **THEN** it says that the bundle and its checksum file are in `deploy/out/`, that neither is committed, and that the owner carries both to production

#### Scenario: The agent rules are linked, not copied

- **WHEN** the runbook's section on what an agent may and may not do is read
- **THEN** it links to the homes of the rules and does not restate their sentences

#### Scenario: Known Limitations name what is untested and the smoke accounts

- **WHEN** `## Known Limitations` of the runbook is read before the acceptance deployment
- **THEN** it names as not yet tested the `ssh` transport against a real server, an event stream through Caddy with a real model, and loading the images into a daemon that never pulled them
- **AND** it says that an acceptance walk leaves a smoke account behind on the acceptance server and that MindSprout has no account deletion

#### Scenario: The evidence replaces what was untested

- **WHEN** `## Known Limitations` of the runbook is read after the change has archived
- **THEN** none of the three is listed as untested: the evidence of the acceptance deployment stands in its place
- **AND** the entry on the smoke accounts is still there

#### Scenario: The database page points to the two documents

- **WHEN** `docs/engineering/database.md` is read after the two documents landed
- **THEN** its deployment section links to `docs/engineering/deployment.md` and to `docs/engineering/deployment-operator.md`
- **AND** a search of the page for `pnpm db:migrate && pnpm build && pnpm start` finds nothing, and so does a search for `部署平台`
- **AND** its introduction names the two documents for deployment, and a search of the page for `首次部署所需` finds nothing

#### Scenario: TECH and README point to the runbook

- **WHEN** the line of `docs/TECH.md` and the line of `README.md` that name `docs/engineering/database.md` for deployment are read after the two documents landed
- **THEN** each names `docs/engineering/deployment.md` for deployment
