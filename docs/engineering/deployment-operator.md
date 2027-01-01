# Deployment operator's guide

This document is for the operator of a MindSprout server. It travels inside the bundle as `DEPLOY.md`, so the operator needs nothing else to read it. Every command it names is a command of the bundle or of the server.

## What the bundle contains

The bundle is one file, `mindsprout-<tag>.tar`, with its checksum file `mindsprout-<tag>.tar.sha256` beside it. It was written on the development machine from a committed tree; `<tag>` is the first 12 characters of that commit. Its top-level entries are these and no other:

| Entry                                            | What                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| `deploy`, `lib/`                                 | the command that runs each step on the server, and the shell files it reads |
| `images.tar`                                     | the three images of the stack: the app, Postgres and Caddy                  |
| `compose.yaml`, `compose.http.yaml`, `Caddyfile` | the stack files                                                             |
| `MANIFEST`                                       | the tag, the three image references and the SHA-256 of `images.tar`         |
| `DEPLOY.md`                                      | this document                                                               |

`MANIFEST` is five lines of `NAME=value`, in this order:

```text
TAG=<tag>
APP_IMAGE=mindsprout-app:<tag>
DB_IMAGE=mindsprout-postgres:sha256-<64 hexadecimal characters>
PROXY_IMAGE=mindsprout-caddy:sha256-<64 hexadecimal characters>
IMAGES_SHA256=<64 hexadecimal characters>
```

The two pinned references name the official Postgres and Caddy images by their digests under local tags. The server never asks a registry for an image. The bundle contains no server secrets, settings or loose application source tree.

Treat `images.tar` as application code. Its app image contains the compiled application, generated types and diagnostics, `next.config.ts`, package manifest and lockfile, dependency patches, native installation scripts, database migrations and their runner, the compiled environment check and the compiled material reader with its qualification driver digest. The driver and synthetic documents stay on the build machine. Packaging checks every app layer for source maps under `.next/server` and `.next/build` and rejects any that remain. Stack traces may identify compiled locations only.

### Converter notices and corresponding sources

The application image includes these records for every binary added or updated by the converter installation, including indirect dependencies:

- `/opt/material/packages.tsv` lists binary name, binary version, source name and source version.
- `/opt/material/notices.sha256` identifies the accompanying package notices in `/usr/share/doc` and license texts in `/usr/share/common-licenses`.
- `/opt/material/source/` contains the matching Ubuntu source packages, including descriptors, upstream archives and packaging changes. `/opt/material/sources.sha512` lists their checksums.

Keep these files with the image. No download from the intranet is needed. Allow space for about 1.51 GB of compressed converter sources in addition to the tools and the application.

## What the server needs

- Linux on amd64 (`uname -m` prints `x86_64`).
- Document conversion requires Landlock ABI 3 or later and seccomp filters available to the unprivileged app process. If the kernel or container policy prevents isolation, the launcher refuses the job before opening the document. Do not grant extra privileges to make conversion work.
- A POSIX shell with the usual core utilities, `tar` and `sha256sum` among them.
- `curl`.
- Docker Engine with the compose plugin, usable by the operator's user without `sudo`: run as that user, `docker version` exits 0 and prints a `Server:` section, and `docker compose version` prints a version.

The server needs no Node.js, no package manager, no git and no copy of the repository. The commands of the bundle download nothing: they need no internet access and no image registry, because the images are in the bundle.

## Check the bundle against its checksum file

Before unpacking, check the bundle in the directory that holds both files:

```sh
sha256sum -c mindsprout-<tag>.tar.sha256
```

The checksum file is one line, the SHA-256 of the bundle followed by its file name, so the bundle keeps the name it was written with. The check prints `mindsprout-<tag>.tar: OK` and exits 0 when the bundle is intact. Any other output or a non-zero exit status means the bundle is not the file that was written: do not unpack it, and fetch both files again.

## Rules for an agent on site

Only an agent on site can act for the owner in production. An agent on the development machine has no production access.

