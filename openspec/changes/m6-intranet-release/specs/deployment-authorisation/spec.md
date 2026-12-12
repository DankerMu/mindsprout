## Purpose

State what an agent may and may not do in production, keep every document and file that states that rule saying the same thing, keep `AGENTS.md` within its write guard while the rule is added, and record the preconditions that are not built.

In this capability a deployment is one tag brought to the production server by the `deploy:*` scripts (`production-deployment`). "Searched" means a search of the tracked files outside `decisions/` and `openspec/` for the exact phrase quoted. The task numbers are those of this change's `tasks.md`. TECH is `docs/TECH.md`, PRD is `docs/PRD.md` and README is `README.md`. A section of `AGENTS.md` named here means that section where task 1.2 left it: in `AGENTS.md`, or in a document it links.

## ADDED Requirements

### Requirement: An agent deploys to production only on the owner's order and only by the runbook and the scripts

An agent SHALL deploy to production only when the owner orders it in that session, and only by the runbook `docs/engineering/deployment.md` (`production-deployment` "The runbook is the one home for how to deploy") and the `deploy:*` scripts.

Every `deploy:*` command that reaches the server SHALL need the owner's order, the read-only ones included: `pnpm deploy:preflight`, `pnpm deploy:status` and `pnpm deploy:ca`. The owner may order one of them alone. `pnpm deploy:build`, `pnpm test:deploy` and any command on the `local` transport SHALL need no order.

Within a deployment an agent SHALL be allowed to build, ship, write secrets through `pnpm deploy:secrets`, take the dump, run forward migrations, start the stack and run the smoke walk (`release-regression` "The smoke subset is walked on the intranet after the first deployment").

An order SHALL cover one deployment. A later deployment SHALL need a new order. A key update, that is `pnpm deploy:secrets set` and the `pnpm deploy:up` that applies it (`production-deployment` "A changed key takes effect at the next deploy:up"), SHALL be a deployment in this sense, and so SHALL going back to an earlier tag (`production-deployment` "Going back is starting the previous image").

`AGENTS.md` `## Agent Operating Rules` SHALL state all four paragraphs. Its `### What agents may not do` SHALL NOT forbid a production deployment outright. Its `### What agents may do`, which today lets an agent "run every script in `package.json`", SHALL except the `deploy:*` commands that reach the server: those run only on the owner's order.

#### Scenario: The rules file no longer forbids every deployment

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `### What agents may not do` no longer lists a production deployment as forbidden without condition
- **AND** `### What agents may do` no longer lets an agent run every `package.json` script without exception: it names the `deploy:*` commands that reach the server as needing the owner's order
- **AND** `## Agent Operating Rules` says that an agent deploys to production only on the owner's order in that session and only by the runbook and the `deploy:*` scripts

#### Scenario: A read-only command that reaches the server needs the order

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that every `deploy:*` command that reaches the server needs the owner's order, names `deploy:preflight`, `deploy:status` and `deploy:ca` among them, and says that the owner may order one of them alone

#### Scenario: What needs no order

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that `deploy:build`, `pnpm test:deploy` and anything on the `local` transport need no order

#### Scenario: The steps of a deployment are listed

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it names what an agent may do within a deployment: build, ship, write secrets through `deploy:secrets`, take the dump, run forward migrations, start the stack, run the smoke walk

#### Scenario: One order, one deployment

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that an order covers one deployment and that a later deployment needs a new order

#### Scenario: A key update and going back are deployments

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that a key update and going back to an earlier tag each need the owner's order, like any deployment

#### Scenario: Old wording is gone

- **WHEN** the repository is searched for `non-local environment; deploy to production` after task 1.3
- **THEN** nothing is found

### Requirement: Destructive database operations stay forbidden to agents

An agent SHALL NOT run a destructive database operation in a non-local environment. The destructive operations are: drop, truncate, restoring a dump, rolling a migration back, and editing production data by hand, that is writing to the production database directly. No order SHALL change that: neither an order to deploy nor an order that names the operation lets an agent run one.

Two things are not destructive operations in this sense. That is the definition of the term, not an exception to the rule:

- applying a committed migration. A statement in a file under `db/migrations` that the migration step of `pnpm deploy:up` applies is a forward migration, whatever it holds, a `drop` or a `truncate` included (`production-deployment` "Migrations run in a one-off container before the new app starts"). Such a file reaches `db/migrations` only through a reviewed pull request on a Critical Path, and the dump precedes it; the first deployment has no dump because its database is empty. An agent SHALL NOT drop or truncate anything in production in any other way;
- using the application as a user, as the smoke walk does. It is not a direct write.

This change SHALL NOT edit the two statements of that rule. After every task of this change each SHALL read as it reads today:

- `AGENTS.md` `### What agents may not do`: the clause `run destructive database operations against any non-local environment`. Task 1.3 edits the clause `deploy to production` of the same sentence and leaves this one as it is.
- `CONTEXT.md` `## Forbidden Logic & Irreversible Operations`: the row whose rule is `No destructive database operation against any non-local environment`, whose scope is `` `drop`, `truncate`, migration rollback `` and whose reason is `user data is irreversible`.

