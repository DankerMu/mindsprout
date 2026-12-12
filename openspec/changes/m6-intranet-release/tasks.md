# Tasks

## Conventions

**No application code.** No task edits `src/`, `db/migrations/` or `schemas/`. The homes are those of design D13.

**Critical Paths.** 1.3, 1.4 and 3.4 edit `constraints.yaml` (the production tier, the metrics downgrade, the verification mirror) and 3.5 edits `.github/workflows/ci.yml`; each flags the edit in its pull request and attaches `pnpm test:guardrails` evidence.

**The rules file.** 1.2, 1.3, 1.4 and every task that adds a `deploy:*` or `test:deploy` script edit the rules file (`AGENTS.md`): 1.2 slims it, 1.3 rewrites the production rules, 1.4 rewrites its metrics entry, and a script task (2.1, 3.1, 3.2, 3.3, 3.4) adds its row to the daily commands table; 3.4 also adds the Verification Matrix row. The owner accepts each edit before the merge. No task edits that file before 1.2 has merged. "The rules-file checks" in a verify clause are: the branch contains the merge of 1.2; each command the task adds is a `package.json` script and a row of the table; the write guard's check passes on the file; `pnpm anti-drift` passes; and the pull request records the owner's acceptance of the edit.

**Secrets.** No task prints, reads back or commits a secret. Tests use made-up values and assert that they appear in no output and no argument list.

**Statements made false.** Design D9a lists every statement this change makes false, where it is and which task edits it. A task's verify clause checks its rows of that table. A search that proves a statement gone covers the tracked files outside `decisions/` and `openspec/`.

**Production.** Only 5.2 and 5.3 touch the server, and only on the owner's order in that session (design D8, D12). Every other task proves itself with the script tests or the local rehearsal.

**Tests and docs.**

- Scripts ship their tests in `pnpm test:deploy`; each refusal test and each no-leak test is seen failing before the script satisfies it. The stack ships the rehearsal's output as evidence.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines.
- A new document carries a `## Known Limitations` section and passes `pnpm docs:check`.

**Diff size.** Every task is planned to fit the 400-line limit. 4.2 is a document expected to exceed it; its pull request carries `diff-limit-exempt` with the justification that the checklist is one document.

**Verification tiers.**

| Tier       | What it is                                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scripts    | `pnpm test:deploy`: the release scripts against a local directory, no Docker.                                                                                 |
| rehearsal  | The whole release on the development machine with the `local` transport and the site address localhost.                                                       |
| guardrails | `pnpm test:guardrails`.                                                                                                                                       |
| docs       | `pnpm docs:check`, `pnpm decisions:check`, `pnpm anti-drift`.                                                                                                 |
| walk       | An `agent-browser` walk of the regression checklist with evidence in `.run/ui-evidence/regression/` (local) or `.run/ui-evidence/regression-intranet/` (5.3). |

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. 5.1 has no row: it is the owner's, and 5.2 proves that the deployment waited for it. 1.1 is documentation and has rows only for the records' content, with 5.4, which implements them.

**Ordering.** Every edge below is a real dependency. `#n` is an issue of an earlier M6 change.

1. No prerequisites: 1.1 and 1.2. Every other task needs 1.1.
2. Rules: 1.3 needs 1.2. 1.4 needs 1.2 too: it edits the metrics entry of the rules file.
3. Stack: 2.1 needs 3.1, which creates `pnpm test:deploy`, and 1.2, for its row in the rules file. 2.2 needs 2.1.
4. Scripts: 3.2, 3.3 and 3.4 need 3.1. 3.3 needs 2.2. 3.4 needs 3.2 and 3.3. 3.5 needs 3.4. Every script task needs 1.2.
5. Documents: 4.1 needs 3.4, 1.3 and #750, which rewrites the owner-registration passage of the database page. 4.2 needs #705 and #754, the archive tasks of the two earlier M6 changes, for its list to be final. 4.3 needs 4.2.
6. First deployment: 5.1 needs 4.1. 5.2 needs 5.1, 1.3, 1.4, 3.5 and 4.3. 5.3 needs 5.2. 5.4 needs 5.3.