1. Obtain the owner's order in the current session. It covers one deployment. Every bundle command requires the order, even `./deploy preflight`, `./deploy status` and `./deploy ca`. The owner can order just one command. Each later deployment, key update or return to an earlier tag requires a fresh order.
2. Follow this document and use the bundle commands. Never open an interactive shell for anything they do not cover.
3. Within the order, use the native installation commands below to create the deployment directory and unpack the bundle. You may load the images, write the secrets file through the secrets commands and let `./deploy up` take the dump, run forward migrations and start the stack.
4. No order permits an agent to drop or truncate objects, restore a dump, roll back migrations or write directly to the database. A forward migration is a committed file under `db/migrations` applied by the migration step of `./deploy up` after the backup step, whatever statements it contains. Only an empty first deployment skips the dump. Using the application as a user is not a direct database write.
5. Never read or print the secrets file, put a secret value in a command or ask for one in conversation. The permitted `./deploy secrets list` prints names only.
6. Change only the deployment directory and this Compose project's images, containers, volumes and network. Leave other workloads and host settings alone.
7. After a failed command, stop the procedure. Run `./deploy status` once and report its output and the failed command's line. Then run nothing else on the server until the owner gives instructions. A failing status is itself the report. If the bundle is unavailable, report that fact. Only the owner reads logs and diagnoses the server by hand.

## Where the bundle goes

Use one deployment directory on a local Docker Engine. The fixed project name `mindsprout-stack` means two installations on the same daemon would share containers and volumes.

Start in the directory holding the two delivered files. Substitute the 12 lowercase hexadecimal digits of the delivered tag for `<tag>`. The default location is `/opt/mindsprout`. For another absolute path, export `DEPLOY_DIR` for every command. Use an existing trusted parent in which the operator can create the directory. Stop at the first error.

```sh
export DEPLOY_DIR=/opt/mindsprout
tag='<tag>'
archive="mindsprout-$tag.tar"
{ test -d "$DEPLOY_DIR" || mkdir -m 700 "$DEPLOY_DIR"; } &&
  cp "$archive" "$archive.sha256" "$DEPLOY_DIR/" &&
  cd "$DEPLOY_DIR" &&
  sha256sum -c "$archive.sha256"
```

Check the exact archive name and the `OK` result. If an installation exists, follow **Upgrade** below. For a first installation continue with an empty destination for the unpacked files.

```sh
mkdir -m 700 bundle &&
  tar -xf "$archive" -C bundle &&
  cd bundle
```

Run every bundle command from `$DEPLOY_DIR/bundle/`. Before each command, verify that `DEPLOY_DIR` names the parent of the bundle you intend to use. Keep `secrets.env` (mode 600), the installed stack files and `backups/` (mode 700) in the parent. Each dump has mode 600.

## First deployment

Keep the site inaccessible to other users until the owner registers the administrator. Open registration allows anyone to claim the intended name first.

1. Unpack the verified archive as above.
2. Run `./deploy secrets init`. It fills missing entries and preserves existing values. The owner must secure the encryption secret as described below.
3. Set the site address, administrator name and platform settings for the intranet model. Replace the example names with the actual plain settings.

   ```sh
   ./deploy secrets set SITE_ADDRESS maps.corp.example &&
     ./deploy secrets set ADMIN_USERNAME owner
   ```

   Use a host name or dotted IPv4 address without scheme or port. Leave `LISTEN` **absent in production**. Caddy publishes HTTPS on 443 and redirects HTTP on 80. A local rehearsal instead uses `localhost` and `LISTEN` set to `loopback:8443`, publishing only HTTPS on loopback. Complete **Platform settings** before proceeding.