The two statements name drop, truncate and rollback. Restoring a dump and writing to the production database directly SHALL be named, as forbidden to an agent whatever the order, in each of these three places, and each SHALL also state the definition above:

- the authorisation record ("Four decision records carry the deployment decisions");
- the paragraph on production that task 1.3 adds to `AGENTS.md` `## Agent Operating Rules`, which is not the frozen clause;
- the runbook.

The rule on deployment that task 1.3 adds ("An agent deploys to production only on the owner's order and only by the runbook and the scripts") SHALL NOT weaken either statement. No sentence that task 1.3 adds to `AGENTS.md`, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md` or `docs/engineering/enforcement-index.md` SHALL let an agent run a destructive database operation in production, and the steps that rule allows within a deployment SHALL name none.

No `deploy:*` command performs such an operation: that is `production-deployment` "Destructive database operations are not deployment steps". The runbook SHALL present the restore of a dump as a procedure the owner carries out by hand (`production-deployment` "The runbook is the one home for how to deploy") and SHALL name no step of it for an agent.

#### Scenario: The rules file's clause reads as before

- **WHEN** `### What agents may not do` in `AGENTS.md` is read after task 1.3
- **THEN** it holds the clause `run destructive database operations against any non-local environment`, word for word
- **AND** nothing is appended to the clause: it carries no condition and no exception, and it names no order

#### Scenario: The invariant row reads as before

- **WHEN** `## Forbidden Logic & Irreversible Operations` in `CONTEXT.md` is read after task 1.3
- **THEN** one row has the rule `No destructive database operation against any non-local environment`, the scope `` `drop`, `truncate`, migration rollback `` and the reason `user data is irreversible`
- **AND** the three cells hold the words they held before this change; only the padding of the table may differ

#### Scenario: The deployment rule adds no exception

- **WHEN** the sentences that task 1.3 added to `AGENTS.md`, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md` and `docs/engineering/enforcement-index.md` are read
- **THEN** none lets an agent drop, truncate, restore a dump, roll a migration back or edit production data by hand in production, with or without an order
- **AND** the only drop or truncate any of them describes is a statement of a committed migration that `pnpm deploy:up` applies, which they call a forward migration
- **AND** the steps `AGENTS.md` names for an agent within a deployment hold none of those operations

#### Scenario: Restore and direct writes are named where the rule is added

- **WHEN** the authorisation record and the paragraph on production in `## Agent Operating Rules` of `AGENTS.md` are read after task 1.3
- **THEN** each says that an agent never restores a dump and never writes to the production database directly, whatever the order
- **AND** `AGENTS.md` says it in the paragraph task 1.3 added, and the clause `run destructive database operations against any non-local environment` is unchanged

#### Scenario: A committed migration is defined as a forward migration

- **WHEN** the authorisation record, the paragraph on production in `## Agent Operating Rules` of `AGENTS.md` and the runbook are read
- **THEN** each says that a committed migration under `db/migrations`, applied by `pnpm deploy:up` after the dump, is a forward migration whatever statement it holds
- **AND** each says that an agent drops or truncates nothing in production in any other way

#### Scenario: Using the application is not a direct write

- **WHEN** the authorisation record is read
- **THEN** it says that using the application as a user, as the smoke walk does, is not a direct write to the production database

#### Scenario: The restore is the owner's, by hand

- **WHEN** the runbook's section on restoring a dump (`production-deployment` "The runbook is the one home for how to deploy") is read
- **THEN** it addresses the owner, who carries the restore out by hand, and names no step for an agent

### Requirement: The production secrets file is written only through `pnpm deploy:secrets` and never read by an agent

An agent SHALL write the production secrets file (`production-deployment` "One secrets file on the server holds the production environment") only through `pnpm deploy:secrets`, whose behaviour `production-deployment` defines. An agent SHALL NOT read or print the file or any value in it. Under the rule of "An agent deploys to production only on the owner's order and only by the runbook and the scripts", an agent SHALL be allowed to create the file and to update a key when needed; a key update is ordered like a deployment.

A value of the file SHALL NOT pass through the agent's session. An agent SHALL NOT write a value into a command, SHALL NOT ask the owner for one in the conversation, and SHALL NOT print or expand an environment variable that holds one. The owner's values reach `pnpm deploy:secrets set` in the two ways that `production-deployment` "deploy:secrets set sends one value on standard input" defines: the owner's export, as `DEPLOY_SECRET_<KEY>`, before the session starts, or the owner's own terminal, after `pnpm deploy:secrets init` has created the file.

The owner's copy of `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server is made by the owner, by hand. An agent SHALL NOT make it.

The secrets rules of `AGENTS.md` and of `docs/engineering/agent-operating-rules.md` SHALL state this beside the rule for `.env*` files, which stays as it is.

#### Scenario: The rules file's secrets line covers the production file