## 1. Decisions and rules

- [ ] 1.1 Add the four proposed decision records (design D9).
  - Under `decisions/proposed/`, with the next free numbers: intranet deployment; agent deployment authorisation and production secrets; SSRF protection not built; login throttling, CI deployment, scheduled backups and metrics not built.
  - Each states what it supersedes or amends and, where one exists, its revive condition: the deployment record amends TECH §2 and PRD §8; the authorisation record amends none and leaves decision 0001 unchanged; the SSRF record supersedes decisions 0044, 0046 and 0053 as far as they name SSRF; the fourth record amends decision 0023 for login throttling only.
  - The SSRF record states the residual risk in full, that it has no revive condition by the owner's decision, what stays (the byte bound of 0046, the spending cap of 0053 for a metered key) and the outcome of the first-deployment review decision 0053 asked for. The fourth record restates the metrics deferral, a default the owner rules on when accepting it.
  - The amended records get their amendment notes when the new records are implemented (5.4); their text is never rewritten.
  - The owner accepts the records in the pull request, the metrics default included; 1.4 follows what the owner ruled.
  - Verify (docs): `pnpm decisions:check` passes; the four records are under `decisions/proposed/` with new ids and each states the points of the bullets above; decisions 0001, 0023, 0044, 0046 and 0053 have no diff; the pull request records the owner's acceptance and the ruling on the metrics default.
- [ ] 1.2 Bring the rules file under its write guard's limits (design D8).
  - Slim it by the guard's repair rules: relocate before condensing, never drop a rule, move text intact into linked documents. Today twelve lines of the daily commands table exceed the line limit and the file is 31 455 bytes of 32 768.
  - Target: no line over 307 bytes and at most 27 000 bytes in all, which leaves room for the rows and sentences this change adds.
  - Verify: `bash .claude/hooks/instruction-guard/instruction-guard.sh check` reports no file over the limits; the file's size is at most 27 000 bytes; every rule and command present before is present after, in the file or in a document it links; `pnpm anti-drift` and `pnpm docs:check` pass; `pnpm test:guardrails` passes; the pull request records the owner's acceptance of the edit.
