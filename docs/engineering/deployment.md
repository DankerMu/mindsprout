# Deployment from the development machine

Use this runbook to build the offline package, deploy it to the acceptance server and hand the accepted files to the owner. The [operator's guide](deployment-operator.md) travels as `DEPLOY.md` and owns all procedures on a server.

## Agent permissions

- [Server authority, scope and failure handling](../../AGENTS.md#servers)
- [Environment tiers](agent-operating-rules.md#environment-tiers)
- [Secret handling](agent-operating-rules.md#secrets-handling)
- [Verification matrix](../../AGENTS.md#verification-matrix)

## Build and hand-over

Start in the repository root at a clean committed revision. The tag is the first 12 hexadecimal digits of the commit. Check the release record and `deploy/out/` before building. **A tag is bundled once.**

- Both files present — verify the pair, skip build and bundle and start at `pnpm deploy:ship`.
- Already shipped, but either file missing — stop and recover the original pair. Never rebuild that tag, even from another checkout.
- Only one file present or shipment history uncertain — stop and reconcile the release record before proceeding.
- New unshipped tag with neither file — build and bundle as follows.

For a new tag, run these commands in order. Stop at the first failure throughout this runbook.

```sh
pnpm deploy:build &&
  pnpm test:material-image &&
  pnpm deploy:bundle
```

The build uses Docker Buildx for linux/amd64. On the arm64 development machine the application builds inside the emulated amd64 image. The cold qualification build on 2026-12-22 took **211 seconds** with the cache disabled and fresh base images. The [build measurement](https://github.com/DankerMu/mindsprout/pull/919) records the host and result.

Both files stay uncommitted in `deploy/out/`.

- `mindsprout-<tag>.tar`
- `mindsprout-<tag>.tar.sha256`

Freeze the pair from shipment to the acceptance server until the owner ticks the hand-over in the Epic. Keep both originals. After owner acceptance, identify the tag running at acceptance, including any later fix. Verify the archive's SHA-256 against its checksum file, record that tag and digest in the Epic and tell the owner both paths. The owner confirms hand-over and carries those exact files to production. Use the [operator's guide](deployment-operator.md) for placement, checksum verification and installation.

### Converter qualification

Use the same clean commit and local image for all three checks. Record the tag, pinned image ID and passing phases. Each phase runs offline as the application user. To investigate a failure, run one phase at a time.

- `pnpm test:material-image inventory` checks the installed files and links, Writer launchers, Word 97 and Office Open XML import filters, Noto Sans CJK SC and Liberation Sans fonts. It starts each required Poppler utility with `-v`.
- `pnpm test:material-image sandbox` checks file access, sockets, environment, descriptors, resource limits and refusal on isolation failure. It also checks Chinese table text through the launcher and rejects a non-PDF. Poppler needs the bundled character maps in `/usr/share/poppler` to read CID fonts. The local kernel must meet the [server requirements](deployment-operator.md#what-the-server-needs). CPU emulation alone does not guarantee support.
- `pnpm test:material-image reader` runs the compiled production reader twice on each of the 19 synthetic documents. It compares ordered text, pages, visuals and disclosure totals and checks the rendered PNGs against visually reviewed references. It exercises a Word hyperlink, macro refusal, child isolation and cleanup after cancellation, a real 60-second timeout and restart. Allow several minutes, especially under emulation.

The reader driver and corpus come from the commit in a read-only mount. The image contains the compiled intake code and the expected driver digest. No host Office installation, privileged container or service is required. The driver stops on the first mismatch. If a rendering change is intentional, inspect the full candidate renders first. Confirm Chinese and English text, marked cells, chart labels and scans against the [reference corpus](../../tests/support/intake/manifest.json) before updating the corresponding checked digests in `scripts/material-image-reader.mjs`. Rebuild and qualify the reviewed commit.

Invoke `/opt/material/launch` directly as UID 10001 in a fresh mode 0700 directory matching `/tmp/mindsprout-XXXXXX` with a generated suffix. Use `doc` or `docx` to convert the matching `source.doc` or `source.docx` to `source.pdf`. For `source.pdf`, use `info`, `text`, `images`, `marks N` or `page N` (1–100) once per output. These write `info`, `text.xml`, `images`, `marks-N.svg` or `page-N.png`. Exit 42 means the launcher refused the operation. Treat it as 422 `conversion-failed` and discard the job.

The supervisor rejects uploaded DOC, DOCX and PDF files larger than 20 MiB before staging. The isolated driver checks the compound file and Word streams for `doc`. For `docx`, it checks the ZIP records, actual expanded sizes, main WordprocessingML document and package relationships in memory before starting Writer. No file is extracted to a package path. External references stay inert.

Writer creates the intermediate PDF in the same private job. It may exceed the upload limit within the 256 MiB workspace. The supervisor checks Writer’s final cross-reference pointer and end marker before invoking the shared PDF reader. A missing, truncated or unsupported intermediate PDF returns 422 `conversion-failed`.

For uploaded PDFs the reader rejects a mismatched signature (launcher exit 45) or an encrypted document with 422 `unsupported-material`. The private files `info.errors`, `text.errors` and `visual.errors` capture Poppler diagnostics. All must be empty even on successful tool exit. Never print their contents. The supervisor removes `visual.errors` after each successful visual step. It removes all remaining artifacts when the job ends. A missing page or damaged output fails the entire job. More than 100 physical pages or 2 MiB of extracted UTF-8 text returns 413 `material-too-large`.

Exit 43 means 422 `unsupported-material` for a different format, protected content, macros or unsafe entry names or links. Exit 44 means 413 `material-too-large` if a DOCX exceeds 2,048 entries or 128 MiB of expanded data. Damaged documents and conversion errors yield 422 `conversion-failed`. The unit suite uses a system C compiler (`/usr/bin/cc`) and the development headers and libraries for zlib and Expat (`zlib1g-dev` and `libexpat1-dev` on Ubuntu) to check the driver without a host Office installation.

The PDF reader checks raster placement with `pdfimages` and inspects the drawing commands emitted by `pdftocairo` for pages that could contain only text or be blank. It never opens SVG links. A report over 4 MiB triggers conservative rendering. Tables, ambiguous pages and visual content receive one full-page PNG in reading orientation from `pdftoppm`. The reader validates the 1600-pixel long edge, aspect ratio, checksums and pixel stream. More than 32 MiB of encoded PNGs returns 413 `material-too-large`. A wholly blank document returns 400 `invalid-material`.

The app runs one Node process per container. Keep its private `/tmp` tmpfs at 256 MiB. The conversion supervisor refuses an unbounded mount. It reserves `/tmp/mindsprout-convert-XXXXXX` for one job at a time and removes abandoned job directories before accepting another source. The 60-second deadline includes preparation and cleanup.

Keep the [converter notices and corresponding sources](deployment-operator.md#converter-notices-and-corresponding-sources) with the image.

If the build or any check fails, stop before bundling. Check the selected local image and the build log. Rebuild from the same clean commit for a transient download failure. For a pin update, review the amd64 base digest, signed [Ubuntu snapshot](https://snapshot.ubuntu.com/), binary and source versions, LibreOfficeKit headers, notices and Writer filter registration together. Recompute the five pins in `scripts/material-image-inventory.sh` from those reviewed artifacts, including the installed payload digest defined in `scripts/material-image-records.sh`. Qualify the new commit. A missing source, unresolved redistribution term or mismatched digest blocks hand-over.

## Acceptance server

Check the [server rules](../../AGENTS.md#servers) and the owner's preconditions in the [release Epic](https://github.com/DankerMu/mindsprout/issues/757) before starting. The acceptance deployment follows the local regression walk and its recorded fixes or waivers.

### Prepare the target

The owner supplies the ignored file `deploy/target.conf`. Its [example](../../deploy/target.conf.example) uses fictional values. Keep the destination and address out of commits, issue comments, evidence and reports.

| Key                  | Meaning                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEPLOY_TRANSPORT`   | `ssh` by default. Use `local` only for a rehearsal on the development machine.                                                                |
| `DEPLOY_SSH`         | Required with SSH. Use a direct destination resolvable with and without SSH configuration. Confirm both resolve to the same machine and user. |
| `DEPLOY_DIR`         | Absolute deployment directory. Default `/opt/mindsprout`. Its parent must already exist.                                                      |
| `DEPLOY_TUNNEL_PORT` | Integer from 1024 through 65535. Default 8443. Match the site's loopback port.                                                                |

The tunnel ignores SSH configuration files to prevent additional forwards. Use default identity files or an SSH agent. A configuration-only alias, identity or jump host cannot supply the tunnel connection. Keep host-key verification active. Use a target without implicit forwards on the other commands too.

The acceptance stack always listens on loopback. Its lack of application-level protection against server-side request forgery (SSRF) and login throttling assumes restricted access. Its platform AI is DMXAPI. Production uses the intranet endpoint.

### Initial order

1. Run `pnpm deploy:build` and `pnpm deploy:bundle` for a new tag, or reuse the existing pair as above.
2. Run `pnpm deploy:ship`, then `pnpm deploy:secrets init`.
3. Use `pnpm deploy:secrets set` for the plain settings. The example assumes `DEPLOY_TUNNEL_PORT=8443`. Set `SITE_ADDRESS=localhost` and `LISTEN=loopback:<port>` using the actual configured port. Substitute the owner-supplied settings below.

   ```sh
   pnpm deploy:secrets set SITE_ADDRESS localhost &&
     pnpm deploy:secrets set LISTEN loopback:8443 &&
     pnpm deploy:secrets set ADMIN_USERNAME '<admin username>' &&
     pnpm deploy:secrets set AI_PROVIDER '<protocol>' &&
     pnpm deploy:secrets set AI_MODEL '<model>'
   ```

4. Select the matching pair of commands. The owner supplies `DMXAPI_KEY` in the environment before the session starts and confirms the metered provider's spending cap. Pass the variable **name**. The [platform settings](deployment-operator.md#platform-settings) describe the protocols and other settings.

   For `openai-compatible`, use the following pair.

   ```sh
   pnpm deploy:secrets set OPENAI_BASE_URL '<base URL>' &&
     pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY
   ```

   For `anthropic`, use the following pair.

   ```sh
   pnpm deploy:secrets set ANTHROPIC_BASE_URL '<base URL>' &&
     pnpm deploy:secrets set ANTHROPIC_API_KEY --from-env DMXAPI_KEY
   ```

5. Run the remaining checks and start the stack.

   ```sh
   pnpm deploy:secrets list &&
     pnpm deploy:preflight &&
     pnpm deploy:load &&
     pnpm deploy:up &&
     pnpm deploy:status
   ```

   Require exit 0, the expected running tag and `health: ok`. A deployment before the acceptance deployment stops here. For the acceptance deployment, record the running tag and health answer printed by `pnpm deploy:status` in the Epic. Omit the destination, address and owner-supplied settings.

6. For the acceptance deployment, use `pnpm deploy:ca <file>` to save the public root in a private local directory. Run `pnpm deploy:tunnel` in the foreground. Keep it open during the walk, then interrupt it. The site is `https://localhost:<port>` at the configured port.

For the meaning of each bundle command see [first deployment](deployment-operator.md#first-deployment). For client installation of the public root see [client trust](deployment-operator.md#trust-the-site-on-a-client).

### Acceptance walk through the tunnel

Use a fresh, isolated `agent-browser` profile. On local Linux Chromium supply the fetched root with `--ca-cert` for that profile. On macOS first verify the served chain and the hostname `localhost` using only the root file from `pnpm deploy:ca`. Derive the base64 SHA-256 digest of the verified **intermediate** certificate's DER-encoded public key. Pass that digest in the browser launch argument `--ignore-certificate-errors-spki-list=<digest>`. The served chain omits the root. Stop on any verification failure.

Use a new `smoke-<UTC time as yyyymmddThhmmssZ>` account with a random password that is never retained. Exercise only the no-AI items requiring no seeded data. Save screenshots under `.run/ui-evidence/regression-acceptance/`, check console errors, delete the test maps and record results in the Epic. Report a failure with its issue. Leave the deployment in place. The owner uses a separate tunnel to register the designated administrator, perform one live generation and record acceptance.

## Later deployments

Each operation ends with `pnpm deploy:status`. Accept only exit 0 with the intended tag and `health: ok`. An upgrade, key change or return to an earlier tag needs no new account or walk. The sole exception is a failed acceptance item. After deploying its fix, walk just that item with a fresh account.

| Operation    | Order on the development machine                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Upgrade      | `pnpm deploy:build` → `pnpm deploy:bundle` → `pnpm deploy:ship` → `pnpm deploy:load` → `pnpm deploy:up` → `pnpm deploy:status`. Start at ship for a bundled tag.                                                                           |
| Change a key | `pnpm deploy:secrets set <KEY>` with the source described above → `pnpm deploy:up` → `pnpm deploy:status`. When the unpacked tag differs from the running one, use `pnpm deploy:up --tag <running tag>` in place of the unqualified start. |
| Go back      | `pnpm deploy:up --tag <previous tag>` → `pnpm deploy:status`. See [return to an earlier image](deployment-operator.md#return-to-an-earlier-image) for what happens and when this is refused.                                               |

## Development-machine failures

Consult [authority and failure handling](../../AGENTS.md#servers) before retrying against a target. For bundle command failures use [failures and retries](deployment-operator.md#failures-and-retries). For a database restore use the [owner's recovery procedure](deployment-operator.md).

| Command              | Result and retry                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm deploy:build`  | Local layers or tags may remain. No bundle was shipped. Correct the build problem and retry from the clean commit if the tag has no bundle.                                                                                                                                                                                                                |
| `pnpm deploy:bundle` | An existing pair stays intact and another attempt will be refused again. Start at ship. For a failed build of a new archive, check for an incomplete pair or a staging directory before retrying. A pair can be removed by hand for rebundling only before the tag has ever shipped to the acceptance server. Never remove it during the hand-over freeze. |
| `pnpm deploy:ship`   | Copy or checksum failure leaves the previous unpacked bundle in place. After diagnosis the same verified pair can be sent again. For a failed replacement check the reported state first. If cleanup failed, the new bundle may already be installed or the old one may need recovery.                                                                     |
| `pnpm deploy:tunnel` | The stack stays unchanged. Check the direct destination, authentication and local port availability. Retry after resolving the cause and confirming the old tunnel has ended.                                                                                                                                                                              |

## Known Limitations

The first converter build needs access to the Ubuntu archive and adds about 1.51 GB of compressed source packages to the image. Allow for the expanded application, the archive and retained prior releases when sizing local and destination storage. The preflight minimum alone does not estimate that working space.

Run one `secrets` command at a time. Concurrent writes can overwrite each other. A power loss just after `secrets init` may leave the file incomplete. Recovery may require the operator's protected copy.

Each acceptance walk leaves a smoke account behind. MindSprout has no account deletion.