4. Run `./deploy secrets list`. Check that it lists the names required for the chosen protocol.
5. Run `./deploy preflight`. Check architecture, Docker access, Compose, directory access, at least 10 GB free, the intended ports and curl. Resolve any refusal before continuing.
6. Run `./deploy load`. It verifies and loads the three local image tags and installs the stack files without starting a service.
7. Run `./deploy up`. Wait for `health: ok`. The eleven steps and their failure states appear below.
8. Run `./deploy status`. Require exit 0, the expected tag and published addresses, three running services and `health: ok` through Caddy.
9. Run `./deploy ca` and follow **Trust the site on a client**. Give the owner trusted access.
10. The owner registers at `/register` with the exact `ADMIN_USERNAME` before giving the address to anyone else. Check for 管理后台. Only registration grants this role, and only if no administrator exists. An absent or empty setting designates nobody. Changing it cannot promote an existing account or replace an administrator.

The person on site accepts the installation by confirming the administrator is registered, the certificate is trusted on a client and one generation succeeds with the intranet model.

## Platform settings

Production uses the intranet endpoint. DMXAPI is excluded from production. Ask the owner whether the platform key is metered. For a metered key, require a provider-side spending cap before deployment. The application does not impose a spending limit.

Without `AI_PROVIDER` the application runs with `AI 未配置`. Production refuses `mock`. When a provider is selected, `./deploy up` refuses to proceed if a required entry is missing.

| Setting                       | What to supply                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`                 | `anthropic` or `openai-compatible`                                                                  |
| `AI_MODEL`                    | Required for both. Use the endpoint's model identifier.                                             |
| `ANTHROPIC_API_KEY`           | Required secret for `anthropic`.                                                                    |
| `ANTHROPIC_BASE_URL`          | Optional for the protocol. Set it to the approved intranet endpoint to override the vendor default. |
| `OPENAI_API_KEY`              | Required secret for `openai-compatible`.                                                            |
| `OPENAI_BASE_URL`             | Required for `openai-compatible`. Include the API prefix the endpoint expects.                      |
| `AI_CONTEXT_TOKENS`           | Positive whole number. Default 500000. Set it when the model's context length differs.              |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional. Set only for an intranet trace collector. Without it no trace leaves the server.          |

A base URL begins with `http://` or `https://`. Keep credentials out of URLs. The API key must be nonempty even for an endpoint requiring no authentication. In that case use the agreed nonempty value supplied by the endpoint operator.

### Supplying values

The two `_API_KEY` entries are secret. All other entries in the table, the site address, listener, administrator name and `LOG_LEVEL` are plain settings. Use one nonempty line per value, with no single quote, backslash, carriage return or line break. Never source the file.

- Use `./deploy secrets set <KEY> <value>` for plain settings. For example, run `./deploy secrets set AI_PROVIDER openai-compatible`. Quote plain values containing spaces.
- Run `./deploy secrets set OPENAI_API_KEY` or `./deploy secrets set ANTHROPIC_API_KEY` for the chosen protocol. The person with the key types it into the terminal prompt with echo disabled. Keep it out of chat, command arguments, logs and screenshots.
- Alternatively the owner can supply a secret through an environment export named `DEPLOY_SECRET_<KEY>` before the session starts. Use the same command without a value. A nonempty prefixed variable takes precedence over the prompt. A bare variable under the key name is ignored.

The two database passwords, two database URLs and `PROVIDER_KEY_ENCRYPTION_SECRET` are also secret. Initialisation generates them. The owner, by hand and in private, reads the encryption secret from `secrets.env` and saves an exact copy in a protected store off the server, separate from database dumps. Stored user API keys are unreadable without the matching secret. Never send the copy to an agent.

## Trust the site on a client

Start with `./deploy ca`. It reads one public PEM certificate from the running proxy. The owner can save it and check its fingerprint in a trusted session.

```sh
./deploy ca > "$DEPLOY_DIR/mindsprout-root.crt" &&
  openssl x509 -in "$DEPLOY_DIR/mindsprout-root.crt" -noout -fingerprint -sha256
```

Transfer only this public certificate. Verify its SHA-256 fingerprint independently on the client before trusting it. On an Ubuntu client with the CA tools installed, the client administrator can run the following from the directory containing the verified certificate.

