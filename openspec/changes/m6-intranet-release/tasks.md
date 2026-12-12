# Tasks

## Conventions

**No application code.** No task changes application behaviour under `src/`, and no task edits `db/migrations/` or `schemas/`. A comment under `src/` that states a precondition this change makes false is edited by its D9a task. There is one: the comment in `src/instrumentation.ts`, which 1.4b rewrites without changing a code line. No other task changes a file under `src/`. The homes are those of design D13. The environment check of the image is compiled from `src/shared/env.ts` as it is (design D2).

**Critical Paths.** 1.3, 1.4b and 3.4c edit `constraints.yaml` (the production tier, the metrics downgrade, the verification mirror) and 3.5 edits `.github/workflows/ci.yml`; each flags the edit in its pull request and attaches `pnpm test:guardrails` evidence.

**The rules file.** 1.2, 1.3, 1.4b and every task that adds a `deploy:*` or `test:deploy` script edit the rules file (`AGENTS.md`): 1.2 slims it, 1.3 rewrites the production rules, 1.4b rewrites its metrics entry, and a script task (2.1a, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4c) adds its row to the daily commands table; 3.4c also adds the Verification Matrix row. The owner accepts each edit before the merge. No task edits that file before 1.2 has merged. "The rules-file checks" in a verify clause are: the branch contains the merge of 1.2; each command the task adds is a `package.json` script and a row of the table; the write guard's check passes on the file; `pnpm anti-drift` passes; and the pull request records the owner's acceptance of the edit.

**Earlier M6 issues.**

- `m6-ui-foundation` issues #662 and #704 edit the rules file and wait for 1.2 (design D8). Neither names that blocker today. When this change's issues are created, the issue of 1.2 is created first and is recorded as a blocked-by dependency of #662 and of #704, with a line in each body that names it. 1.2 checks both and adds what is missing.
- `m6-export-and-history` issue #754 owns the 目标 cell of the M6 row of PRD §8. 5.4 edits the 验收 cell of that row and no other cell (design D9a).

**Secrets.** No task prints, reads back or commits a secret. Tests use made-up values and assert that they appear in no output and no argument list; a test may read a secrets file that `init` generated in the test's own temporary directory. In 5.2 no value passes through the session: the owner's values reach `deploy:secrets set` by one of the two ways of design D6.

**Statements made false.** Design D9a lists every statement this change makes false, where it is and which task edits it. A task's verify clause checks its rows of that table. A search that proves a statement gone covers the tracked files outside `decisions/` and `openspec/`.

**Production.** Only 5.2 and 5.3 touch the server, and only on the owner's order in that session (design D8, D12). Every other task proves itself with the script tests, the build checks or the local rehearsal.

**Tests and docs.**

- Scripts ship their tests in `pnpm test:deploy`; each refusal test and each no-leak test is seen failing before the script satisfies it. The last script task ships the rehearsal's output as evidence.
- Every script task whose script runs `docker` on the target asserts in its tests, on the stubbed `docker`, that each call's environment is the cleared one of design D6 and holds no variable of the calling shell.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines.
- A new document carries a `## Known Limitations` section and passes `pnpm docs:check`.

**Diff size.** Every task is planned to fit the 400-line limit. 4.2a to 4.2d each add list items to one document and may exceed it; such a pull request carries `diff-limit-exempt` with the justification that it holds checklist items and no code.

**Verification tiers.**

| Tier       | What it is                                                                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scripts    | `pnpm test:deploy`: the deploy scripts against a local directory, no Docker.                                                                                           |
| build      | Docker without the stack: the image built and inspected, one container of it against the local Postgres, `docker compose config`, Caddy's validation of the Caddyfile. |
| rehearsal  | The whole release on the development machine with the `local` transport and the site address localhost. It needs every deploy script, so only 3.4b and 4.1 use it.     |
| guardrails | `pnpm test:guardrails`.                                                                                                                                                |
| docs       | `pnpm docs:check`, `pnpm decisions:check`, `pnpm anti-drift`.                                                                                                          |
| walk       | An `agent-browser` walk of the regression checklist with evidence in `.run/ui-evidence/regression/` (local) or `.run/ui-evidence/regression-intranet/` (5.3).          |

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. 5.1 has no row: it is the owner's, and 5.2 proves that the deployment waited for it. 1.1 is documentation and has rows only for the records' content, with 5.4, which implements them.

**Ordering.** Every edge below is a real dependency. `#n` is an issue of an earlier M6 change.

1. No prerequisites: 1.1 and 1.2. Every other task needs 1.1.
2. Rules and documents: 1.3 needs 1.2. 1.4a needs nothing more: it edits no rules file. 1.4b needs 1.2: it edits the metrics entry of the rules file.
3. Script base: 3.1a needs 1.2, for its row in the rules file. 3.5 needs 3.1a, which creates `pnpm test:deploy`, and nothing more; it lands right after 3.1a so that CI gates every later script task: 3.1b, 2.1a, 3.2, 3.3 and 3.4c each need 3.5. 3.1b needs 3.1a.
4. Image and stack: 2.1a needs 3.1a and 1.2. 2.1b exists only when 2.1a's measurement calls for it, and needs 2.1a. 2.2 needs 2.1a, and 2.1b when it exists.
5. Scripts: 3.2 needs 3.1a and 2.1a, whose environment check its test runs. 3.3 needs 3.1a and 2.2. 3.4a needs 3.2 and 3.3. 3.4c needs 3.1a and 2.2. 3.4b needs 3.4a, 3.4c and 3.1b: its rehearsal runs every script. Every script task needs 1.2.
6. Documents: 4.1 needs 3.4b, 1.3 and #750, which rewrites the owner-registration passage of the database page. 4.2a needs #705 and #754, the archive tasks of the two earlier M6 changes, for its list to be final. 4.2b and 4.2c need 4.2a. 4.2d needs 4.2a, 4.2b and 4.2c: its verify clause checks the whole document. 4.3 needs 4.2a to 4.2d. 4.4 needs 4.3.
7. First deployment: 5.1 needs 4.1. 5.2 needs 5.1, 1.3, 1.4a, 1.4b, 3.5 and 4.4. 5.3 needs 5.2. 5.4 needs 5.3.