- **WHEN** the `Secrets:` line under `### Protocols kept in full elsewhere` in `AGENTS.md` is read after task 1.3
- **THEN** it still says never to read, cat or print `.env*` files and that `.env.example` is the only secrets-adjacent file agents open
- **AND** it says that the production secrets file is written only through `pnpm deploy:secrets` and is never read or printed by an agent

#### Scenario: The secrets protocol covers the production file

- **WHEN** `## Secrets handling` in `docs/engineering/agent-operating-rules.md` is read after task 1.3
- **THEN** it keeps its two existing rules for `.env*` files
- **AND** it says that an agent writes the production secrets file only through `pnpm deploy:secrets`, may update a key when needed under the deployment rule, and never reads or prints the file's values
- **AND** it says that an agent never writes a value into a command, never asks for one in the conversation and never prints or expands a variable that holds one, and names the two ways in which the owner's values reach `pnpm deploy:secrets set`

#### Scenario: The copy of the encryption secret is the owner's

- **WHEN** the runbook's passage on keeping a copy of `PROVIDER_KEY_ENCRYPTION_SECRET` is read
- **THEN** it addresses the owner, who reads the file on the server by hand, and names no step for an agent

### Requirement: An agent opens no shell on the server beyond the scripts and changes nothing outside the deployment directory

An agent SHALL NOT open an interactive shell on the production server for anything the `deploy:*` scripts do not cover.

On the server an agent SHALL change only the deployment directory that the target file names (`production-deployment` "The target file names the server and holds no secret") and what Docker keeps for this Compose project: its images, containers, volumes and network. It SHALL change nothing else there.

When a `deploy:*` command fails against the server, the agent SHALL stop. It SHALL run `pnpm deploy:status`, report that output and the failed command's line to the owner, and run nothing else against the server until the owner says how to go on. No script reads the server's logs: reading them, and any other diagnosis on the server, is the owner's, by hand, from the runbook (`production-deployment` "The runbook is the one home for how to deploy").

`AGENTS.md` `## Agent Operating Rules` SHALL state the two prohibitions and the rule for a failed command.

#### Scenario: The rules file states both prohibitions

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `## Agent Operating Rules` says that an agent never opens an interactive shell on the production server for anything the scripts do not cover
- **AND** it says that on the server an agent changes only the deployment directory and this Compose project's images, containers, volumes and network

#### Scenario: The rules file states what follows a failed command

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `## Agent Operating Rules` says that after a failed `deploy:*` command against the server the agent runs `pnpm deploy:status`, reports and waits for the owner
- **AND** it says that reading the server's logs is the owner's, by hand, from the runbook

### Requirement: Every place that states the production rule states the same rule

After task 1.3 each of the following SHALL state the rule of the four requirements above, or the part of it named here, and none SHALL state the old rule:

- `AGENTS.md` `### Environment`: where production's secrets come from. It SHALL name the secrets file on the server, written through `pnpm deploy:secrets`, and SHALL NOT name deployment platform settings.
- `AGENTS.md` `### Protocols kept in full elsewhere`: the summary of the environment tiers. It SHALL NOT say `prod none`; it SHALL say that production is a deployment on the owner's order.
- `CONTEXT.md` `## Forbidden Logic & Irreversible Operations`: the row that today reads `No production deploy, force-push, or --no-verify by an agent`. It SHALL keep forbidding force-push and `--no-verify`, and SHALL forbid a production deployment except on the owner's order in the session, by the runbook and the `deploy:*` scripts.
- `constraints.yaml` `environments`: `prod` SHALL be `"owner-ordered deployment via pnpm deploy:* and the runbook; no other access"`. `enforced_by` SHALL name the owner's order, the deploy scripts and `AGENTS.md`, and SHALL NOT name credential scoping. `local` and `staging` SHALL be unchanged.
- `docs/engineering/agent-operating-rules.md` `## Environment tiers`: the `Prod` row. It SHALL NOT say `Nothing — no access` and SHALL say what an agent may do in production, as the first four requirements state it, or link to the place in `AGENTS.md` that does. The `Local` and `Staging` rows SHALL be unchanged.
- `docs/engineering/enforcement-index.md` `## Rule table`: one new row for the production deployment rule, at level `review-only`. It SHALL name where the rule lives and SHALL say that no machine check enforces it.

`pnpm test:guardrails`, `pnpm docs:check` and `pnpm anti-drift` SHALL pass with these edits.

#### Scenario: Production's secrets no longer come from platform settings

- **WHEN** the repository is searched for `Secrets are loaded from deployment platform settings` after task 1.3
- **THEN** nothing is found
- **AND** `### Environment` in `AGENTS.md` names the production secrets file and `pnpm deploy:secrets`

#### Scenario: The tier summary no longer says none

- **WHEN** the repository is searched for `prod none` after task 1.3
- **THEN** nothing is found

#### Scenario: The invariant row is rewritten

- **WHEN** the repository is searched for `No production deploy, force-push` after task 1.3
- **THEN** nothing is found
- **AND** one row of `## Forbidden Logic & Irreversible Operations` in `CONTEXT.md` forbids force-push and `--no-verify` by an agent, and forbids a production deployment except on the owner's order in the session, by the runbook and the `deploy:*` scripts