```sh
sudo install -m 644 mindsprout-root.crt /usr/local/share/ca-certificates/mindsprout-root.crt &&
  sudo update-ca-certificates
```

For a browser with a separate certificate store, import the verified root as an authority for websites. Restart the browser and open the site over HTTPS at the configured name or IP address. Stop on trust or name errors. Never disable verification. If the Caddy data volume is replaced, verify the new root before updating clients.

## Upgrade

Start with a newer bundle and its checksum file. Record the running tag. Repeat **Where the bundle goes** through the checksum check with the new tag. Remove the old directory from the `bundle/` path by moving it aside before extraction. Stop if the holding directory exists. Never unpack over the existing tree.

```sh
test ! -e bundle.previous && test ! -L bundle.previous &&
  mv bundle bundle.previous &&
  mkdir -m 700 bundle &&
  tar -xf "$archive" -C bundle &&
  cd bundle &&
  ./deploy load &&
  ./deploy up &&
  ./deploy status
```

Only a final status exit of 0 accepts the upgrade. Check the reported tag. The owner can then remove the old unpacked copy, retaining the previous image. If extraction fails, keep the old copy intact. Before retrying the owner must move the incomplete tree aside and return the old copy to `bundle/`.

## Change a key

From the installed `bundle/`, run `./deploy secrets set <KEY>` with the appropriate input method above. For a plain log level, for example, run `./deploy secrets set LOG_LEVEL warn`. The running containers retain their old settings until you run `./deploy up`. Finish with `./deploy status` and require exit 0.

## Return to an earlier image

Migrations are forward-only. With the previous app image still on the host, run `./deploy up --tag <previous>` and then `./deploy status`. Require exit 0 and the expected tag. This uses the current settings and reruns all eleven steps. If the database records any migration the selected image lacks, the schema check refuses before the dump. Going back across a migration requires an owner restore and **loses newer data**.

## Failures and retries

Stop at the first error. An agent follows rule 7 above. The guidance below is for the owner after diagnosis or for a subsequent authorised attempt. Keep the original error and the status report.

| Command        | What remains and when to retry                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `secrets init` | A newly created directory may remain. Existing values are preserved. Correct permissions or free space and retry. If an installed site's file is lost, recover the original instead of generating replacements. |
| `secrets set`  | A refusal leaves the old file in place. Correct the input or permissions and repeat the intended update. If interrupted, verify the intended setting privately before reapplying.                               |
| `secrets list` | No changes. Fix file access or format before listing names again.                                                                                                                                               |
| `preflight`    | Nothing installed or started. Resolve the named host check and retry.                                                                                                                                           |
| `load`         | Images may already be loaded and some stack files replaced. The running stack remains. Correct the cause and repeat the full load with the verified bundle before starting anything.                            |
| `status`       | Nothing changed. No deployment running means no project container exists. Otherwise a nonzero report means the stack is unhealthy or its health could not be verified. Check states and ports, then retry.      |
| `ca`           | No trust change. Check the proxy and certificate read, discard any partial output and retry.                                                                                                                    |

### Eleven steps of up

| Step              | Failure state and next action                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Keys           | No services changed. Fix missing or malformed settings. If the Compose parser check fails, check free space and plugin support for `config --environment` on the synthetic sample before retrying.                                    |
| 2. Images         | No services changed. Check the selected tag and repeat load if a local image or stack file is missing. Retry up.                                                                                                                      |
| 3. Environment    | The disposable check failed. No service has been replaced. Fix the named fields and retry.                                                                                                                                            |
| 4. Database start | The command waits up to 120 seconds. The database remains as the step left it. Neither app nor proxy was touched. Fix database readiness and retry up safely.                                                                         |
| 5. Schema         | No dump or migration yet. Check database access or choose a compatible image. Repeating an incompatible tag cannot roll back the schema.                                                                                              |
| 6. Dump           | No migration ran. Earlier snapshots may already have been rotated. Check space, directory modes and dump names, then retry up.                                                                                                        |
| 7. Migrations     | Earlier migrations may have committed. Preserve the pre-migration dump. Fix the cause before retrying. Applied migration names are skipped.                                                                                           |
| 8. App role login | Migrations may be complete. No new app has started. Resolve the role or credentials issue before retrying up.                                                                                                                         |
| 9. Service start  | Some containers may already have changed. Inspect actual states, fix the cause and repeat up.                                                                                                                                         |
| 10. Listen check  | Unexpected publications in loopback mode cause a proxy stop. If the stop failed, the owner must isolate the service immediately. Correct the binding before another up.                                                               |
| 11. Health        | After 120 seconds without verified health the new containers remain. Nothing rolls back. Fix the cause and retry. On the owner's order use `./deploy up --tag <previous>` to go back. It refuses if a migration ran since that image. |