## 1. Decisions and rules

- [ ] 1.1 Add the four proposed decision records (design D9).
  - Under `decisions/proposed/`, with the next free numbers: intranet deployment; agent deployment authorisation and production secrets; SSRF protection not built; login throttling, CI deployment, scheduled backups and metrics not built.
  - Each states what it supersedes or amends and, where one exists, its revive condition: the deployment record amends TECH §2 and PRD §8; the authorisation record amends none and leaves decision 0001 unchanged; the SSRF record supersedes decisions 0044, 0046 and 0053 as far as they name SSRF; the fourth record amends decision 0023 for login throttling only.
  - The authorisation record states the rule of design D8 in full. It names restoring a dump and writing to the production database directly as forbidden whatever the order; it defines a committed migration under `db/migrations` that `deploy:up` applies after the dump as a forward migration whatever statement it holds; and it says that using the application as a user is not a direct write.
  - The SSRF record states the residual risk in full, that it has no revive condition by the owner's decision, what stays (the byte bound of 0046, the spending cap of 0053 for a metered key) and the outcome of the first-deployment review decision 0053 asked for.
  - The fourth record restates the metrics deferral as a default. It is the open question of this change (design Open Questions): the owner rules on it when accepting the record.
  - The amended records get their amendment notes when the new records are implemented (5.4); their text is never rewritten.
  - The owner accepts the records in the pull request, the metrics default included; 1.4b follows what the owner ruled.
  - Verify (docs): `pnpm decisions:check` passes; the four records are under `decisions/proposed/` with new ids and each states the points of the bullets above; decisions 0001, 0023, 0044, 0046 and 0053 have no diff; the pull request records the owner's acceptance and the ruling on the metrics default.
- [ ] 1.2 Bring the rules file under its write guard's limits (design D8).
  - Slim it by the guard's repair rules: relocate before condensing, never drop a rule, move text intact into linked documents. Today twelve lines of the daily commands table exceed the line limit and the file is 31 455 bytes of 32 768.
  - Target: no line over 307 bytes and at most 27 000 bytes in all, which leaves room for the rows and sentences this change adds.
  - Record the blocker on the earlier issues ("Earlier M6 issues" above): #662 and #704 each list this task's issue as a blocked-by dependency and name it in their body. The task adds whichever of the two is missing.
  - Verify: `bash .claude/hooks/instruction-guard/instruction-guard.sh check` reports no file over the limits; the file's size is at most 27 000 bytes; every rule and command present before is present after, in the file or in a document it links; `pnpm anti-drift` and `pnpm docs:check` pass; `pnpm test:guardrails` passes; the pull request records the owner's acceptance of the edit.
  - Verify (issues): before the merge, the blocked-by list of #662 and of #704 holds this task's issue, and each body has the line that names it.