#### Scenario: The production tier of the gate file

- **WHEN** `environments` in `constraints.yaml` is read after task 1.3
- **THEN** `prod` is `"owner-ordered deployment via pnpm deploy:* and the runbook; no other access"`
- **AND** `enforced_by` names the owner's order, the deploy scripts and `AGENTS.md`, and does not contain `credential scoping`
- **AND** `local` is `"full"` and `staging` is `"deploy-via-ci, read-logs"`

#### Scenario: The gate file still passes its self-test

- **WHEN** `pnpm test:guardrails` runs on the branch of task 1.3
- **THEN** it exits 0

#### Scenario: The tiers table is rewritten

- **WHEN** the repository is searched for `Nothing — no access` and for `environments.prod: none` after task 1.3
- **THEN** nothing is found
- **AND** the `Prod` row of `## Environment tiers` in `docs/engineering/agent-operating-rules.md` names the owner's order, the runbook and the `deploy:*` scripts

#### Scenario: The enforcement index has a row for the rule

- **WHEN** `## Rule table` in `docs/engineering/enforcement-index.md` is read after task 1.3
- **THEN** exactly one row names the production deployment rule, and its level is `review-only`

#### Scenario: The docs gates pass

- **WHEN** `pnpm docs:check` and `pnpm anti-drift` run on the branch of task 1.3
- **THEN** both exit 0

### Requirement: The rules file fits its write guard with room to grow

Task 1.2 SHALL bring `AGENTS.md` to no line over 307 bytes and at most 27 000 bytes in all, before any other task of this change edits that file. `m6-ui-foundation` issues #662 and #704, which edit the same file, SHALL wait for task 1.2 as well. Neither issue names that dependency today, so task 1.2 SHALL record it: the issue of task 1.2 SHALL be a blocked-by dependency of #662 and of #704, and the body of each SHALL say that it waits for the slimming. The dependency is recorded when this change's issues are created; task 1.2 SHALL check both issues and add what is missing before its pull request merges.

After every later task of this change that edits the file, it SHALL have no line over 307 bytes and SHALL be at most 32 768 bytes, the limits of `.claude/hooks/instruction-guard/instruction-guard.sh`.

#### Scenario: The guard's check passes after the slimming

- **WHEN** `bash .claude/hooks/instruction-guard/instruction-guard.sh check` runs at the repository root on the branch of task 1.2
- **THEN** it exits 0 and its last line reports `0 over the limits (32768 bytes per file, 307 bytes per line)`

#### Scenario: The file is at most 27 000 bytes after the slimming

- **WHEN** the byte size of `AGENTS.md` is taken on the branch of task 1.2
- **THEN** it is at most 27 000, and its longest line is at most 307 bytes

#### Scenario: The guard's check passes after every later edit

- **WHEN** a later task of this change has edited `AGENTS.md` and `bash .claude/hooks/instruction-guard/instruction-guard.sh check` runs at the repository root on its branch
- **THEN** it exits 0

#### Scenario: The earlier issues are blocked on the slimming

- **WHEN** the pull request of task 1.2 is ready to merge
- **THEN** #662 and #704 each list the issue of task 1.2 as a blocked-by dependency, and the body of each names it

#### Scenario: No task edits the file before the slimming has merged

- **WHEN** the pull request of any task of this change other than 1.2, or of `m6-ui-foundation` issue #662 or #704, changes `AGENTS.md`
- **THEN** the merge commit of task 1.2 is an ancestor of that pull request's branch

### Requirement: The slimming drops no rule and no command

The slimming of task 1.2 SHALL relocate before it condenses and SHALL move text intact into documents that `AGENTS.md` links. Every rule and every command that `AGENTS.md` states before task 1.2 SHALL be stated after it, in `AGENTS.md` or in a document that `AGENTS.md` links. The slimming SHALL change no rule.

#### Scenario: Every command survives

- **WHEN** each `pnpm` command named in `AGENTS.md` before task 1.2 is looked for after it
- **THEN** it is found in `AGENTS.md` or in a document that `AGENTS.md` links

#### Scenario: Every rule survives

- **WHEN** each rule stated in `AGENTS.md` before task 1.2 is looked for after it
- **THEN** it is found, with the same meaning, in `AGENTS.md` or in a document that `AGENTS.md` links

#### Scenario: Relocated text is reachable

- **WHEN** a passage was moved out of `AGENTS.md` by task 1.2
- **THEN** `AGENTS.md` links the document that now holds it, and `pnpm docs:check` exits 0

#### Scenario: The gates that read the file still pass

- **WHEN** `pnpm anti-drift` and `pnpm test:guardrails` run on the branch of task 1.2
- **THEN** both exit 0

### Requirement: The owner accepts every edit to the rules file before the merge

Every pull request of this change that edits `AGENTS.md` SHALL be merged only after the owner has accepted that edit. The acceptance SHALL be recorded in that pull request before the merge.