## Owner only — logs and stopping the stack

These native commands are for the owner by hand, with a local Docker daemon. Work inside the deployment directory after loading the stack files. Use the installed tag in place of `<tag>`. Compose needs the publication setting even to parse the production files for a read-only operation. This helper clears inherited application settings. Keep logs private.

```sh
running_tag='<tag>'
owner_compose() {
  env -i PATH="$PATH" HOME="$HOME" APP_TAG="$running_tag" HTTPS_PUBLISH=443 \
    docker compose --env-file "$DEPLOY_DIR/secrets.env" \
    -f "$DEPLOY_DIR/compose.yaml" -f "$DEPLOY_DIR/compose.http.yaml" "$@"
}
cd "$DEPLOY_DIR" && owner_compose logs --tail 100 db app proxy
```

To stop the stack by hand run `owner_compose down` (the native `docker compose down` without volume removal). The database and Caddy data volumes stay. Keep both volumes.

## Owner only — restore a database dump

This procedure is manual. A restore **replaces the database and discards all later changes**. It can also bring back old credentials and sessions. Block user access first. Use a trusted dump with its matching encryption secret and compatible application image. Retain an independent recovery copy of the current database. Stop if ownership, the original database roles or the archive's origin are uncertain.

The automatic backup step retains the five newest custom-format files under `backups/`. Their names give the UTC time and the tag being deployed. Each contains the database **before** that deployment's migrations. Use the owner helper above on the same installation with `db` running. Substitute the selected filename. Check the archive listing and stop on any failure.

```sh
dump="$DEPLOY_DIR/backups/<UTC>-<tag>.dump"
owner_compose stop proxy app &&
  owner_compose exec -T db pg_restore --list < "$dump"
```

Confirm the archive is for `mindsprout`, all clients have disconnected and the restore point is correct. The next command uses the maintenance database to recreate the archived database.

```sh
owner_compose exec -T db pg_restore --exit-on-error --clean --if-exists --create \
  --username=mindsprout --dbname=postgres < "$dump"
```

If restoration fails, keep access blocked and the application stopped. A partial database is unsafe. After success verify migration history, roles, accounts and encrypted settings before arranging a separate deployment of the matching image. Review restored sessions and credentials before reopening access.

## Known Limitations

- Bundle commands trust `DEPLOY_DIR` without checking the bundle's location. An unset or incorrect value can change another deployment, including the default one at `/opt/mindsprout`.
- Give `load` exclusive access to the stack files. It checks all three paths before replacing the files one at a time. A concurrent change can redirect a rename, and a failed rename leaves earlier replacements in place. Repeat the full load after correcting the cause.
- Before the deployment on site, nothing has proven these on a production server: the host itself; serving on ports 80 and 443 without the `LISTEN` setting, with HTTP redirected to HTTPS and a host name or an IP address as the site address; and the intranet model endpoint.
- Nothing backs up the database between deployments: there is no scheduled copy and no off-site copy. A failure of the server's disk loses the data, and every copy kept on that disk with it.
- The checksum file shows damage in transit; it is not a signature. The two files travel together, so whoever can change the bundle on the way can change its checksum file too.
- The images are built for linux/amd64 only.