- [ ] 1.3 Rewrite the production rules (design D8).
  - The rows of design D9a marked 1.3: the rules file (the production prohibition, the sentence that lets an agent run every `package.json` script, the tier summary, where production's secrets come from, the secrets line), `CONTEXT.md` (the row on a production deployment), `constraints.yaml` `environments` (its `prod` value and its `enforced_by`, which no longer rests on credential scoping), the tiers table and secrets rules of `docs/engineering/agent-operating-rules.md`, and a row in `docs/engineering/enforcement-index.md`, all saying what design D8 says.
  - The rules file states all of design D8:
    - the owner's order per deployment; every `deploy:*` command that reaches the server needs it, `deploy:preflight`, `deploy:status` and `deploy:ca` included, and the owner may order one alone; `deploy:build`, `pnpm test:deploy` and the `local` transport need none;
    - what an agent may do within a deployment; that a key update and going back to an earlier tag are deployments and need the order;
    - no interactive shell beyond the scripts; on the server only the deployment directory and this Compose project's images, containers, volumes and network;
    - after a failed `deploy:*` command the agent runs `deploy:status`, reports and waits for the owner; reading the server's logs is the owner's;
    - the secrets file written only through `deploy:secrets` and never read.
  - The paragraph on production that this task adds to the rules file names restoring a dump and writing to the production database directly as forbidden whatever the order, and states the definition of a forward migration (design D5, D8). The frozen clause is not where it says so.
  - The secrets rules of `docs/engineering/agent-operating-rules.md` say that an agent never writes a value into a command, never asks for one in the conversation and never prints or expands a variable that holds one, and name the two ways in which the owner's values reach `deploy:secrets set` (design D6).
  - `constraints.yaml` `environments.prod` reads "owner-ordered deployment via pnpm deploy:* and the runbook; no other access" and its `enforced_by` names the owner's order, the deploy scripts and the rules file; `local` and `staging` are unchanged; the enforcement index row is at level `review-only`.
  - The two statements of the rule on destructive database operations stay unchanged: the clause of the rules file and its row in `CONTEXT.md` keep their words, and no added sentence gives an agent an exception to them.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.
  - Verify (docs): the search of design D9a finds no statement that agents never deploy, that production is "none" or "no access", that enforcement rests on credential scoping, or that secrets come from deployment platform settings; the `.env*` rules are unchanged; the clause on destructive database operations in the rules file and its row in `CONTEXT.md` read as before; the added paragraph names restore and direct writes and defines a forward migration, and the only drop or truncate it describes is a statement of a committed migration; `pnpm docs:check` passes; the rules-file checks.
- [ ] 1.4a Remove the SSRF and first-deployment preconditions from the documents (design D9).
  - The rows of design D9a marked 1.4a: `CONTEXT.md`, TECH (the framework and deployment rows of §2, the Ollama sentence, both login-throttling sentences, the SSRF sentences and the platform-spend sentence of §8), README's stack table, its two local-only statements and its Ollama sentence. It edits neither the rules file nor `constraints.yaml`.
  - The spending-cap precondition stays, in every statement for a metered platform key. The byte bounds stay. README keeps the entry that says there is no login throttling and keeps that the base URL is not restricted. Mentions of Vercel that are not the deployment stay.
  - Verify (docs): the search of design D9a finds none of the old wording of each row; `CONTEXT.md` and TECH still state the 8 MiB and 64 KiB bounds and the cap for a metered key; `pnpm docs:check` passes.
- [ ] 1.4b Rewrite the metrics deferral as the owner ruled (design D9, Open Questions).
  - The row of design D9a marked 1.4b: the metrics entry of the rules file, `downgrades.metrics_collection` in `constraints.yaml`, both its `chosen` and its `reason`, and the comment above `register` in `src/instrumentation.ts`.
  - The rules file and `constraints.yaml` state the default of the fourth record with its revive condition, or the owner's ruling where it differs (1.1). The comment says in short what those two say and names `constraints.yaml` as the home of the downgrade; it need not repeat the revive condition.
  - In `src/instrumentation.ts` only lines of that comment change. None of the three rewritten statements contains the phrase `deployment target exists`.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.
  - Verify (docs): the search of design D9a finds no `deployment target exists`, in `src/` either; the metrics downgrade is still recorded with its `profile_default`; the three statements say what the pull request of 1.1 records as the owner's ruling; `pnpm docs:check` passes; the rules-file checks.
  - Verify (code): under `src/` the pull request changes only comment lines above `register` in `src/instrumentation.ts`; `pnpm lint` passes.

Suggested fixture level: compact - documents, one gate file and one comment, checked by the guardrail and docs gates.
Minimal mergeable slice: 1.1 - the records land alone; 1.2 is independent of them and unblocks every later edit of the rules file.

## 2. Image and stack

- [ ] 2.1a Add the image on the emulated path (design D2, D3).
  - `Dockerfile` and `.dockerignore`; `pnpm deploy:build` builds `mindsprout-app:<tag>` for `linux/amd64`, the tag being the first 12 characters of the commit, and refuses a tree for which `git status --porcelain` prints anything; its row in the daily commands table of the rules file.
  - The image holds the environment check: one command, compiled in the build stage from `src/shared/env.ts` as it is, that runs `loadEnv` on the container's environment, prints the names of the invalid fields and no value, and exits non-zero when a field is invalid.
  - The build runs `pnpm build` under emulation and the task measures it. The pull request records the time and the outcome: the emulated path stays, or 2.1b is needed because the build failed or took more than 30 minutes.
  - Verify (scripts): a modified tracked file and an untracked file that is not ignored are each refused with one line and no image; the ignored `deploy/target.conf` does not make the tree dirty; the environment check, built on the development machine the way the image builds it, accepts a valid environment, names `OPENAI_BASE_URL` and `AI_MODEL` for an incomplete provider and prints no value.
  - Verify (build): the image builds for `linux/amd64` on Ubuntu 24.04 with the pinned Node and pnpm and carries the 12-character tag; a container started from it against the local Postgres answers `/api/healthz` with `ok`, runs as a non-root user, declares its health check and passes `pnpm native:installed`; the environment check runs in a container of it; the image holds `db/migrations` and `scripts/db-migrate.mjs`, no `.env` file, no `deploy/target.conf` and no development dependency; the task's pull request changes neither `next.config.ts` nor a file under `src/`.
  - Verify (docs): the rules-file checks.
- [ ] 2.1b Replace the emulated path with the host-built path (design D2). Conditional.
  - Opened only when 2.1a recorded that the emulated build failed or took more than 30 minutes. Otherwise it is closed as not needed, with 2.1a's measurement as the reason.
  - `pnpm deploy:build` deletes `.next`, runs `pnpm build` on the host from the clean tree it has just checked, and hands that `.next` to the image build as a second, named build context, which copies it into an amd64 runtime stage. `.dockerignore` is unchanged. The emulated path is removed, not kept beside it.
  - Verify (scripts): with a `.next` that holds a marker file from another commit, the command deletes `.next` and runs `pnpm build` before the image build receives it.
  - Verify (build): the image is `linux/amd64`, passes `pnpm native:installed` and holds no marker file; `.dockerignore` still excludes `.next`; the build command names the second context; every check of 2.1a's build tier still passes.
- [ ] 2.2 Add the production stack (design D1, D3, D4, D6).
  - `deploy/compose.yaml` and `deploy/Caddyfile`:
    - three services; `db` and `proxy` named by the local tags `mindsprout-postgres:sha256-<digest>` and `mindsprout-caddy:sha256-<digest>`; `pull_policy: never` on every service;
    - each service's keys listed under `environment:` as design D6 assigns them, no `env_file`; `db` named `mindsprout` for its role and its database;
    - only the proxy publishes ports; named volumes; health-ordered start (`app` after a healthy `db`, `proxy` after a healthy `app`); restart unless stopped;
    - the Caddyfile takes its site address from `{$SITE_ADDRESS}`, sets it as the default SNI always, has `tls internal` and the redirect from port 80, no HSTS and no buffering; `proxy` gets `SITE_ADDRESS` from a Compose variable.
  - `pnpm deploy:build` gains the pull of the two official images by digest and their local tags, and refuses a reference of another shape.
  - Verify (scripts): a `db` reference without a digest is refused with one line and nothing is pulled.
  - Verify (build), with no stack running:
    - `docker compose config` accepts the file; its services are exactly the three; `proxy` publishes 80 and 443 and the others publish nothing; both references are a local tag with 64 hexadecimal characters; every service has `pull_policy: never`; no reference holds a registry host;
    - the `environment:` of `db` names `POSTGRES_PASSWORD` and no other key of the file; that of `app` names its twelve keys and none of `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`; that of `proxy` names none; the file holds no secret value;
    - Caddy's own validation accepts the Caddyfile with `SITE_ADDRESS=10.0.0.5` and with `SITE_ADDRESS=mindsprout.corp.example`; beside its upstream the Caddyfile names no host and no IP address, and it holds no buffering or flush directive;
    - `deploy:build` leaves both images in the local daemon for `linux/amd64` under their local tags, and the Postgres one is of major version 16;
    - `docker-compose.yml` and the dependencies of `package.json` have no diff.

Suggested fixture level: expanded - an image with a patched native dependency under emulation and a three-service stack.
Minimal mergeable slice: 2.1a - the image and `deploy:build` merge alone once 3.1a has landed `pnpm test:deploy`; the image is usable against the local database.

## 3. Release scripts

- [ ] 3.1a Add the target, the transport and the script tests (design D7).
  - `deploy/target.conf.example`; a `.gitignore` entry for `deploy/target.conf`; the four keys and the refusals of design D7; one transport function with `ssh` and `local`; `pnpm test:deploy` with the first tests; its row in the daily commands table of the rules file.
  - The transport starts every `docker` command of a step with a cleared environment (design D6): `PATH`, `HOME`, the `DOCKER_*` variables and what the step sets itself, cleared on the side where the command runs.
  - Verify (scripts): a missing file, a missing key, an unknown key, an unknown transport and a malformed line are each refused with one line; `DEPLOY_DIR` defaults to `/opt/mindsprout` and `DEPLOY_TRANSPORT` to `ssh`; the `local` transport runs a step in a directory; a stubbed `docker` started by a step from a shell that exports `OPENAI_API_KEY` and `DATABASE_URL` sees neither, and sees `PATH`, `HOME`, a `DOCKER_HOST` that was set and the variable the step set, and no other; with a stubbed `ssh`, the recorded command clears the environment on the server before `docker`; `git status --porcelain` does not list `deploy/target.conf`; with a stubbed `ssh`, every call names the target's destination and no other; `pnpm test:deploy` passes without a `docker` command and opens no SSH connection; no script names a host.
  - Verify (docs): the rules-file checks.
- [ ] 3.1b Add `pnpm deploy:preflight` (design D7).
  - The eight named checks of design D7, changing nothing on the server; its row in the daily commands table of the rules file.
  - Verify (scripts): each failed check names itself; Docker that needs `sudo` fails; a deployment directory that does not exist passes when its nearest existing ancestor is writable, is checked for disk space there, and is not created; one that cannot be created or written fails; less than 10 GB free fails and exactly 10 GB passes; ports held by this stack pass; a site name that does not resolve fails; the `local` transport skips the SSH and architecture checks and runs the others; the `docker` calls of the Docker, Compose and port checks have the cleared environment of design D6.
  - Verify (docs): the rules-file checks.
- [ ] 3.2 Add `pnpm deploy:secrets` (design D6).
  - `init` creates the deployment directory and the mode-600 file with the seven keys of design D6, generating the two passwords and the encryption secret on the server in the formats of design D6, without replacing a value.
  - `set <KEY>` takes the value from the variable `DEPLOY_SECRET_<KEY>` when set and not empty, else from a prompt without echo, and sends it on standard input; it reads no variable under the key's bare name; it writes every value single-quoted and refuses an empty value, a value with a single quote or a line break, and a call with neither the variable nor a terminal. `list` prints names.
  - `set` refuses when no secrets file exists: one line that names `pnpm deploy:secrets init`, before it reads or asks for a value, and neither the file nor the deployment directory is created.
  - `set` writes only its nine keys; no subcommand rotates a generated value; the command's row in the daily commands table of the rules file.
  - Verify (scripts):
    - the file's mode and its seven keys; the directory is created with mode 700; a second `init` changes nothing and an existing value survives;
    - the encryption secret is 44 characters of base64 that decode to 32 bytes; the two passwords are 64 lowercase hexadecimal characters and differ; both URLs have the form of design D6; the keys `app` receives from the generated file pass the environment check of 2.1a, that is the real `loadEnv`;
    - a set value appears in no output and no argument list, a stubbed `ssh` call's included; the `DEPLOY_SECRET_<KEY>` variable wins over the prompt, which does not echo; a variable under the key's bare name is not read; without the variable and without a terminal `set` refuses and the file is unchanged; an empty variable counts as absent; an empty value and a value with a single quote are refused; `made-up$value#4711` is written as a single-quoted line;
    - `set` for a deployment directory that does not exist is refused with one line naming `pnpm deploy:secrets init`, prints no value and leaves the directory absent; in a terminal, with the directory present and no file, it shows no prompt and creates no file; after `init` the same call succeeds;
    - `list` shows names only, the fifteen of design D6 and no other once every key is set; an unknown key, each of the five generated keys and `NODE_ENV` are refused by `set` and the file stays unchanged; `LOG_LEVEL` can be set; no file outside the deployment directory holds the secrets.
  - Verify (docs): the rules-file checks.
- [ ] 3.3 Add `pnpm deploy:ship` (design D3, D7).
  - Creates the deployment directory, with mode 700, when absent; saves the three images, sends them with the compose file and the Caddyfile as they are, loads them and checks that the target's daemon lists the three tags; keeps the previous app image; the command's row in the daily commands table of the rules file.
  - Verify (scripts): an absent deployment directory is created with mode 700; the files arrive in the deployment directory, `Caddyfile` byte for byte; a failed transfer stops with one line and a non-zero exit and loads nothing; a tag missing after the load stops with one line that names it; the `docker` calls on the target have the cleared environment of design D6; no script installs Docker or pulls an image on the target.
  - Verify (docs): the rules-file checks.
- [ ] 3.4a Add `pnpm deploy:up` up to the role login (design D5, D7).
  - Steps 1 to 8 of design D7: the key check by name with its two one-line notes; the image check for the three tags; the environment check in a one-off container with the `app` service's environment; `db` started and awaited; the schema check; the dump (skipped without `schema_migrations`) under its name, with the retention of 5; the migration in a one-off container that holds only `MIGRATION_DATABASE_URL`; the app role's login from the secrets file on every run. The current commit's tag or `--tag`. Every `docker compose` command gets `SITE_ADDRESS` from the target file. Every `docker` command on the target, the two one-off containers' included, starts with the cleared environment of design D6.
  - Until 3.4b lands, the command ends after step 8 and says so in one line. Its row in the daily commands table of the rules file.
  - Verify (scripts):
    - a missing required key stops before anything runs; a missing `ADMIN_USERNAME` or `AI_PROVIDER` prints its note and goes on;
    - a tag whose image is absent and a missing pinned image are each refused, and nothing is pulled;
    - an incomplete provider and a malformed encryption secret are each refused by the environment check with one line that names the field and no value, before `db` is started; a file as `init` generated it passes; the check's container has the `app` service's environment;
    - with a recorded migration of tag `B` that the image of tag `A` lacks, `deploy:up --tag A` is refused by the schema check: no dump, nothing started, no row removed, nothing restored (`production-deployment` "Going back never undoes a migration"); a schema the image knows passes;
    - a failed dump or migration stops and starts nothing; a failed step names itself in one line; the dump is named `<UTC time>-<tag>.dump`; the sixth dump removes the oldest;
    - the migration container is given `MIGRATION_DATABASE_URL` and no other key; `SITE_ADDRESS` is on every `docker compose` command;
    - run from a shell that exports `OPENAI_API_KEY=made-up-shell-4711` and `DATABASE_URL=made-up-shell-4712`, with other values for both in the secrets file: neither shell value is in the environment or the arguments of any `docker` call; a stub that fills variables as Compose does, from its own environment before the `--env-file`, hands the environment check the file's two values; a shell `AI_PROVIDER` does not fill the key the file lacks, and the note for a missing `AI_PROVIDER` is printed;
    - no secret value is in an argument list or in any output, in success or in failure; no script restores, drops, truncates, rolls a migration back, schedules a dump or sends one off the server.
  - Verify (docs): the rules-file checks.
- [ ] 3.4b Finish `pnpm deploy:up` and run the rehearsal (design D7, D14).
  - Steps 9 and 10 of design D7: `app` and `proxy` started with the image of the tag, and the 120 s wait on the health request of 3.4c. `--tag` then goes back to a previous image or applies a changed key.
  - Verify (scripts): a health wait that runs out, and a certificate that does not verify for 120 s, each exit non-zero with one line naming the health check and roll nothing back; `deploy:up` and `deploy:status` disclose no value of the secrets file in success or in failure.
  - Verify (rehearsal), the whole flow with the `local` transport and the site address `localhost`: preflight, `deploy:secrets init`, build, ship, up, status, `deploy:ca`:
    - a first run writes no dump, migrates and starts from the loaded local tags; `schema_migrations` holds `0004_drop_ai_usage.sql` and there is no table `ai_usage`; the first `deploy:up` succeeds before any `deploy:ca` has run;
    - `/api/healthz` answers `ok` through Caddy over HTTPS with a certificate that names `localhost` and chains to the file `deploy:ca` wrote; port 80 redirects to HTTPS and no response carries HSTS;
    - Docker lists no host port for `app` or `db`, and only 80 and 443 for the project;
    - the `app` container's database user is `mindsprout_app`; its environment holds none of `MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`; the `proxy` container holds no key of the secrets file; a key set to `made-up$value#4711` reaches `app` unchanged, also when the shell that runs `deploy:up` exports another value under that key's name;
    - sign-up and a saved map work in a browser;
    - a second run writes a dump, migrates nothing and sets the role's login again;
    - `LOG_LEVEL` set to `warn` leaves the running `app` at `info` until `deploy:up --tag <running tag>`, after which it is `warn`;
    - `--tag` restarts the previous image and removes no row of `schema_migrations`; `deploy:status` prints the tag, the three services' state and the health answer;
    - no SSH process starts and no model is called.
- [ ] 3.4c Add `pnpm deploy:status` and `pnpm deploy:ca` (design D4, D7).
  - The health request of design D7: sent from the development machine to the site address, verified against Caddy's root certificate read from the target for that request. `deploy:status` prints the running tag, the services' state and the health answer; `deploy:ca <file>` writes the root certificate to a file. Both change nothing on the target.
  - The Verification Matrix of the rules file and its mirror in `constraints.yaml` `verification` gain the production deployment row (design D7); the daily commands table gains the rows of `deploy:status` and `deploy:ca`.
  - Verify (scripts): with a stubbed `ssh`, no `ssh` process carries the health request and the only thing read from the target for it is the root certificate; a certificate that does not verify gives no health answer; `deploy:status` and `deploy:ca` change nothing in the deployment directory and print no value of the secrets file; their `docker` calls have the cleared environment of design D6.
  - Verify (guardrails): `pnpm test:guardrails` passes with the edited `constraints.yaml`.
  - Verify (docs): the rules-file checks; the `Web page / UI` row of the Verification Matrix still names `pnpm e2e`.
- [ ] 3.5 Run the script tests in CI (design D14).
  - One step in the `Unit + contract tests` job of `.github/workflows/ci.yml`. It lands right after 3.1a.
  - Verify (guardrails): `pnpm test:guardrails` passes; the job runs `pnpm test:deploy` on the pull request and `All checks passed` depends on it; the Playwright job is still aggregated by `All checks passed`.

Suggested fixture level: expanded - scripts that handle secrets and a production database, proven by tests and a full local rehearsal.
Minimal mergeable slice: 3.1a - the target, the transport and `pnpm test:deploy` merge alone; 3.5 then gates each later script task, and each of those adds one command.

## 4. Runbook and regression

- [ ] 4.1 Write the runbook (design D10).
  - `docs/engineering/deployment.md` with the sections of design D10 and `## Known Limitations`, which names the accepted risks (no scheduled or off-site backup, the CA every client must trust, one smoke account per smoke walk, no script that reads the production logs) and the three things unproven before the first deployment.
  - The first-deployment section holds the order of design D12, `pnpm deploy:ca` included; the two ways in which the owner's values reach `deploy:secrets set`; that `set` refuses before `init`, so the owner's own `set` calls come after it; the agent's wait for the owner's tick in the Epic before `pnpm deploy:secrets list`; and the owner's registration of the administrator before the address is shared and before the smoke walk.
  - The section on a failed step has an entry for each script and each of the ten steps of `deploy:up`: what the failure leaves behind, whether running the command again is safe, that the agent stops and reports, and the native commands with which the owner reads the logs.
  - It has a section on changing a key, and its upgrade section ends at `pnpm deploy:status`.
  - It records the build path in use and the measured time (2.1a, 2.1b), and its preconditions ask whether the platform key is metered and, if so, whether its spending cap is set.
  - The rows of design D9a marked 4.1: the database page's intro, its password sentence and its deployment section, which now points to the runbook, and the pointers of TECH and README.
  - Verify (docs): `pnpm docs:check` passes; every `pnpm` command the runbook names is a `package.json` script; the first-deployment section names its commands in order, with the wait for the owner's own `set` calls and `pnpm deploy:secrets list` between `pnpm deploy:secrets set` and `pnpm deploy:build`; it describes both ways in which the owner's values reach `deploy:secrets set`, the export before the session and the owner's own terminal after `init`, and names no way in which a value enters the agent's session; the failure section has every entry; the restore is native commands, done by the owner by hand, with no step for an agent; the runbook names restore and direct writes as forbidden to an agent and defines a forward migration; trusting the certificate starts from `pnpm deploy:ca`; going back says that it is refused across a migration; DMXAPI is named as not a production provider, and a search of `deploy/` and `scripts/deploy/` for it finds nothing; the copy of the encryption secret is the owner's, by hand; the agent rule is linked, not copied; the search of design D9a finds none of the database page's old wording.
  - Verify (rehearsal), which needs Docker: the rehearsal's second deployment follows the runbook's upgrade section step by step and ends with `deploy:status`; a changed `LOG_LEVEL` follows the section on changing a key step by step.
- [ ] 4.2a Start the regression checklist: map editing (design D11).
  - `docs/regression-checklist.md` with its item format (steps, the expected result, AI or no-AI, the smoke-subset mark) and `## Known Limitations`. Items for every user-visible behaviour of `canvas-editing`, `canvas-layout`, `map-tree-ops`, `map-undo-history`, `editor-shortcuts` and `editor-chrome`.
  - Verify (docs): each of these capabilities that has a user-visible requirement has at least one item under its name; every item has its steps, its result and exactly one mark; the smoke mark is on exactly the no-AI items a freshly registered account can do through the interface; `pnpm docs:check` passes.
- [ ] 4.2b Add the checklist items for the library, storage, versions and export.
  - Items for `map-library`, `map-persistence`, `cloud-map-storage`, `map-versions` and `map-export`.
  - Verify (docs): as 4.2a, for these capabilities.
- [ ] 4.2c Add the checklist items for AI.
  - Items for `topic-generation`, `node-grow`, `text-import`, `chat-panel`, `chat-history`, `ai-availability`, `ai-provider`, `ai-context-budget`, `provider-settings` and the `ai-*-api` capabilities whose result a person sees.
  - Verify (docs): as 4.2a, for these capabilities; every item with a step that sends a request to a model is marked AI and is not in the smoke subset.
- [ ] 4.2d Add the checklist items for accounts and shared UI, and close the list.
  - Items for `account-auth`, `account-admin`, `account-password`, `theme`, `ui-foundation`, `page-states`, `empty-states`, `notices` and `responsive-viewing`, and for every other capability of `openspec/specs/` with a user-visible requirement that 4.2a to 4.2c did not name.
  - Verify (docs): as 4.2a, for these capabilities; and over the whole document: every group heading is a directory of `openspec/specs/`; every capability there with a user-visible requirement has a group with at least one item; the smoke subset is exactly the no-AI items a freshly registered account can do through the interface.
- [ ] 4.3 Walk the checklist locally (design D11).
  - With `agent-browser` against the verification server: the whole list once, at 1440 px in both themes, the narrow items at 390 px. The result table goes in the Epic; each failed item becomes an issue. The task ends with the table and the issues; it fixes nothing.
  - Verify (walk): evidence for every item in both themes and for the narrow items at 390 px; a console error fails its item; no paid key is used; the Epic holds one row per item and links each failure's issue; this change removes or skips no test under `e2e/`.
- [ ] 4.4 Walk the fixed items again and record the waivers (design D11).
  - After the fixes of 4.3's issues have merged: each fixed item is walked again and its row in the Epic carries the second result. An item the owner waives is recorded as waived by the owner in the Epic; an agent waives nothing. When 4.3 found no failure, the task records that in the Epic and ends.
  - Verify (walk): every row that failed in 4.3 now passes with new evidence or carries the owner's waiver; no failed row is left without one of the two; no paid key is used.

Suggested fixture level: compact - documents, one full walk and one further walk per round of fixes, with evidence under `.run/ui-evidence/regression/`.
Minimal mergeable slice: 4.1 - the runbook merges alone; each part of the checklist then merges alone, and the walks follow.

## 5. First deployment

- [ ] 5.1 (owner) Supply the target and order the deployment (design D12).
  - The owner's checklist in the Epic: the SSH destination and site address in `deploy/target.conf`; Docker Engine with the compose plugin on the server, usable by the SSH user without `sudo`, and a deployment directory that user can create or write; the intranet model's protocol, base URL, model name and key; those values and `ADMIN_USERNAME` ready for `deploy:secrets set` by one of the two ways of design D6: exported as `DEPLOY_SECRET_<KEY>` in the shell that will start the session, or at hand for the owner's own terminal, where the owner types them during the session, after the agent's `init` (no key can be set before it); whether the platform key is metered and, if so, its spending cap; the order to deploy. The Epic holds ticks only, no value. This is a checklist item of the Epic, not an implementation issue.
- [ ] 5.2 Deploy for the first time (design D12).
  - On the owner's order, given in that session and ticked in the Epic, in one session: `deploy:preflight`, `deploy:secrets init`, `deploy:secrets set` for each key the owner exported, the wait for the owner's own `set` calls, `deploy:secrets list`, `deploy:build`, `deploy:ship`, `deploy:up`, `deploy:status`, `deploy:ca <file>`.
  - Each `deploy:secrets set` names its key only: the value comes from the `DEPLOY_SECRET_<KEY>` variable the owner exported before the session.
  - After `init` and its own `set` commands the agent adds one item to the Epic for the owner's own `set` calls, tells the owner that `init` has run, and waits. The owner runs `deploy:secrets set` in a terminal of their own for each key they did not export, and ticks the item; an owner who exported everything ticks it without running anything. Only after the tick does the agent run `deploy:secrets list`, report the names and go on to `deploy:build`. The item is not part of 5.1's checklist, names no key, and no agent ticks it.
  - Nothing outside the runbook. After a failed step the agent runs `deploy:status`, reports and waits for the owner.
  - After `deploy:ca` the agent posts the owner's checklist in the Epic and waits: the owner registers the account named by `ADMIN_USERNAME` and ticks it, before the address is given to anyone else. 5.3 starts only after that tick.
  - Verify: before the first step every item of 5.1's checklist is ticked and that checklist holds no value the owner supplied, 1.3, 1.4a and 1.4b have merged, and every failed item of 4.3 is fixed or waived by the owner (4.4); the item for the owner's own `set` calls was added to the Epic after `init` and ticked by the owner before `deploy:secrets list`, `deploy:build` or any later step ran; `deploy:status` shows the tag and a healthy stack; `deploy:ca` ran after it; the session's log holds no secret value, no command line with a value for a key, no request for a value and no command against the server that the runbook does not name; the Epic records the commit deployed, the outputs of `deploy:preflight` and of `deploy:ship`'s tag check, and the owner's tick for the administrator before any result of 5.3.
- [ ] 5.3 Walk the smoke subset on the intranet (design D11).
  - In the session and under the order of 5.2, after the owner's tick for the administrator. With `agent-browser` against the site address and a fresh `smoke-<UTC time as yyyymmddThhmmssZ>` account whose password is not stored: the smoke subset only, no AI request; delete the maps created; check that the certificate chains to the root that 5.2's `pnpm deploy:ca` fetched. A failed item becomes an issue and is reported to the owner; the deployment stays up and the agent stops nothing.
  - The Epic holds the owner's acceptance steps as a checklist since 5.2; no agent ticks one.
  - Verify (walk): evidence for every smoke item in `.run/ui-evidence/regression-intranet/`; a console error fails its item; the chain check's output; the Epic lists the result of every smoke item and of no other, and a failed one links its issue while `deploy:status` still shows the deployed tag; the account stays and its library lists no map; no password is in the Epic, the evidence or the log.
- [ ] 5.4 Implement the records, close the docs and archive the change (design D12).
  - After the owner's acceptance in the Epic: move the four records to `decisions/implemented/` and add the amendment notes to decisions 0023 (login throttling only), 0044, 0046 and 0053, adding lines only; the 验收 cell of the M6 row of PRD §8 states the intranet release, and the 目标 cell stays as #754 left it; README ticks M6; the runbook's Known Limitations drop the three items the deployment proved.
  - Verify (docs): `pnpm decisions:check` and `pnpm docs:check` pass; the four records are implemented and state what 1.1 gave them; the amended records differ by added lines only; the diff over PRD §8 changes the 验收 cell of the M6 row and no other cell; none of these edits predates the owner's tick; `openspec validate --specs --strict` passes after `openspec archive m6-intranet-release --yes`, run after the two earlier M6 changes have archived.

Suggested fixture level: none - an owner checklist, a scripted release and its evidence, and the closing documentation.
Minimal mergeable slice: atomic - the deployment, its walk and the closing task follow one another and nothing merges between them but evidence.

## Spec coverage

| Capability                 | Requirement                                                                                                   | Tasks                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `deployment-authorisation` | An agent deploys to production only on the owner's order and only by the runbook and the scripts              | 1.3                                                     |
| `deployment-authorisation` | Destructive database operations stay forbidden to agents                                                      | 1.1, 1.3, 4.1                                           |
| `deployment-authorisation` | The production secrets file is written only through `pnpm deploy:secrets` and never read by an agent          | 1.3, 4.1                                                |
| `deployment-authorisation` | An agent opens no shell on the server beyond the scripts and changes nothing outside the deployment directory | 1.3, 4.1                                                |
| `deployment-authorisation` | Every place that states the production rule states the same rule                                              | 1.3                                                     |
| `deployment-authorisation` | The rules file fits its write guard with room to grow                                                         | 1.2, 1.3, 1.4b, 2.1a, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4c  |
| `deployment-authorisation` | The slimming drops no rule and no command                                                                     | 1.2                                                     |
| `deployment-authorisation` | The owner accepts every edit to the rules file before the merge                                               | 1.2, 1.3, 1.4b, 2.1a, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4c  |
| `deployment-authorisation` | Four decision records carry the deployment decisions                                                          | 1.1, 5.4                                                |
| `deployment-authorisation` | The SSRF record states the residual risk and has no revive condition                                          | 1.1, 5.4                                                |
| `deployment-authorisation` | The not-built record gives each item its revive condition                                                     | 1.1, 5.4                                                |
| `deployment-authorisation` | The records are proposed first and implemented by the closing task                                            | 1.1, 1.4b, 5.4                                          |
| `deployment-authorisation` | No document states SSRF protection as a deployment precondition                                               | 1.4a                                                    |
| `deployment-authorisation` | The spending cap stays a precondition for a metered platform key                                              | 1.4a                                                    |
| `deployment-authorisation` | No document defers login throttling to a first public deployment                                              | 1.4a                                                    |
| `deployment-authorisation` | No document names Vercel as the deployment                                                                    | 1.4a                                                    |
| `deployment-authorisation` | The metrics deferral no longer waits for a deployment target                                                  | 1.4b                                                    |
| `deployment-authorisation` | PRD and README state the intranet release as M6 only after the owner's acceptance                             | 5.4                                                     |
| `production-deployment`    | The production stack is one Compose project of three services                                                 | 2.2, 3.4b                                               |
| `production-deployment`    | Postgres and Caddy are the official images pinned by digest                                                   | 2.2                                                     |
| `production-deployment`    | The app image is linux/amd64 on Ubuntu 24.04                                                                  | 2.1a                                                    |
| `production-deployment`    | The build context excludes secrets and local state                                                            | 2.1a, 2.1b                                              |
| `production-deployment`    | The build path is measured and the runbook records it                                                         | 2.1a, 2.1b, 4.1                                         |
| `production-deployment`    | Images are built on the development machine and loaded on the server                                          | 2.2, 3.3, 3.4a, 3.4b                                    |
| `production-deployment`    | Caddy serves HTTPS with its internal CA                                                                       | 2.2, 3.4a, 3.4b, 3.4c                                   |
| `production-deployment`    | The owner role migrates and mindsprout_app serves                                                             | 3.4a, 3.4b                                              |
| `production-deployment`    | A dump precedes every migration                                                                               | 3.4a, 3.4b                                              |
| `production-deployment`    | Migrations run in a one-off container before the new app starts                                               | 3.4a, 3.4b                                              |
| `production-deployment`    | Destructive database operations are not deployment steps                                                      | 3.4a, 4.1                                               |
| `production-deployment`    | One secrets file on the server holds the production environment                                               | 2.2, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4b, 3.4c             |
| `production-deployment`    | deploy:secrets init generates values on the server and never replaces one                                     | 3.2                                                     |
| `production-deployment`    | deploy:secrets set sends one value on standard input                                                          | 3.2, 4.1, 5.2                                           |
| `production-deployment`    | deploy:secrets list prints names only and no script discloses a value                                         | 3.2, 3.4b, 3.4c                                         |
| `production-deployment`    | The production platform AI is an intranet endpoint                                                            | 4.1                                                     |
| `production-deployment`    | The target file names the server and holds no secret                                                          | 3.1a                                                    |
| `production-deployment`    | Every server-side step goes through one transport function                                                    | 3.1a, 3.4c                                              |
| `production-deployment`    | A deploy script stops at its first failed step                                                                | 3.3, 3.4a                                               |
| `production-deployment`    | deploy:preflight checks the target before a deployment                                                        | 3.1b                                                    |
| `production-deployment`    | deploy:build builds from a clean tree and tags with the commit                                                | 2.1a, 2.1b, 2.2                                         |
| `production-deployment`    | deploy:ship carries the images and the stack files to the server                                              | 3.3, 3.4b                                               |
| `production-deployment`    | deploy:up checks keys, dumps, migrates, starts and waits for health                                           | 3.4a, 3.4b, 3.4c                                        |
| `production-deployment`    | deploy:up refuses an invalid environment before it changes anything                                           | 2.1a, 3.4a                                              |
| `production-deployment`    | Going back is starting the previous image                                                                     | 3.4a, 3.4b, 4.1                                         |
| `production-deployment`    | deploy:status reports the running deployment                                                                  | 3.4b, 3.4c                                              |
| `production-deployment`    | A changed key takes effect at the next deploy:up                                                              | 3.4b, 4.1                                               |
| `production-deployment`    | Script tests prove the deploy scripts without Docker                                                          | 2.1a, 2.1b, 2.2, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4b, 3.4c |
| `production-deployment`    | CI runs the script tests                                                                                      | 3.5                                                     |
| `production-deployment`    | The rehearsal proves the whole deployment locally                                                             | 3.4b                                                    |
| `production-deployment`    | The deployment commands are in the rules file and its mirror                                                  | 2.1a, 3.1a, 3.1b, 3.2, 3.3, 3.4a, 3.4c                  |
| `production-deployment`    | The runbook is the one home for how to deploy                                                                 | 4.1, 5.4                                                |
| `release-regression`       | The regression checklist lists every user-visible behaviour of M1–M6                                          | 4.2a, 4.2b, 4.2c, 4.2d                                  |
| `release-regression`       | The smoke subset is the no-AI items that need no seeded data                                                  | 4.2a, 4.2b, 4.2c, 4.2d                                  |
| `release-regression`       | The whole checklist is walked locally before the first deployment                                             | 4.3, 4.4                                                |
| `release-regression`       | A failed item of the local walk becomes an issue and holds the first deployment                               | 4.3, 4.4, 5.2                                           |
| `release-regression`       | The walks do not replace the Playwright suite                                                                 | 3.4c, 3.5, 4.3                                          |
| `release-regression`       | The first deployment waits for the owner's preconditions and order                                            | 5.2                                                     |
| `release-regression`       | The first deployment is the runbook's steps in one session                                                    | 5.2                                                     |
| `release-regression`       | The owner registers the administrator before the address is shared                                            | 5.2                                                     |
| `release-regression`       | The smoke subset is walked on the intranet after the first deployment                                         | 5.3                                                     |
| `release-regression`       | The owner accepts the first deployment                                                                        | 5.2, 5.3, 5.4                                           |
| `release-regression`       | A later deployment is accepted by deploy:status                                                               | 4.1                                                     |
| `release-regression`       | The change archives last                                                                                      | 5.4                                                     |