#### Scenario: An edit without the owner's acceptance is not merged

- **WHEN** a pull request of this change edits `AGENTS.md` and the owner has not accepted the edit
- **THEN** the pull request is not merged

#### Scenario: The acceptance is on record

- **WHEN** a merged pull request of this change that edited `AGENTS.md` is read
- **THEN** the owner's acceptance of its edits to that file is recorded in that pull request, dated before the merge

### Requirement: Four decision records carry the deployment decisions

This change SHALL add four decision records, each with the next free id at the time it is written:

1. **Intranet deployment.** It SHALL record the topology, the image, building on the development machine, HTTPS, the database roles with the dump before migration, the secrets file and the deploy scripts (design D1–D7). It SHALL state that it amends TECH §2, which no longer names Vercel, and PRD §8, whose M6 acceptance is an intranet release and not a public launch.
2. **Agent deployment authorisation and production secrets.** It SHALL record the rule of the first four requirements of this capability, the definition of a forward migration among it, and SHALL name restoring a dump and writing to the production database directly as forbidden ("Destructive database operations stay forbidden to agents"). It SHALL state that it amends no earlier decision record, that the old rule lived in `AGENTS.md`, `CONTEXT.md` and `constraints.yaml`, which it now governs, and that decision 0001 is unchanged.
3. **SSRF protection is not built.** See "The SSRF record states the residual risk and has no revive condition".
4. **Login throttling, CI deployment, scheduled backups and metrics are not built.** See "The not-built record gives each item its revive condition".

Each record SHALL state what it supersedes or amends. Each SHALL pass `pnpm decisions:check`.

#### Scenario: Four records are proposed

- **WHEN** `decisions/proposed/` is listed after task 1.1
- **THEN** it holds four records whose subjects are the four above, with `status: proposed` and four distinct ids higher than every id that existed before

#### Scenario: The deployment record amends two documents

- **WHEN** the intranet deployment record is read
- **THEN** it says that it amends TECH §2, which no longer names Vercel, and PRD §8, whose M6 acceptance is an intranet release

#### Scenario: The authorisation record amends no record

- **WHEN** the authorisation record is read
- **THEN** it says that it amends no earlier decision record and that decision 0001 is unchanged
- **AND** it names `AGENTS.md`, `CONTEXT.md` and `constraints.yaml` as the places that held the old rule

#### Scenario: Decision 0001 is untouched

- **WHEN** the diff of this change over `decisions/implemented/process/0001-l4-profile-and-agent-review-governance.md` is taken
- **THEN** it is empty

#### Scenario: The records pass the gate

- **WHEN** `pnpm decisions:check` runs after task 1.1
- **THEN** it exits 0

### Requirement: The SSRF record states the residual risk and has no revive condition

The SSRF record SHALL supersede the deployment precondition of decisions 0044, 0046 and 0053 as far as that precondition names SSRF protection, and no further.

It SHALL state the residual risk in full: any signed-in user can make the server send requests to any address the server can reach, including other intranet services. It SHALL state that the owner accepts this because every user is a colleague on that network. It SHALL carry no revive condition, SHALL say that this is the owner's decision, and SHALL say that an internet-facing deployment would expose the risk to outsiders.

It SHALL state what stays:

- the response byte bound of decision 0046, which is built;
- the provider-side spending cap of decision 0053, a deployment precondition when the platform key belongs to a metered provider.

It SHALL record the outcome of the first-deployment review that decision 0053 asked for: in-app spend control stays not built, because production's platform AI is an intranet endpoint without metered billing; revive when the platform key is a metered key and its cap proves insufficient.

#### Scenario: The residual risk is stated in full

- **WHEN** the SSRF record is read
- **THEN** it says that any signed-in user can make the server send requests to any address the server can reach, including other intranet services
- **AND** it says that the owner accepts the risk because every user is a colleague on that network

#### Scenario: No revive condition

- **WHEN** the SSRF record is read
- **THEN** it gives no condition under which SSRF protection is built, says that this is the owner's decision, and says that an internet-facing deployment would expose the risk to outsiders

#### Scenario: Only the SSRF part of the precondition is superseded

- **WHEN** the SSRF record is read
- **THEN** it names decisions 0044, 0046 and 0053 as superseded only as far as their deployment precondition names SSRF protection
- **AND** it says that the byte bound of decision 0046 stays and that the spending cap of decision 0053 stays a deployment precondition for a platform key of a metered provider

#### Scenario: The first-deployment review of decision 0053 has an outcome

- **WHEN** the SSRF record is read
- **THEN** it says that this change is the first-deployment review decision 0053 asked for, that in-app spend control stays not built, and that it revives when the platform key is a metered key and its cap proves insufficient

### Requirement: The not-built record gives each item its revive condition

The fourth record SHALL state that these are not built, each with its revive condition:

| Not built                                                       | Revive when                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Login throttling                                                | the app is reachable from the internet                                                          |
| CI deployment: a deploy-on-merge pipeline, an image build in CI | manual deployments become a burden, or a deployment is blocked by a build that rotted unnoticed |
| Scheduled or off-site backups                                   | after a data incident, or when the data is worth it                                             |
| Metrics                                                         | the intranet deployment has a problem its logs cannot explain                                   |