- [ ] 1.3 Rewrite the production rules (design D8).
  - The rows of design D9a marked 1.3: the rules file (the production prohibition, the sentence that lets an agent run every `package.json` script, the tier summary, where production's secrets come from, the secrets line), `CONTEXT.md` (the row on a production deployment), `constraints.yaml` `environments` (its `prod` value and its `enforced_by`, which no longer rests on credential scoping), the tiers table and secrets rules of `docs/engineering/agent-operating-rules.md`, and a row in `docs/engineering/enforcement-index.md`, all saying what design D8 says.
  - The rules file states all of design D8: the owner's order per deployment; every `deploy:*` command that reaches the server needs it, `deploy:preflight`, `deploy:status` and `deploy:ca` included, and the owner may order one alone; `deploy:build`, `pnpm test:deploy` and the `local` transport need none; what an agent may do within a deployment; no interactive shell beyond the scripts; nothing outside the deployment directory; the secrets file written only through `deploy:secrets` and never read.
  - `constraints.yaml` `environments.prod` reads "owner-ordered deployment via pnpm deploy:* and the runbook; no other access" and its `enforced_by` names the owner's order, the deploy scripts and the rules file; `local` and `staging` are unchanged; the enforcement index row is at level `review-only`.
  - The two statements of the rule on destructive database operations stay unchanged: the clause of the rules file and its row in `CONTEXT.md` keep their words, and no added sentence gives an agent an exception to them.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.
  - Verify (docs): the search of design D9a finds no statement that agents never deploy, that production is "none" or "no access", that enforcement rests on credential scoping, or that secrets come from deployment platform settings; the `.env*` rules are unchanged; the clause on destructive database operations in the rules file and its row in `CONTEXT.md` read as before, and no sentence the task added lets an agent run one; `pnpm docs:check` passes; the rules-file checks.
- [ ] 1.4 Remove the SSRF and first-deployment preconditions (design D9).
  - The rows of design D9a marked 1.4: `CONTEXT.md`, TECH (the framework and deployment rows of §2, the Ollama sentence, both login-throttling sentences, the SSRF sentences and the platform-spend sentence of §8), README's stack table, its two local-only statements and its Ollama sentence, and the metrics deferral in the rules file and in `constraints.yaml`, as the owner ruled on the fourth record (1.1).
  - The spending-cap precondition stays, in every statement for a metered platform key. The byte bounds stay. README keeps the entry that says there is no login throttling and keeps that the base URL is not restricted. Mentions of Vercel that are not the deployment stay.
  - Verify (docs): the search of design D9a finds none of the old wording of each row; `CONTEXT.md` and TECH still state the 8 MiB and 64 KiB bounds and the cap for a metered key; the metrics downgrade is still recorded with its `profile_default`; `pnpm docs:check` passes; the rules-file checks.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.

Suggested fixture level: compact - documents and one gate file, checked by the guardrail and docs gates.
Minimal mergeable slice: 1.1 - the records land alone; 1.2 is independent of them and unblocks every later edit of the rules file.

## 2. Image and stack

- [ ] 2.1 Add the image (design D2, D3).
  - `Dockerfile` and `.dockerignore`; `pnpm deploy:build` builds `mindsprout-app:<tag>` for `linux/amd64`, the tag being the first 12 characters of the commit, and refuses a tree for which `git status --porcelain` prints anything; its row in the daily commands table of the rules file.
  - The build path follows design "Not yet specified": the emulated build first, measured; the host build of `.next` if it fails or exceeds 30 minutes, handed to the build as a second, named build context with the same `.dockerignore`. The task records the path and the time.
  - Verify (scripts): a modified tracked file and an untracked file that is not ignored are each refused with one line and no image; the ignored `deploy/target.conf` does not make the tree dirty.
  - Verify (rehearsal): the image builds for `linux/amd64` on Ubuntu 24.04 with the pinned Node and pnpm and carries the 12-character tag; a container started from it against the local Postgres answers `/api/healthz` with `ok`, runs as a non-root user, declares its health check and passes `pnpm native:installed`; the image holds `db/migrations` and `scripts/db-migrate.mjs`, no `.env` file, no `deploy/target.conf` and no development dependency; `next.config.ts` has no diff.
  - Verify (docs): the rules-file checks.
- [ ] 2.2 Add the production stack (design D1, D4).
  - `deploy/compose.yaml` and `deploy/Caddyfile`: three services, Postgres and Caddy pinned by digest, the services' environment from `secrets.env`, only the proxy publishes ports, named volumes, health-ordered start (`app` after a healthy `db`, `proxy` after a healthy `app`), restart unless stopped, `tls internal`, the redirect from port 80, the default SNI for an IP address, no HSTS, no buffering.
  - `pnpm deploy:build` gains the pull of the two images the compose file pins.
  - Verify (rehearsal): with the site address `localhost` the health answer comes through Caddy over HTTPS and its certificate chains to Caddy's root; port 80 redirects to HTTPS and no response carries HSTS; port 3000 and the database port are not reachable from the host; a Caddyfile rendered for an IP address and one rendered for a name validate, and neither holds a buffering or flush directive; both image references carry a digest and `deploy:build` leaves both images in the local daemon for `linux/amd64`; the compose file holds no secret value; `docker-compose.yml` and the dependencies of `package.json` have no diff.

Suggested fixture level: expanded - an image with a patched native dependency under emulation and a three-service stack.
Minimal mergeable slice: 2.1 - the image merges alone and is usable against the local database.

## 3. Release scripts

- [ ] 3.1 Add the target, the transport and the preflight (design D7).
  - `deploy/target.conf.example`; a `.gitignore` entry for `deploy/target.conf`; the four keys and the refusals of design D7; one transport function with `ssh` and `local`; `pnpm deploy:preflight` with the checks of design D7, changing nothing on the server; `pnpm test:deploy` with the first tests; the rows of both commands in the daily commands table of the rules file.
  - Verify (scripts): a missing file, a missing key, an unknown key and a malformed line are each refused with one line; `DEPLOY_DIR` defaults to `/opt/mindsprout` and `DEPLOY_TRANSPORT` to `ssh`; each failed check names itself; less than 10 GB free on the file system of the deployment directory fails; ports held by this stack pass; the `local` transport runs a step in a directory and skips the SSH and architecture checks; `git status --porcelain` does not list `deploy/target.conf`; with a stubbed `ssh`, every call names the target's destination and no other; `pnpm test:deploy` passes without a `docker` command and opens no SSH connection; no script names a host.
  - Verify (docs): the rules-file checks.
- [ ] 3.2 Add `pnpm deploy:secrets` (design D6).
  - `init` creates the mode-600 file with the seven keys of design D6, generating the two passwords and the encryption secret on the server, without replacing a value; `set <KEY>` takes the value from the environment when set, else from a prompt without echo, and sends it on standard input; `list` prints names.
  - `set` writes only its nine keys; no subcommand rotates a generated value; the command's row in the daily commands table of the rules file.
  - Verify (scripts): the file's mode and its seven keys; a second `init` changes nothing and an existing value survives; a set value appears in no output and no argument list, a stubbed `ssh` call's included; the environment wins over the prompt, which does not echo; `list` shows names only, the fifteen of design D6 and no other once every key is set; an unknown key, each of the five generated keys and `NODE_ENV` are refused by `set` and the file stays unchanged; `LOG_LEVEL` can be set; no file outside the deployment directory holds the secrets.
  - Verify (docs): the rules-file checks.
- [ ] 3.3 Add `pnpm deploy:ship` (design D3, D7).
  - Saves the three images, sends them with the compose file and the Caddyfile, and loads them; keeps the previous app image; the command's row in the daily commands table of the rules file.
  - Verify (scripts): the files arrive in the deployment directory; a failed transfer stops with one line and a non-zero exit and loads nothing; no script installs Docker or pulls an image on the target.
  - Verify (rehearsal): the images load into the local daemon under their tags.
  - Verify (docs): the rules-file checks.
- [ ] 3.4 Add `pnpm deploy:up` and `pnpm deploy:status` (design D5, D7).
  - In the order of design D7: the required-key check by name with its two one-line notes, `db` started and awaited, the dump (skipped without `schema_migrations`) under its name, the migration in a one-off container, the app role's login from the secrets file on every run, `app` and `proxy` started, the 120 s health wait, the retention of 5 dumps; the current commit's tag or `--tag`; `pnpm deploy:ca <file>`.
  - The Verification Matrix of the rules file and its mirror in `constraints.yaml` `verification` gain the production deployment row (design D7); the daily commands table gains the rows of `deploy:up`, `deploy:status` and `deploy:ca`.
  - Verify (scripts): a missing required key stops before anything runs; a missing `ADMIN_USERNAME` or `AI_PROVIDER` prints its note and goes on; a tag whose image is absent is refused and nothing is pulled; a failed dump or migration stops and starts nothing; a failed step names itself in one line; a health wait that runs out exits non-zero and rolls nothing back; the dump is named `<UTC time>-<tag>.dump`; the sixth dump removes the oldest; no secret value is in an argument list or in any output, in success or in failure; no script restores, drops, truncates, rolls a migration back, schedules a dump or sends one off the server; `deploy:status` and `deploy:ca` change nothing on the target.
  - Verify (rehearsal): a first run writes no dump, migrates and starts from the loaded images; the `app` container's database user is `mindsprout_app`; sign-up and a saved map work in a browser; a second run writes a dump, migrates nothing and sets the role's login again; `--tag` restarts the previous image and removes no row of `schema_migrations`; `deploy:status` prints the tag, the three services' state and the health answer; the certificate served chains to the file `deploy:ca` wrote; no SSH process starts and no model is called.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.
  - Verify (docs): the rules-file checks; the `Web page / UI` row of the Verification Matrix still names `pnpm e2e`.
- [ ] 3.5 Run the script tests in CI (design D14).
  - One step in the `Unit + contract tests` job of `.github/workflows/ci.yml`.
  - Verify (guardrails): `pnpm test:guardrails` passes; the job runs `pnpm test:deploy` on the pull request and `All checks passed` depends on it; the Playwright job is still aggregated by `All checks passed`.

Suggested fixture level: expanded - scripts that handle secrets and a production database, proven by tests and a full local rehearsal.
Minimal mergeable slice: 3.1 - the target, the transport and the preflight merge alone; each later script adds one command.

## 4. Runbook and regression

- [ ] 4.1 Write the runbook (design D10).
  - `docs/engineering/deployment.md` with the sections of design D10 and `## Known Limitations`, which names the accepted risks (no scheduled or off-site backup, the CA every client must trust, one smoke account per deployment) and the two things unproven before the first deployment.
  - It records the build path in use (2.1), and its preconditions ask whether the platform key is metered and, if so, whether its spending cap is set.
  - The rows of design D9a marked 4.1: the database page's intro, its password sentence and its deployment section, which now points to the runbook, and the pointers of TECH and README.
  - Verify (docs): `pnpm docs:check` passes; every `pnpm` command the runbook names is a `package.json` script; the restore is native commands, done by the owner by hand, with no step for an agent; trusting the certificate starts from `pnpm deploy:ca`; going back says when it is safe; DMXAPI is named as not a production provider, and a search of `deploy/` and `scripts/deploy/` for it finds nothing; the copy of the encryption secret is the owner's, by hand; the agent rule is linked, not copied; the search of design D9a finds none of the database page's old wording; the rehearsal follows the runbook's upgrade section step by step.
- [ ] 4.2 Write the regression checklist (design D11).
  - `docs/regression-checklist.md`: every user-visible behaviour of M1–M6, grouped by capability, each with steps, the expected result, AI or no-AI, and the smoke-subset mark.
  - Verify (docs): every capability in `openspec/specs/` with a user-visible requirement has at least one item under its name; every item has its steps, its result and exactly one mark; the smoke subset is exactly the no-AI items a freshly registered account can do through the interface; `pnpm docs:check` passes.
- [ ] 4.3 Walk the checklist locally (design D11).
  - With `agent-browser` against the verification server: the whole list at 1440 px in both themes, the narrow items at 390 px. The result table goes in the Epic; each failed item becomes an issue; a fixed item is walked again.
  - Verify (walk): evidence for every item in both themes and for the narrow items at 390 px; a console error fails its item; no paid key is used; the Epic holds one row per item and links each failure's issue, and each failure is fixed and walked again or waived by the owner there; this change removes or skips no test under `e2e/`.

Suggested fixture level: compact - two documents and one evidence run.
Minimal mergeable slice: 4.1 - the runbook merges alone; the checklist and its walk follow.

## 5. First deployment

- [ ] 5.1 (owner) Supply the target and order the deployment (design D12).
  - The owner's checklist in the Epic: the SSH destination and site address in `deploy/target.conf`; Docker Engine with the compose plugin on the server; the intranet model's protocol, base URL, model name and key; `ADMIN_USERNAME`; whether the platform key is metered and, if so, its spending cap; the order to deploy. The Epic holds ticks only, no value. This is a checklist item of the Epic, not an implementation issue.
- [ ] 5.2 Deploy for the first time (design D12).
  - On the owner's order, given in that session and ticked in the Epic: preflight, `deploy:secrets init` and `set`, build, ship, up, status, in one session. Nothing outside the runbook; a failed step gets only what the runbook says for it.
  - Verify: before the first step every item of 5.1's checklist is ticked and that checklist holds no value the owner supplied, 1.3 and 1.4 have merged, and every failed item of 4.3 is fixed or waived by the owner; `deploy:status` shows the tag and a healthy stack; the session's log holds no secret value and no command against the server that the runbook does not name; the Epic records the commit deployed.
- [ ] 5.3 Walk the smoke subset on the intranet (design D11).
  - With `agent-browser` against the site address and a fresh `smoke-<UTC time as yyyymmddThhmmssZ>` account whose password is not stored: the smoke subset only, no AI request; delete the maps created; check that the certificate chains to the root `pnpm deploy:ca` fetched. A failed item becomes an issue and is reported to the owner; the deployment stays up and the agent stops nothing.
  - The Epic then holds the owner's acceptance steps as a checklist; no agent ticks one.
  - Verify (walk): evidence for every smoke item in `.run/ui-evidence/regression-intranet/`; a console error fails its item; the chain check's output; the Epic lists the result of every smoke item and of no other, and a failed one links its issue while `deploy:status` still shows the deployed tag; the account stays and its library lists no map; no password is in the Epic, the evidence or the log.
- [ ] 5.4 Implement the records, close the docs and archive the change (design D12).
  - After the owner's acceptance in the Epic: move the four records to `decisions/implemented/` and add the amendment notes to decisions 0023 (login throttling only), 0044, 0046 and 0053, adding lines only; PRD §8 states the intranet release as M6's acceptance; README ticks M6; the runbook's Known Limitations drop the two items the deployment proved.
  - Verify (docs): `pnpm decisions:check` and `pnpm docs:check` pass; the four records are implemented and state what 1.1 gave them; the amended records differ by added lines only; none of these edits predates the owner's tick; `openspec validate --specs --strict` passes after `openspec archive m6-intranet-release --yes`, run after the two earlier M6 changes have archived.

Suggested fixture level: none - an owner checklist, a scripted release and its evidence, and the closing documentation.
Minimal mergeable slice: atomic - the deployment, its walk and the closing task follow one another and nothing merges between them but evidence.

## Spec coverage

| Capability                 | Requirement                                                                                                   | Tasks                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `deployment-authorisation` | An agent deploys to production only on the owner's order and only by the runbook and the scripts              | 1.3                                    |
| `deployment-authorisation` | Destructive database operations stay forbidden to agents                                                      | 1.3, 4.1                               |
| `deployment-authorisation` | The production secrets file is written only through `pnpm deploy:secrets` and never read by an agent          | 1.3, 4.1                               |
| `deployment-authorisation` | An agent opens no shell on the server beyond the scripts and changes nothing outside the deployment directory | 1.3                                    |
| `deployment-authorisation` | Every place that states the production rule states the same rule                                              | 1.3                                    |
| `deployment-authorisation` | The rules file fits its write guard with room to grow                                                         | 1.2, 1.3, 1.4, 2.1, 3.1, 3.2, 3.3, 3.4 |
| `deployment-authorisation` | The slimming drops no rule and no command                                                                     | 1.2                                    |
| `deployment-authorisation` | The owner accepts every edit to the rules file before the merge                                               | 1.2, 1.3, 1.4, 2.1, 3.1, 3.2, 3.3, 3.4 |
| `deployment-authorisation` | Four decision records carry the deployment decisions                                                          | 1.1, 5.4                               |
| `deployment-authorisation` | The SSRF record states the residual risk and has no revive condition                                          | 1.1, 5.4                               |
| `deployment-authorisation` | The not-built record gives each item its revive condition                                                     | 1.1, 5.4                               |
| `deployment-authorisation` | The records are proposed first and implemented by the closing task                                            | 1.1, 5.4                               |
| `deployment-authorisation` | No document states SSRF protection as a deployment precondition                                               | 1.4                                    |
| `deployment-authorisation` | The spending cap stays a precondition for a metered platform key                                              | 1.4                                    |
| `deployment-authorisation` | No document defers login throttling to a first public deployment                                              | 1.4                                    |
| `deployment-authorisation` | No document names Vercel as the deployment                                                                    | 1.4                                    |
| `deployment-authorisation` | The metrics deferral no longer waits for a deployment target                                                  | 1.4                                    |
| `deployment-authorisation` | PRD and README state the intranet release as M6 only after the owner's acceptance                             | 5.4                                    |
| `production-deployment`    | The production stack is one Compose project of three services                                                 | 2.2                                    |
| `production-deployment`    | Postgres and Caddy are the official images pinned by digest                                                   | 2.2                                    |
| `production-deployment`    | The app image is linux/amd64 on Ubuntu 24.04                                                                  | 2.1                                    |
| `production-deployment`    | The build context excludes secrets and local state                                                            | 2.1                                    |
| `production-deployment`    | The build path is measured and the runbook records it                                                         | 2.1, 4.1                               |
| `production-deployment`    | Images are built on the development machine and loaded on the server                                          | 3.3, 3.4                               |
| `production-deployment`    | Caddy serves HTTPS with its internal CA                                                                       | 2.2, 3.4                               |
| `production-deployment`    | The owner role migrates and mindsprout_app serves                                                             | 3.4                                    |
| `production-deployment`    | A dump precedes every migration                                                                               | 3.4                                    |
| `production-deployment`    | Migrations run in a one-off container before the new app starts                                               | 3.4                                    |
| `production-deployment`    | Destructive database operations are not deployment steps                                                      | 3.4, 4.1                               |
| `production-deployment`    | One secrets file on the server holds the production environment                                               | 2.2, 3.2                               |
| `production-deployment`    | deploy:secrets init generates values on the server and never replaces one                                     | 3.2                                    |
| `production-deployment`    | deploy:secrets set sends one value on standard input                                                          | 3.2                                    |
| `production-deployment`    | deploy:secrets list prints names only and no script discloses a value                                         | 3.2, 3.4                               |
| `production-deployment`    | The production platform AI is an intranet endpoint                                                            | 4.1                                    |
| `production-deployment`    | The target file names the server and holds no secret                                                          | 3.1                                    |
| `production-deployment`    | Every server-side step goes through one transport function                                                    | 3.1                                    |
| `production-deployment`    | A deploy script stops at its first failed step                                                                | 3.3, 3.4                               |
| `production-deployment`    | deploy:preflight checks the target before a deployment                                                        | 3.1                                    |
| `production-deployment`    | deploy:build builds from a clean tree and tags with the commit                                                | 2.1, 2.2                               |
| `production-deployment`    | deploy:ship carries the images and the stack files to the server                                              | 3.3, 3.4                               |
| `production-deployment`    | deploy:up checks keys, dumps, migrates, starts and waits for health                                           | 3.4                                    |
| `production-deployment`    | Going back is starting the previous image                                                                     | 3.4, 4.1                               |
| `production-deployment`    | deploy:status reports the running deployment                                                                  | 3.4                                    |
| `production-deployment`    | Script tests prove the deploy scripts without Docker                                                          | 2.1, 3.1, 3.2, 3.3, 3.4                |
| `production-deployment`    | CI runs the script tests                                                                                      | 3.5                                    |
| `production-deployment`    | The rehearsal proves the whole deployment locally                                                             | 2.2, 3.4                               |
| `production-deployment`    | The deployment commands are in the rules file and its mirror                                                  | 2.1, 3.1, 3.2, 3.3, 3.4                |
| `production-deployment`    | The runbook is the one home for how to deploy                                                                 | 4.1, 5.4                               |
| `release-regression`       | The regression checklist lists every user-visible behaviour of M1–M6                                          | 4.2                                    |
| `release-regression`       | The smoke subset is the no-AI items that need no seeded data                                                  | 4.2                                    |
| `release-regression`       | The whole checklist is walked locally before the first deployment                                             | 4.3                                    |
| `release-regression`       | A failed item of the local walk becomes an issue and holds the first deployment                               | 4.3, 5.2                               |
| `release-regression`       | The walks do not replace the Playwright suite                                                                 | 3.4, 3.5, 4.3                          |
| `release-regression`       | The first deployment waits for the owner's preconditions and order                                            | 5.2                                    |
| `release-regression`       | The first deployment is the runbook's steps in one session                                                    | 5.2                                    |
| `release-regression`       | The smoke subset is walked on the intranet after the first deployment                                         | 5.3                                    |
| `release-regression`       | The owner accepts the first deployment                                                                        | 5.3, 5.4                               |
| `release-regression`       | The change archives last                                                                                      | 5.4                                    |