It SHALL state that it amends decision 0023 only where that record defers login throttling to "before the first public deployment". The other lines of decision 0023 that name the first deployment (OAuth, changing a password, the first-admin flow) are not this record's: `m6-export-and-history`'s accounts record closes them.

It SHALL restate the metrics deferral: the deployment target that the deferral waited for now exists, and metrics are still not built. It SHALL say that this default was not part of the owner's grill of 2026-12-11 and that the owner rules on it when accepting the record.

#### Scenario: Each item has its revive condition

- **WHEN** the fourth record is read
- **THEN** it lists login throttling, CI deployment, scheduled backups and metrics as not built, each with the revive condition of the table above

#### Scenario: Decision 0023 is amended for login throttling only

- **WHEN** the fourth record is read
- **THEN** it names decision 0023 as amended in its deferral of login throttling and in nothing else, and the revive condition it gives for login throttling is the one of the table above and not "before the first public deployment"

#### Scenario: The metrics deferral is a default for the owner

- **WHEN** the fourth record is read while it is proposed
- **THEN** it says that metrics stay not built although a deployment target now exists
- **AND** it says that this is a default the owner rules on when accepting the record

### Requirement: The records are proposed first and implemented by the closing task

Task 1.1 SHALL add the four records under `decisions/proposed/`. The owner SHALL accept them, the metrics default included, in the pull request that adds them; task 1.4b SHALL follow what the owner ruled there ("The metrics deferral no longer waits for a deployment target").

Task 5.4 SHALL move the records to `decisions/implemented/` with `status: implemented`, after the owner's acceptance of the first deployment (`release-regression` "The owner accepts the first deployment"). No other task SHALL move them.

Task 5.4, and no earlier task, SHALL add to each of decisions 0023, 0044, 0046 and 0053 an amendment note that links the record amending or superseding it. The note of decision 0023 SHALL concern its deferral of login throttling only. The existing text of the four records SHALL NOT be rewritten or deleted.

#### Scenario: The owner's acceptance of the records is on record

- **WHEN** the merged pull request of task 1.1 is read
- **THEN** it records the owner's acceptance of the four records and the owner's ruling on the metrics default, dated before the merge of task 1.4b

#### Scenario: The records stay proposed until the acceptance

- **WHEN** `decisions/` is listed after any task of this change before 5.4
- **THEN** the four records are under `decisions/proposed/` and none is under `decisions/implemented/`

#### Scenario: No amendment note before the closing task

- **WHEN** the diff of this change over the records of decisions 0023, 0044, 0046 and 0053 is taken after any task before 5.4
- **THEN** it is empty

#### Scenario: The closing task implements them

- **WHEN** `decisions/` is listed after task 5.4
- **THEN** the four records are under `decisions/implemented/` with `status: implemented`, `decisions/proposed/` holds none of them, and `pnpm decisions:check` exits 0

#### Scenario: An amended record gains a note and loses nothing

- **WHEN** the diff of this change over the records of decisions 0023, 0044, 0046 and 0053 is taken after task 5.4
- **THEN** each diff only adds lines, and the added lines link the record of this change that amends or supersedes it

#### Scenario: The old wording survives in the amended records

- **WHEN** decision 0044 is read after this change
- **THEN** it still holds the sentence `SSRF protection for user base URLs and daily quota are hard prerequisites of the first deployment.`, followed later by the note that links the SSRF record

### Requirement: No document states SSRF protection as a deployment precondition

After task 1.4a no document outside `decisions/` and `openspec/` SHALL state that SSRF protection for user base URLs is required, planned or a precondition of a deployment, and none SHALL describe MindSprout as local-only.

- `CONTEXT.md` `## Core Invariants`: the invariant that begins `SSRF protection for user-supplied provider base URLs is required before the first deployment` SHALL be removed or rewritten so that it states no SSRF precondition and no local-only stage. The invariant on bounded responses SHALL keep its bounds, 8 MiB for a 2xx generation response and 64 KiB for non-2xx generation and connection-probe responses, with the overflow behaviour, and SHALL NOT call the bound a first-deployment prerequisite alongside SSRF protection.
- TECH §8: the sentence that begins `本地-only 阶段` SHALL be removed or rewritten in the same way. The sentence on the response bound SHALL keep its bounds and behaviour and SHALL NOT end with the precondition clause that names `SSRF 防护`.
- README `## Known Limitations`: the entry `仅限本地使用` SHALL be gone, and the entry `自定义提供方` SHALL NOT carry `（仅限本地使用期间）`. That entry SHALL keep saying that the base URL is not restricted: `Base URL 不限制目标主机，内网和本机地址都能填`.

#### Scenario: The SSRF invariant is gone

- **WHEN** the repository is searched for `SSRF protection for user-supplied provider base URLs is required` and for `a hosted deployment must not expose unrestricted server-side requests` after task 1.4a
- **THEN** nothing is found

#### Scenario: The byte bound stays in the invariants

- **WHEN** `## Core Invariants` in `CONTEXT.md` is read after task 1.4a
- **THEN** one invariant still says that each 2xx generation response is limited to 8 MiB, that non-2xx generation and connection-probe responses retain 64 KiB, and that overflow cancels the source body and fails closed without platform fallback
- **AND** the phrase `first-deployment prerequisite alongside SSRF protection` is not in the file

#### Scenario: TECH no longer makes SSRF a precondition

- **WHEN** the repository is searched for `首次部署前必须加入 SSRF 防护` and for `该响应上限与 SSRF 防护` after task 1.4a
- **THEN** nothing is found
- **AND** TECH §8 still states the 8 MiB and 64 KiB bounds of a user-configured provider's responses

#### Scenario: README no longer says local-only

- **WHEN** the repository is searched for `仅限本地使用`, for `只支持本地运行` and for `任何部署之前必须先有` after task 1.4a
- **THEN** nothing is found

#### Scenario: README keeps that the base URL is not restricted

- **WHEN** the entry `自定义提供方` of `## Known Limitations` in README is read after task 1.4a
- **THEN** it still holds `Base URL 不限制目标主机，内网和本机地址都能填`

### Requirement: The spending cap stays a precondition for a metered platform key

The provider-side spending cap on the platform key SHALL stay a deployment precondition when the platform key belongs to a metered provider. Task 1.4a SHALL NOT remove that precondition from a document that states it. After task 1.4a no document outside `decisions/` and `openspec/` SHALL state the cap as required unconditionally; each of these SHALL say that it applies to a platform key of a metered provider:

- `CONTEXT.md` `## Core Invariants`;
- TECH §8, the sentence on platform spend, which today reads `首次部署前必须在提供方控制台为平台 Key 设置消费上限`;
- TECH §8, every other sentence that task 1.4a edits and that names the cap.

Which case applies to a deployment is asked in the runbook's preconditions (`production-deployment` "The runbook is the one home for how to deploy") and in the owner's checklist (`release-regression` "The first deployment waits for the owner's preconditions and order").

#### Scenario: The cap survives the edit of the invariants

- **WHEN** `## Core Invariants` in `CONTEXT.md` is read after task 1.4a
- **THEN** it names the provider-side spending cap as a deployment precondition for a platform key of a metered provider, with decision 0053

#### Scenario: The platform-spend sentence of TECH is conditional

- **WHEN** the sentence on platform spend in TECH §8 is read after task 1.4a
- **THEN** it says that the cap is set before a deployment when the platform key belongs to a metered provider, with decision 0053

#### Scenario: The cap survives the edit of TECH

- **WHEN** TECH §8 is read after task 1.4a
- **THEN** it still states the spending cap on the platform key as a deployment precondition, with decision 0053
- **AND** every sentence that task 1.4a edited and that names the cap says that it applies to a platform key of a metered provider

### Requirement: No document defers login throttling to a first public deployment

After task 1.4a TECH SHALL state that login throttling is not built, in both places that today defer it, and SHALL NOT defer it to a first public deployment. README's entry `**登录限流**：登录与注册没有频率限制或锁定策略。` SHALL stay.

#### Scenario: The two deferrals are gone

- **WHEN** the repository is searched for `Login throttling is deferred until the first public deployment` and for `登录限流推迟到首次公网部署前` after task 1.4a
- **THEN** nothing is found
- **AND** TECH says in both places that login throttling is not built

#### Scenario: README keeps its entry

- **WHEN** `## Known Limitations` in README is read after task 1.4a
- **THEN** it holds the line `- **登录限流**：登录与注册没有频率限制或锁定策略。` unchanged

### Requirement: No document names Vercel as the deployment

After task 1.4a TECH §2 and README's stack table SHALL name the intranet deployment and SHALL NOT name Vercel or a hosted Postgres as the deployment, and neither document SHALL say that a deployed service cannot reach a user's Ollama:

- TECH §2, the `部署` row: one Docker Compose project of the app, Postgres 16 and Caddy on one intranet server.
- TECH §2, the `框架` row: its reason SHALL NOT name a Vercel deployment.
- README, the `部署` row of the stack table: the intranet deployment.
- TECH §5.3, the Ollama sentence: it SHALL NOT say that a deployed service cannot connect to a user's Ollama.
- README `## Known Limitations`, the entry `自定义提供方`: it SHALL NOT say `部署后的服务不会连接用户本机的 Ollama`.

Mentions of Vercel that are not about the deployment (the AI SDK, `@vercel/otel`) SHALL be unchanged.

#### Scenario: Vercel is not the deployment in TECH

- **WHEN** the repository is searched for `Vercel 零配置部署` and for `Vercel + 托管 Postgres` after task 1.4a
- **THEN** nothing is found
- **AND** the `部署` row of TECH §2 names Docker Compose, Postgres 16 and Caddy

#### Scenario: Vercel is not the deployment in README

- **WHEN** the stack table of README is read after task 1.4a
- **THEN** its `部署` row does not contain `Vercel`

#### Scenario: The Ollama sentences are rewritten

- **WHEN** the repository is searched for `线上部署不支持连接用户的本地 Ollama` and for `部署后的服务不会连接用户本机的 Ollama` after task 1.4a
- **THEN** nothing is found

#### Scenario: Other mentions of Vercel stay

- **WHEN** TECH is read after task 1.4a
- **THEN** its `AI` row of §2 still names `Vercel AI SDK`

### Requirement: The metrics deferral no longer waits for a deployment target

The metrics deferral is stated in three places. After task 1.4b the two that record it SHALL say that metrics are not built and SHALL give the revive condition of "The not-built record gives each item its revive condition":

- `AGENTS.md` `## Observability`, the `Metrics` entry;
- `constraints.yaml` `downgrades`, the `metrics_collection` entry, in both `chosen` and `reason`. The entry SHALL stay a recorded downgrade with `profile_default: "required"`.

The third is the comment above `register` in `src/instrumentation.ts`, which today wraps the statement over two lines: `Metrics are deferred until a`, then `deployment target exists (constraints.yaml).` After task 1.4b it SHALL say in short what the other two say, which under the default is that metrics are not built, and SHALL name `constraints.yaml` as the home of the downgrade; it need not repeat the revive condition, which is there. Under `src/`, task 1.4b SHALL change the lines of that comment and no other line, and no other task of this change SHALL change a file under `src/`.

None of the three SHALL say that metrics wait for a deployment target or that a deployment target does not exist, and none SHALL contain the phrase `deployment target exists`. The search is for that phrase because it is on one line of each old statement, the second line of the comment included.

This is the default of the fourth record. If the owner rules otherwise when accepting that record ("The records are proposed first and implemented by the closing task"), the two that record the deferral SHALL state the owner's ruling in place of the default, and the comment SHALL agree with that ruling and SHALL NOT state the default.

#### Scenario: The old deferral is gone

- **WHEN** the repository is searched for `deployment target exists` after task 1.4b
- **THEN** nothing is found: not in `AGENTS.md`, not in `constraints.yaml` and not in `src/instrumentation.ts`

#### Scenario: The comment is rewritten and no code changes

- **WHEN** the pull request of task 1.4b is read
- **THEN** under `src/` it changes only comment lines above `register` in `src/instrumentation.ts`
- **AND** that comment names `constraints.yaml` and, under the default, says that metrics are not built

#### Scenario: The downgrade is still recorded

- **WHEN** `downgrades` in `constraints.yaml` is read after task 1.4b
- **THEN** it holds an entry with `control: metrics_collection` and `profile_default: "required"`, whose `chosen` says that metrics are not built and whose `reason` gives the revive condition

#### Scenario: The owner rules otherwise

- **WHEN** the owner has ruled on the fourth record that metrics are built, or that they revive on another condition
- **THEN** the `Metrics` entry of `AGENTS.md` and the `metrics_collection` entry of `constraints.yaml` state that ruling, and neither states the default
- **AND** the comment of `src/instrumentation.ts` agrees with that ruling and does not state the default

#### Scenario: The gates pass

- **WHEN** `pnpm test:guardrails`, `pnpm docs:check`, `pnpm anti-drift` and `pnpm lint` run on the branch of task 1.4b
- **THEN** each exits 0

### Requirement: PRD and README state the intranet release as M6 only after the owner's acceptance

Task 5.4 SHALL edit PRD §8 so that the acceptance of M6 is the intranet release, and SHALL tick README's M6 line. Both edits SHALL be made after the owner's acceptance of the first deployment (`release-regression` "The owner accepts the first deployment") and by no earlier task of this change.

The M6 row of the table in PRD §8 has two owners. Its 目标 cell, the milestone wording, belongs to `m6-export-and-history` issue #754 (that change's task 10.2), which lands before task 5.4 (`release-regression` "The change archives last"). Task 5.4 SHALL edit the row's 验收 cell and SHALL leave its 目标 cell as it finds it.

#### Scenario: The M6 acceptance is the intranet release

- **WHEN** the M6 row of the table in PRD §8 is read after task 5.4
- **THEN** its 验收 cell names the intranet release and is no longer `可对外发布`

#### Scenario: The 目标 cell is left as the earlier change wrote it

- **WHEN** the diff of task 5.4 over PRD §8 is taken
- **THEN** it changes the 验收 cell of the M6 row and no other cell of the table: the 目标 cell reads as #754 left it

#### Scenario: README ticks M6

- **WHEN** `## 路线图` in README is read after task 5.4
- **THEN** the M6 line begins `- [x] M6`

#### Scenario: Neither is edited before the acceptance

- **WHEN** the diff of any task of this change before 5.4 is taken over the M6 row of PRD §8 and over README's roadmap
- **THEN** it is empty: no task of this change before 5.4 changes that row or that line

#### Scenario: The docs gate passes

- **WHEN** `pnpm docs:check` runs on the branch of task 5.4
- **THEN** it exits 0
