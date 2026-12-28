# deployment-authorisation Specification

## Purpose

State what an agent may and may not do on a server, in production and on the acceptance server; keep every document and file that states those rules saying the same thing; keep `AGENTS.md` within its write guard while the rules are added; and record the preconditions that are not built.

In this capability:

- Production is the intranet server. The acceptance server is the owner's server that agents of the development machine deploy to. A server is either of them. The agent on site is the agent that works on the production server, with the bundle and the operator's document and nothing else.
- A bundle command is a subcommand of the bundle's `deploy` command and runs on a server; `up` means `./deploy up`. A wrapper is a `pnpm deploy:*` command of the development machine that runs a bundle command on its target. Both are defined by `production-deployment`. A deployment is one tag brought to a server by the bundle commands.
- The operator's document is `docs/engineering/deployment-operator.md`, which travels in the bundle as `DEPLOY.md`. The runbook is `docs/engineering/deployment.md`, for the development machine.
- A secret key and a plain setting are the two kinds of key of the secrets file, as `production-deployment` defines them.
- The records are the four decision records of "Four decision records carry the deployment decisions". The deployment record is the first, the authorisation record the second, the SSRF record the third and the not-built record the fourth.
- "Searched" means a search of the tracked files outside `decisions/` and `openspec/` for the exact phrase quoted.
- The task numbers are those of this change's `tasks.md`. "The task that writes the two documents" is the task that writes the operator's document and the runbook. The Epic is the Epic of this change.
- TECH is `docs/TECH.md`, PRD is `docs/PRD.md` and README is `README.md`. A section of `AGENTS.md` named here means that section where task 1.2 left it: in `AGENTS.md`, or in a document it links.

## Requirements

### Requirement: An agent deploys to production only on the owner's order and only by the operator's document and the bundle's commands

An agent SHALL deploy to production only when the owner orders it in that session, and only by the operator's document and the bundle commands. That agent is the agent on site. An agent that works from the development machine has no access to production and SHALL do nothing there.

Every bundle command run on the production server SHALL need the owner's order, the read-only ones included: `preflight`, `status` and `ca`. The owner may order one of them alone.

An order SHALL cover one deployment. A later deployment SHALL need a new order. A key update, that is `secrets set` and the `up` that applies it, SHALL be a deployment in this sense, and so SHALL going back to an earlier tag.

That the agent on site works under this rule is a default the owner rules on ("The owner rules on the defaults of the records and a different ruling is followed").

`AGENTS.md` `## Agent Operating Rules` SHALL state the first three paragraphs. Its `### What agents may not do` SHALL NOT forbid a production deployment outright. The agent on site does not have `AGENTS.md`: the operator's document states the rule for it ("Every place that states the rules for a server states the same rules").

#### Scenario: The rules file no longer forbids every deployment

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `### What agents may not do` no longer lists a production deployment as forbidden without condition
- **AND** under the default, `## Agent Operating Rules` says that an agent deploys to production only on the owner's order in that session and only by the operator's document and the bundle's commands

#### Scenario: Production is deployed by the agent on site

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that the agent that deploys to production is the one on site
- **AND** it says that an agent that works from the development machine has no access to production and does nothing there

#### Scenario: A read-only command on the production server needs the order

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** under the default it says that every bundle command run on the production server needs the owner's order, names `preflight`, `status` and `ca` among them, and says that the owner may order one of them alone

#### Scenario: One order, one deployment

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** under the default it says that an order covers one deployment and that a later deployment needs a new order

#### Scenario: A key update and going back are deployments

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** under the default it says that in production a key update and going back to an earlier tag each need the owner's order, like any deployment

#### Scenario: Old wording is gone

- **WHEN** the repository is searched for `non-local environment; deploy to production` after task 1.3
- **THEN** nothing is found

### Requirement: Agents deploy to the acceptance server under the owner's standing authorisation until this change is archived

The owner gave a standing authorisation on 2026-12-12. Under it an agent SHALL be allowed to deploy to the acceptance server by the runbook and the `pnpm deploy:*` commands without an order for each deployment. The authorisation SHALL cover key updates, going back to an earlier tag and the read-only commands.

An agent of the development machine SHALL run a bundle command on the acceptance server only through its wrapper. The bundle commands are not commands of the repository's workflow, and the wrappers are `package.json` scripts (`production-deployment` "The deployment commands are in the rules file and its mirror").

The authorisation SHALL take effect when two things hold:

- the authorisation record is accepted, the rules are rewritten and the old preconditions are removed: the pull requests of tasks 1.1, 1.3, 1.4a and 1.4b have merged;
- the owner's preconditions are ticked (`release-regression` "The acceptance deployment waits for the owner's preconditions").

Before that no `pnpm deploy:*` command SHALL reach the acceptance server, the read-only ones included. From then on the authorisation allows a deployment there.

What the acceptance deployment waits for beyond that, how a deployment made before it is accepted, and the evidence that nothing reached the acceptance server earlier, are `release-regression` "The acceptance deployment waits for the owner's preconditions".

The authorisation SHALL end when this change is archived. From the archive on, a deployment to the acceptance server SHALL need the owner's order as production does: given in that session, for one deployment, with key updates, going back and the read-only commands included. The end is a default the owner rules on ("The owner rules on the defaults of the records and a different ruling is followed").

Every statement of the authorisation SHALL name its end, so that the statement stays true after the archive. The archive SHALL need no edit of them.

The authorisation SHALL NOT cover:

- spending the platform key. An agent SHALL make no AI request on the acceptance server; the acceptance walk makes none (`release-regression` "The smoke subset is walked on the acceptance server through the tunnel");
- anything outside the deployment directory and this Compose project ("An agent opens no shell on a server beyond the commands and changes nothing outside the deployment directory");
- a `LISTEN` other than loopback, or a port of the stack published by other means ("The acceptance server's stack listens on loopback only");
- a destructive database operation ("Destructive database operations stay forbidden to agents").

`AGENTS.md` `## Agent Operating Rules` SHALL state what the authorisation covers, when it ends, what follows its end and what it does not cover. The authorisation record SHALL state the same and when the authorisation takes effect.

#### Scenario: The rules file states the standing authorisation

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that an agent may deploy to the acceptance server by the runbook and the `deploy:*` commands without an order for each deployment, under the owner's standing authorisation
- **AND** it says that key updates, going back and the read-only commands are covered

#### Scenario: The rules file states the end of the authorisation

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** under the default it says that the authorisation ends when `m6-intranet-release` is archived
- **AND** it says that from then on a deployment to the acceptance server needs the owner's order, like production

#### Scenario: The rules file states what the authorisation does not cover

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that the authorisation does not cover spending the platform key and that an agent makes no AI request on the acceptance server

#### Scenario: The record states when the authorisation takes effect

- **WHEN** the authorisation record is read
- **THEN** it says that the owner gave the standing authorisation on 2026-12-12
- **AND** it says that the authorisation takes effect when the record is accepted, the rules are rewritten, the old preconditions are removed and the owner's preconditions are ticked
- **AND** it says that before that no `pnpm deploy:*` command reaches the acceptance server, the read-only ones included

#### Scenario: The statements stay true after the archive

- **WHEN** `AGENTS.md`, `CONTEXT.md`, `constraints.yaml` and `docs/engineering/agent-operating-rules.md` are read after task 5.4
- **THEN** every statement of the standing authorisation in them names its end
- **AND** none says that an agent may deploy to the acceptance server without the owner's order after the archive
- **AND** task 5.4 changed none of those statements

### Requirement: The acceptance server's stack listens on loopback only

The stack on the acceptance server SHALL listen on the loopback address only. An agent SHALL NOT set a `LISTEN` on the acceptance server other than `loopback:<port>`, and SHALL NOT publish a port of the stack by any other means.

The rule SHALL NOT end with the standing authorisation. It holds for as long as the acceptance server runs the stack, under the authorisation and under an order alike.

The rule binds an agent whatever the commands check. That the `ssh` transport demands a loopback `LISTEN` and that `up` stops `proxy` when a port is published off loopback are `production-deployment` "up requires a loopback LISTEN over the ssh transport and stops proxy off loopback".

`AGENTS.md` `## Agent Operating Rules` and the authorisation record SHALL state the rule. The SSRF record and the not-built record rest on it and say so ("The SSRF record states the residual risk and has no revive condition", "The not-built record gives each item its revive condition"). That the runbook states the rule and its reason is `production-deployment` "The runbook covers the development machine and links to the operator's document".

#### Scenario: The rules file states the loopback rule

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that the acceptance server's stack listens on loopback only
- **AND** it says that an agent never sets another `LISTEN` there and never publishes a port of the stack by other means

#### Scenario: The rule has no end

- **WHEN** the statement of the loopback rule in `AGENTS.md` and the one in the authorisation record are read
- **THEN** neither gives the rule an end, and neither makes it depend on the standing authorisation

#### Scenario: The authorisation record states the loopback rule

- **WHEN** the authorisation record is read
- **THEN** it says that the acceptance server's stack listens on loopback only, and that an agent never sets another `LISTEN` there and never publishes a port of the stack by other means

#### Scenario: The acceptance server publishes on loopback only

- **WHEN** `pnpm deploy:status` runs against the acceptance server after a deployment of this change
- **THEN** every published address it prints is on `127.0.0.1`

### Requirement: The rules name the steps of a deployment and the commands that need no authorisation

Within a deployment an agent SHALL be allowed to ship the bundle or, on site, to create the deployment directory and unpack the bundle into it with the native commands of the operator's document, to load it, write the secrets file through the `secrets` command, take the dump, run forward migrations, start the stack and, on the acceptance server, run the acceptance walk. It takes the dump, migrates and starts the stack by running `up` (`production-deployment` "up deploys the tag of MANIFEST in eleven steps").

`pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm test:deploy` and any command on the `local` transport reach no server. They SHALL need neither an order nor the standing authorisation.

Every other `pnpm deploy:*` command on the `ssh` transport reaches the acceptance server: `pnpm deploy:ship`, `pnpm deploy:tunnel`, `pnpm deploy:preflight`, `pnpm deploy:secrets`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status` and `pnpm deploy:ca`. Each SHALL need the standing authorisation or, after its end, the owner's order.

`AGENTS.md` `## Agent Operating Rules` SHALL state the three paragraphs. Its `### What agents may do`, which today lets an agent "run every script in `package.json`", SHALL except the `deploy:*` commands that reach a server: those run only on the owner's order or under the standing authorisation.

#### Scenario: The steps of a deployment are listed

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it names what an agent may do within a deployment: ship the bundle or, on site, create the deployment directory and unpack the bundle by the operator's document, load it, write the secrets file through the `secrets` command, take the dump, run forward migrations, start the stack and, on the acceptance server, run the acceptance walk

#### Scenario: What needs no authorisation

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** it says that `deploy:build`, `deploy:bundle`, `pnpm test:deploy` and anything on the `local` transport reach no server and need neither an order nor the standing authorisation

#### Scenario: Every script is no longer allowed without exception

- **WHEN** `### What agents may do` in `AGENTS.md` is read after task 1.3
- **THEN** it no longer lets an agent run every `package.json` script without exception
- **AND** it names the `deploy:*` commands that reach a server as needing the owner's order or the standing authorisation

#### Scenario: Shipping and the tunnel reach a server

- **WHEN** `## Agent Operating Rules` in `AGENTS.md` is read after task 1.3
- **THEN** nothing in it lets an agent run `deploy:ship` or `deploy:tunnel` against the acceptance server without the standing authorisation or the owner's order

### Requirement: Destructive database operations stay forbidden to agents

An agent SHALL NOT run a destructive database operation in a non-local environment: not in production and not on the acceptance server. The destructive operations are: drop, truncate, restoring a dump, rolling a migration back, and writing to a server's database directly. No order and no authorisation SHALL change that: neither an order to deploy, nor the standing authorisation, nor an order that names the operation lets an agent run one.

Two things are not destructive operations in this sense. That is the definition of the term, not an exception to the rule:

- applying a committed migration. A statement in a file under `db/migrations` that the migration step of `up` applies after the dump is a forward migration, whatever it holds, a `drop` or a `truncate` included (`production-deployment` "Migrations run in a one-off container before the new app starts"). Such a file reaches `db/migrations` only through a reviewed pull request on a Critical Path, and the dump precedes it; a database that has never been migrated has no dump because it holds no data. An agent SHALL NOT drop or truncate anything on a server in any other way;
- using the application as a user, as the acceptance walk does. It is not a direct write.

This change SHALL NOT edit the two statements of that rule. After every task of this change each SHALL read as it reads today:

- `AGENTS.md` `### What agents may not do`: the clause `run destructive database operations against any non-local environment`. Task 1.3 edits the clause `deploy to production` of the same sentence and leaves this one as it is.
- `CONTEXT.md` `## Forbidden Logic & Irreversible Operations`: the row whose rule is `No destructive database operation against any non-local environment`, whose scope is `` `drop`, `truncate`, migration rollback `` and whose reason is `user data is irreversible`.

The two statements name drop, truncate and rollback. Restoring a dump and writing to a server's database directly SHALL be named, as forbidden to an agent whatever the order or authorisation, in each of these three places, and each SHALL also state the definition above:

- the authorisation record;
- the paragraph on servers that task 1.3 adds to `AGENTS.md` `## Agent Operating Rules`, which is not the frozen clause;
- the operator's document, once the task that writes the two documents has written it.

The rules that task 1.3 adds SHALL NOT weaken either statement. No sentence that task 1.3 adds to `AGENTS.md`, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md` or `docs/engineering/enforcement-index.md` SHALL let an agent run a destructive database operation on a server, and the steps of a deployment ("The rules name the steps of a deployment and the commands that need no authorisation") SHALL name none.

That no bundle command performs such an operation is `production-deployment` "Destructive database operations are not deployment steps". That the operator's document presents the restore of a dump as a procedure the owner carries out by hand, with native commands and with no step for an agent, is `production-deployment` "The operator's document is the one home for every step on a server".

#### Scenario: The rules file's clause reads as before

- **WHEN** `### What agents may not do` in `AGENTS.md` is read after task 1.3
- **THEN** it holds the clause `run destructive database operations against any non-local environment`, word for word
- **AND** nothing is appended to the clause: it carries no condition and no exception, and it names no order and no authorisation

#### Scenario: The invariant row reads as before

- **WHEN** `## Forbidden Logic & Irreversible Operations` in `CONTEXT.md` is read after task 1.3
- **THEN** one row has the rule `No destructive database operation against any non-local environment`, the scope `` `drop`, `truncate`, migration rollback `` and the reason `user data is irreversible`
- **AND** the three cells hold the words they held before this change; only the padding of the table may differ

#### Scenario: The added rules add no exception

- **WHEN** the sentences that task 1.3 added to `AGENTS.md`, `CONTEXT.md`, `constraints.yaml`, `docs/engineering/agent-operating-rules.md` and `docs/engineering/enforcement-index.md` are read
- **THEN** none lets an agent drop, truncate, restore a dump, roll a migration back or write to a server's database directly, with or without an order, under the standing authorisation or outside it
- **AND** the only drop or truncate any of them describes is a statement of a committed migration that `up` applies, which they call a forward migration
- **AND** the steps `AGENTS.md` names for an agent within a deployment hold none of those operations

#### Scenario: Restore and direct writes are named where the rule is added

- **WHEN** the authorisation record and the paragraph on servers in `## Agent Operating Rules` of `AGENTS.md` are read after task 1.3
- **THEN** each says that an agent never restores a dump and never writes to a server's database directly, whatever the order or authorisation
- **AND** `AGENTS.md` says it in the paragraph task 1.3 added, and the clause `run destructive database operations against any non-local environment` is unchanged

#### Scenario: A committed migration is defined as a forward migration

- **WHEN** the authorisation record and the paragraph on servers in `## Agent Operating Rules` of `AGENTS.md` are read after task 1.3
- **THEN** each says that a committed migration under `db/migrations`, applied by `up` after the dump, is a forward migration whatever statement it holds
- **AND** each says that an agent drops or truncates nothing on a server in any other way

#### Scenario: The operator's document states the rule and the definition

- **WHEN** the operator's document is read after the task that writes the two documents
- **THEN** it says that an agent never restores a dump and never writes to the database directly, whatever the order
- **AND** it says that a committed migration that `up` applies after the dump is a forward migration whatever statement it holds, and that an agent drops or truncates nothing on the server in any other way

#### Scenario: Using the application is not a direct write

- **WHEN** the authorisation record is read
- **THEN** it says that using the application as a user, as the acceptance walk does, is not a direct write to a server's database

### Requirement: A server's secrets file is written only through the `secrets` command and never read by an agent

An agent SHALL write a server's secrets file only through the `secrets` command: `pnpm deploy:secrets` for the acceptance server and `./deploy secrets` on site. The command's behaviour is `production-deployment` (the secrets file and its commands). An agent SHALL be allowed to create the file and to update a key when needed, under the rule of that server: the owner's order in production, the standing authorisation or the order on the acceptance server.

An agent SHALL NOT read or print the file or any secret value in it. `secrets list`, which prints the file's key names and no value, is not a read of the file: an agent may run it.

A secret value SHALL NOT pass through an agent's session. An agent SHALL NOT put a secret value into a command, SHALL NOT ask for one in the conversation, and SHALL NOT print or expand a variable that holds one. A secret value reaches `secrets set` in these ways and no other:

- from the development machine, by `--from-env <NAME>`, which names a local variable. `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY` names two variables and no value;
- from the development machine or on site, by the variable `DEPLOY_SECRET_<KEY>`, exported before the agent's session starts;
- at the command's prompt, which does not echo. On site the person the agent works for types the value there.

A plain setting is not a secret: it may be said in the conversation and written in a command as the value argument of `secrets set`. That is a default the owner rules on ("The owner rules on the defaults of the records and a different ruling is followed").

The owner's copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server is made by the owner, by hand. An agent SHALL NOT make it. What the operator's document says of that copy, and of how a secret value reaches `secrets set` on site, is `production-deployment` "The operator's document is the one home for every step on a server".

The secrets rules of `AGENTS.md` and of `docs/engineering/agent-operating-rules.md` SHALL state this beside the rule for `.env*` files, which stays as it is.

#### Scenario: The rules file's secrets line covers a server's secrets file

- **WHEN** the `Secrets:` line under `### Protocols kept in full elsewhere` in `AGENTS.md` is read after task 1.3
- **THEN** it still says never to read, cat or print `.env*` files and that `.env.example` is the only secrets-adjacent file agents open
- **AND** it says that a server's secrets file is written only through the `secrets` command and is never read or printed by an agent

#### Scenario: The secrets protocol covers a server's secrets file

- **WHEN** `## Secrets handling` in `docs/engineering/agent-operating-rules.md` is read after task 1.3
- **THEN** it keeps its two existing rules for `.env*` files
- **AND** it says that an agent writes a server's secrets file only through the `secrets` command, may update a key when needed under the rule of that server, and never reads or prints the file or a secret value of it
- **AND** it says that `secrets list`, which prints names, is not a read of the file
- **AND** it says that an agent never puts a secret value into a command, never asks for one in the conversation and never prints or expands a variable that holds one

#### Scenario: The protocol names how a secret value reaches the command

- **WHEN** `## Secrets handling` in `docs/engineering/agent-operating-rules.md` is read after task 1.3
- **THEN** it names `--from-env <NAME>`, `DEPLOY_SECRET_<KEY>` and the prompt as the ways a secret value reaches `secrets set`
- **AND** it says that `--from-env` names a variable and no value

#### Scenario: A plain setting may be written in a command

- **WHEN** `## Secrets handling` in `docs/engineering/agent-operating-rules.md` is read after task 1.3
- **THEN** under the default it says that a plain setting may be said in the conversation and written in a command, and that a secret key never is

#### Scenario: The copy of the encryption secret is not an agent's

- **WHEN** `## Secrets handling` in `docs/engineering/agent-operating-rules.md` is read after task 1.3
- **THEN** it says that the owner's copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` is made by the owner, by hand, and that an agent never makes it

### Requirement: An agent opens no shell on a server beyond the commands and changes nothing outside the deployment directory

An agent SHALL NOT open an interactive shell on a server for anything the commands do not cover.

On a server an agent SHALL change only the deployment directory (`production-deployment`, the deployment directory) and what Docker keeps for this Compose project: its images, containers, volumes and network. It SHALL change nothing else there. The acceptance server holds other things of the owner's; an agent SHALL touch none of them.

When a command fails against a server, the agent SHALL stop. It SHALL run `status`, report that output and the failed command's line to the owner, and run nothing else against the server until the owner says how to go on: run the failed command again once the cause is removed, or go back. `status` may itself exit non-zero, when no deployment is running or the stack is not healthy (`production-deployment` "status reports the running deployment"): that is its report and not a second failed command, and the agent reports its output whatever its exit status. No command reads a server's logs: reading them, and any other diagnosis on a server, is the owner's, by hand, with the native commands of the failure section of the operator's document.

`AGENTS.md` `## Agent Operating Rules` SHALL state the two prohibitions and the rule for a failed command. The operator's document states all three for the agent on site ("Every place that states the rules for a server states the same rules"). Its failure section, with what each failed command leaves behind and the owner's native commands, is `production-deployment` "The operator's document is the one home for every step on a server".

#### Scenario: The rules file states both prohibitions

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `## Agent Operating Rules` says that an agent never opens an interactive shell on a server for anything the commands do not cover
- **AND** it says that on a server an agent changes only the deployment directory and this Compose project's images, containers, volumes and network

#### Scenario: The rules file names the acceptance server's other contents

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `## Agent Operating Rules` says that the acceptance server holds other things of the owner's and that an agent touches none of them

#### Scenario: The rules file states what follows a failed command

- **WHEN** `AGENTS.md` is read after task 1.3
- **THEN** `## Agent Operating Rules` says that after a command fails against a server the agent runs `status`, reports and runs nothing else there until the owner says how to go on
- **AND** it says that reading a server's logs is the owner's, by hand, from the operator's document

### Requirement: Every place that states the rules for a server states the same rules

After task 1.3 each of the following SHALL state the rules of the seven requirements above, or the part of them named here, and none SHALL state the old rule. Where a statement below holds a default of "The owner rules on the defaults of the records and a different ruling is followed", it is the statement under the default.

- `AGENTS.md` `### Environment`: where a server's secrets come from. It SHALL name the secrets file on the server, written through the `secrets` command, and SHALL NOT name deployment platform settings.
- `AGENTS.md` `### Protocols kept in full elsewhere`: the summary of the environment tiers. It SHALL NOT say `staging via CI` or `prod none`. It SHALL say that production is deployed on site on the owner's order, and that the acceptance server is deployed under the standing authorisation until this change is archived and then on the owner's order.
- `CONTEXT.md` `## Forbidden Logic & Irreversible Operations`: the row that today reads `No production deploy, force-push, or --no-verify by an agent`. It SHALL keep forbidding force-push and `--no-verify`. It SHALL forbid a deployment to a server except these two: to production on the owner's order in the session, on site, by the operator's document and the bundle's commands; to the acceptance server by the runbook and the `deploy:*` commands, under the standing authorisation until this change is archived and then on the owner's order.
- `constraints.yaml` `environments`:
  - `prod` SHALL be `"owner-ordered deployment on site via the offline bundle and its document; no access from the development machine"`;
  - `staging` SHALL be `"acceptance server: deployment via pnpm deploy:* and the runbook, under the owner's standing authorisation until m6-intranet-release is archived, then on the owner's order"`;
  - `enforced_by` SHALL name the owner's order and authorisation, the deploy commands and `AGENTS.md`, and SHALL NOT name credential scoping;
  - `local` SHALL be unchanged, and the keys SHALL keep their names `local`, `staging` and `prod`.
- `docs/engineering/agent-operating-rules.md` `## Environment tiers`:
  - the `Staging` row SHALL NOT say `Deploy only via CI; read logs`. It SHALL name the acceptance server and say what an agent may do there, or link to the place in `AGENTS.md` that does;
  - the `Prod` row SHALL NOT say `Nothing — no access`. It SHALL say what an agent may do in production, or link to the place in `AGENTS.md` that does;
  - the `Local` row SHALL be unchanged.
- `docs/engineering/enforcement-index.md` `## Rule table`: one new row for the rules for servers, at level `review-only`. It SHALL name where the rules live and SHALL say that no machine check enforces the order or the standing authorisation.

`pnpm test:guardrails`, `pnpm docs:check` and `pnpm anti-drift` SHALL pass with these edits.

The operator's document is written by the task that writes the two documents, not by task 1.3. It SHALL state, in its own words, every rule of this capability that binds an agent on site, and SHALL leave none out:

- the owner's order: an agent deploys only when the owner orders it in that session; every bundle command needs the order, `preflight`, `status` and `ca` included, and the owner may order one of them alone; an order covers one deployment; a key update and going back to an earlier tag each need a new order;
- the operator's document and the bundle's commands only, and no interactive shell on the server for anything they do not cover;
- what an agent may do within a deployment: create the deployment directory and unpack the bundle into it with the native commands the document gives, load the bundle, write the secrets file through `secrets`, take the dump, run forward migrations and start the stack;
- no destructive database operation, whatever the order: no drop, no truncate, no restore of a dump, no migration rollback and no direct write to the database, with the definition of a forward migration ("Destructive database operations stay forbidden to agents");
- no secret value read, printed, put into a command or asked for in the conversation, and that `secrets list`, which prints names, is not a read of the file;
- nothing changed outside the deployment directory and what Docker keeps for this Compose project: its images, containers, volumes and network;
- a failed command: the agent stops, runs `status`, reports, and runs nothing else on the server until the owner says how to go on; reading the logs and any other diagnosis is the owner's, by hand.

The rules of the acceptance server, which are the standing authorisation and the loopback rule, bind no agent on site, and the operator's document need not state them.

It SHALL NOT refer the reader to `AGENTS.md` or to any other file for them: the agent on site has the bundle and not the repository. That the document has a section for these rules is `production-deployment` "The operator's document is the one home for every step on a server". The runbook links to the homes of the rules and copies none of them (`production-deployment` "The runbook covers the development machine and links to the operator's document").

#### Scenario: A server's secrets no longer come from platform settings

- **WHEN** the repository is searched for `Secrets are loaded from deployment platform settings` after task 1.3
- **THEN** nothing is found
- **AND** `### Environment` in `AGENTS.md` names the secrets file on the server and the `secrets` command

#### Scenario: The tier summary names neither CI nor none

- **WHEN** the repository is searched for `staging via CI` and for `prod none` after task 1.3
- **THEN** nothing is found
- **AND** the tier summary under `### Protocols kept in full elsewhere` in `AGENTS.md` names production as deployed on site on the owner's order, and the acceptance server as deployed under the standing authorisation and then on the owner's order

#### Scenario: The invariant row is rewritten

- **WHEN** the repository is searched for `No production deploy, force-push` after task 1.3
- **THEN** nothing is found
- **AND** one row of `## Forbidden Logic & Irreversible Operations` in `CONTEXT.md` forbids force-push and `--no-verify` by an agent
- **AND** under the defaults that row forbids a deployment to a server except to production on the owner's order in the session, on site, by the operator's document and the bundle's commands, and to the acceptance server under the standing authorisation until this change is archived and then on the owner's order

#### Scenario: The two tiers of the gate file

- **WHEN** `environments` in `constraints.yaml` is read after task 1.3, under the defaults
- **THEN** `prod` is `"owner-ordered deployment on site via the offline bundle and its document; no access from the development machine"`
- **AND** `staging` is `"acceptance server: deployment via pnpm deploy:* and the runbook, under the owner's standing authorisation until m6-intranet-release is archived, then on the owner's order"`
- **AND** `enforced_by` names the owner's order, the standing authorisation, the deploy commands and `AGENTS.md`, and does not contain `credential scoping`
- **AND** `local` is `"full"`

#### Scenario: The old tiers of the gate file are gone

- **WHEN** the repository is searched for `deploy-via-ci` and for `credential scoping` after task 1.3
- **THEN** nothing is found

#### Scenario: The gate file still passes its self-test

- **WHEN** `pnpm test:guardrails` runs on the branch of task 1.3
- **THEN** it exits 0

#### Scenario: The tiers table is rewritten

- **WHEN** the repository is searched for `Deploy only via CI`, for `Nothing — no access` and for `environments.prod: none` after task 1.3
- **THEN** nothing is found
- **AND** the `Staging` row of `## Environment tiers` in `docs/engineering/agent-operating-rules.md` names the acceptance server, the standing authorisation with its end, the runbook and the `deploy:*` commands
- **AND** the `Prod` row names the owner's order, the agent on site, the operator's document and the bundle's commands
- **AND** the `Local` row reads `Everything within the rules`

#### Scenario: The enforcement index has a row for the rules

- **WHEN** `## Rule table` in `docs/engineering/enforcement-index.md` is read after task 1.3
- **THEN** exactly one row names the rules for servers, and its level is `review-only`

#### Scenario: The docs gates pass

- **WHEN** `pnpm docs:check` and `pnpm anti-drift` run on the branch of task 1.3
- **THEN** both exit 0

#### Scenario: The operator's document states the rules in its own words

- **WHEN** the operator's document is read after the task that writes the two documents
- **THEN** under the default it states each of the seven rules listed above: the owner's order, the document and the bundle's commands only, what an agent may do within a deployment, no destructive database operation, no secret value read, printed, put into a command or asked for, nothing changed outside the deployment directory and this Compose project, and what an agent does after a failed command
- **AND** it states them itself: it names no file outside the bundle as the place to read them

#### Scenario: The operator's document leaves no rule for an agent on site out

- **WHEN** each sentence of `## Agent Operating Rules` in `AGENTS.md` that task 1.3 added and that binds an agent in production is compared with the operator's document
- **THEN** the operator's document states the same rule
- **AND** it says that `secrets list` is not a read of the secrets file, and that after a failed command the agent runs `status`, reports and runs nothing else until the owner says how to go on

#### Scenario: The operator's document states the order rule in full

- **WHEN** the operator's document is read after the task that writes the two documents
- **THEN** under the default it says that every bundle command run on the production server needs the owner's order, `preflight`, `status` and `ca` included, and that the owner may order one of them alone
- **AND** it says that an order covers one deployment, and that a key update and going back to an earlier tag each need a new order
- **AND** it says that an agent opens no interactive shell on the server for anything the bundle's commands do not cover

### Requirement: The rules file fits its write guard with room to grow

Task 1.2 SHALL bring `AGENTS.md` to no line over 307 bytes and at most 26 000 bytes in all, before any other task of this change edits that file. The room is for what this change adds to the file, about 5 KB in all: eleven commands in its daily commands table, one row in its Verification Matrix (`production-deployment`, the commands in the rules file) and about fifteen sentences of rules (this capability).

Three issues of the earlier M6 changes edit the same file and SHALL wait for task 1.2 as well: `m6-ui-foundation` #662 and #704, and `m6-export-and-history` #734, whose task 7.1 names map versions in the account row of "Module Boundaries". The issue of task 1.2 SHALL be a blocked-by dependency of each of the three, and the body of each SHALL say that it waits for the slimming. Task 1.2 SHALL check the three issues and add what is missing before its pull request merges. Their edits, one sentence, one table row and a few words in a row, fit in the 1.7 KB that the 6.7 KB of room leaves beside this change's 5 KB.

After every later task of this change that edits the file, it SHALL have no line over 307 bytes and SHALL be at most 32 768 bytes, the limits of `.claude/hooks/instruction-guard/instruction-guard.sh`. What a later task cannot fit in a line of 307 bytes SHALL go to `docs/engineering/agent-operating-rules.md`, which `AGENTS.md` links.

#### Scenario: The guard's check passes after the slimming

- **WHEN** `bash .claude/hooks/instruction-guard/instruction-guard.sh check` runs at the repository root on the branch of task 1.2
- **THEN** it exits 0 and its last line reports `0 over the limits (32768 bytes per file, 307 bytes per line)`

#### Scenario: The file is at most 26 000 bytes after the slimming

- **WHEN** the byte size of `AGENTS.md` is taken on the branch of task 1.2
- **THEN** it is at most 26 000, and its longest line is at most 307 bytes

#### Scenario: The guard's check passes after every later edit

- **WHEN** a later task of this change has edited `AGENTS.md` and `bash .claude/hooks/instruction-guard/instruction-guard.sh check` runs at the repository root on its branch
- **THEN** it exits 0

#### Scenario: A rule that does not fit a line is in the linked protocol file

- **WHEN** a rule of this capability is stated in `docs/engineering/agent-operating-rules.md` and not in `AGENTS.md`
- **THEN** `## Agent Operating Rules` in `AGENTS.md` links `docs/engineering/agent-operating-rules.md`

#### Scenario: The earlier issues are blocked on the slimming

- **WHEN** the pull request of task 1.2 is ready to merge
- **THEN** #662, #704 and #734 each list the issue of task 1.2 as a blocked-by dependency, and the body of each names it
- **AND** a search of the tasks of `m6-ui-foundation` and `m6-export-and-history` for an edit of that file finds the tasks of these three issues and no other

#### Scenario: No task edits the file before the slimming has merged

- **WHEN** the pull request of any task of this change other than 1.2, or of `m6-ui-foundation` issue #662 or #704, or of `m6-export-and-history` issue #734, changes `AGENTS.md`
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

1. **Deployment by offline bundle.** It SHALL record the stack, the bundle as the one way to deploy, and the two environments (design D1–D7). It SHALL state that it amends TECH §2, which no longer names Vercel, and PRD §8, where M6's acceptance is the accepted deployment on the acceptance server and the handed-over bundle, not a public launch.
2. **Agent deployment authorisation and the secrets file.** It SHALL record the rules of the first seven requirements of this capability (design D6 and D8), among them:
   - the order rule for production;
   - the standing authorisation for the acceptance server, with what it covers, when it takes effect and its end;
   - the loopback rule;
   - the definition of a forward migration, and restoring a dump and writing to a server's database directly named as forbidden ("Destructive database operations stay forbidden to agents");
   - the rules for the secrets file.

   It SHALL state that it amends no earlier decision record, that the old rule lived in `AGENTS.md`, `CONTEXT.md` and `constraints.yaml`, which it now governs, and that decision 0001 is unchanged.

3. **SSRF protection is not built.** See "The SSRF record states the residual risk and has no revive condition".
4. **Login throttling, CI deployment, scheduled backups and metrics are not built.** See "The not-built record gives each item its revive condition".

Each record SHALL state what it supersedes or amends. Each SHALL pass `pnpm decisions:check`.

#### Scenario: Four records are proposed

- **WHEN** `decisions/proposed/` is listed after task 1.1
- **THEN** it holds four records whose subjects are the four above, with `status: proposed` and four distinct ids higher than every id that existed before

#### Scenario: The deployment record states the bundle and the two environments

- **WHEN** the deployment record is read
- **THEN** it says that the offline bundle is the one way to deploy, on the acceptance server as in production
- **AND** it names the two environments: production, the intranet server, which no agent of the development machine reaches, and the acceptance server

#### Scenario: The deployment record amends two documents

- **WHEN** the deployment record is read
- **THEN** it says that it amends TECH §2, which no longer names Vercel
- **AND** under the default it says that it amends PRD §8, where M6's acceptance is the accepted deployment on the acceptance server and the handed-over bundle, not a public launch

#### Scenario: The authorisation record states both rules

- **WHEN** the authorisation record is read
- **THEN** it states the order rule for production, the agent on site included
- **AND** it states the standing authorisation for the acceptance server, with what it covers, what it does not cover and its end

#### Scenario: The authorisation record states the rules for the secrets file

- **WHEN** the authorisation record is read
- **THEN** it says that an agent writes a server's secrets file only through the `secrets` command and never reads or prints the file or a secret value of it
- **AND** it says that an agent never puts a secret value into a command and never asks for one in the conversation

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

### Requirement: The owner rules on the defaults of the records and a different ruling is followed

Four statements of the records are defaults drawn from the owner's answers of 2026-12-12 (design Open Questions). The owner SHALL rule on each when accepting the records in the pull request of task 1.1:

| Default                                                                                           | Record            | Written by                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| The standing authorisation ends when this change is archived                                      | the authorisation | task 1.3, in every place that states the authorisation                                                                        |
| M6 closes on the accepted acceptance deployment and the hand-over, not on a production deployment | the deployment    | task 5.4, in PRD §8 and README                                                                                                |
| The agent on site works under the order rule                                                      | the authorisation | task 1.3, in every place that states the production rule; the task that writes the two documents, in the operator's document  |
| A plain setting may be written in a command                                                       | the authorisation | task 1.3, in the secrets rules; the task that writes the two documents, in the operator's document's passage on `secrets set` |

While it is proposed, each record SHALL present its defaults as defaults that the owner rules on when accepting the record. The pull request of task 1.1 SHALL record the owner's ruling on each of the four.

Where the owner's ruling is the default, the requirements of this capability stand as written. Where it differs, the record SHALL state the ruling before the pull request of task 1.1 merges, and every place the table names SHALL state the ruling in place of the default; none SHALL state the default. That holds for the values this capability gives word for word under the default: `staging` and `prod` in `constraints.yaml`, the row of `CONTEXT.md` and the 验收 cell of PRD §8.

One ruling changes more than those places. `production-deployment` and `release-regression` specify commands, a runbook and an acceptance deployment in which a plain setting is written with a value argument. When the owner rules that a plain setting is not written in a command, this change's artifacts SHALL be revised to that ruling, and its issues aligned with them, before the task that adds `secrets set` (3.2b in `tasks.md`) starts. No task SHALL implement that ruling from requirements that still state the default.

The fifth default, on metrics, is the not-built record's ("The metrics deferral no longer waits for a deployment target").

#### Scenario: The records present the defaults as the owner's to rule on

- **WHEN** the deployment record and the authorisation record are read while they are proposed
- **THEN** the authorisation record presents the end of the standing authorisation, the order rule for the agent on site and the writing of a plain setting in a command as defaults that the owner rules on when accepting it
- **AND** the deployment record presents what M6 closes on as such a default

#### Scenario: The rulings are on record

- **WHEN** the merged pull request of task 1.1 is read
- **THEN** it records the owner's ruling on each of the four defaults, dated before the merge of task 1.3

#### Scenario: The owner rules otherwise on the end of the authorisation

- **WHEN** the owner has ruled that the standing authorisation ends at another point than the archive of this change
- **THEN** the authorisation record, `## Agent Operating Rules` in `AGENTS.md`, the row of `CONTEXT.md`, `staging` in `constraints.yaml` and the `Staging` row of `docs/engineering/agent-operating-rules.md` state the end the owner ruled
- **AND** none of them says that the authorisation ends when this change is archived

#### Scenario: The owner rules otherwise on the agent on site

- **WHEN** the owner has ruled that the agent on site works under another rule than the order for each deployment
- **THEN** the authorisation record, `## Agent Operating Rules` in `AGENTS.md`, the row of `CONTEXT.md`, `prod` in `constraints.yaml`, the `Prod` row of `docs/engineering/agent-operating-rules.md` and the operator's document state the rule the owner ruled
- **AND** none of them states the order for each deployment as the rule of the agent on site

#### Scenario: The owner rules otherwise on plain settings

- **WHEN** the owner has ruled that a plain setting is not written in a command
- **THEN** the authorisation record, the secrets rules of `AGENTS.md` and of `docs/engineering/agent-operating-rules.md`, and the operator's document state that ruling
- **AND** none of them says that a plain setting may be written in a command

#### Scenario: A ruling against value arguments revises the change first

- **WHEN** the owner has ruled that a plain setting is not written in a command
- **THEN** the pull request of task 1.1 says that the change is revised before the task that adds `secrets set` starts, and that task's issue names the revision as its blocker
- **AND** no pull request of this change implements a value argument for a plain setting, or its removal, before the revised artifacts have merged

#### Scenario: The owner rules otherwise on what closes M6

- **WHEN** the owner has ruled that M6 closes on something other than the accepted acceptance deployment and the hand-over
- **THEN** the deployment record and the 验收 cell of the M6 row of PRD §8 state what the owner ruled
- **AND** task 5.4 edits that cell and ticks README's M6 line only after what the owner ruled has happened

### Requirement: The SSRF record states the residual risk and has no revive condition

The SSRF record SHALL supersede the deployment precondition of decisions 0044, 0046 and 0053 as far as that precondition names SSRF protection, and no further.

It SHALL state the residual risk in full: any signed-in user can make the server send requests to any address the server can reach. It SHALL state the risk and the owner's acceptance for each environment:

- in production those addresses are other intranet services. The owner accepts the risk because every user is a colleague on that network;
- on the acceptance server those addresses are the host's other services and its cloud provider's internal addresses. The owner accepts the risk because only the owner and agents can sign in: the stack listens on loopback and is reached through an SSH tunnel. The record SHALL say that this acceptance rests on the loopback rule ("The acceptance server's stack listens on loopback only").

It SHALL carry no revive condition, SHALL say that this is the owner's decision, and SHALL say that a deployment reachable from the internet would expose the risk to outsiders.

It SHALL state what stays:

- the response byte bound of decision 0046, which is built;
- the provider-side spending cap of decision 0053, a deployment precondition when the platform key belongs to a metered provider. DMXAPI is a metered provider, so the cap is a precondition of the acceptance server.

It SHALL record the outcome of the first-deployment review that decision 0053 asked for: in-app spend control stays not built. Production's platform AI is an intranet endpoint without metered billing, and the acceptance server's metered key is reachable only by the owner and agents and is capped at the provider. Revive when a metered platform key serves other users and its cap proves insufficient.

It SHALL also record the outcome of the item that decision 0054 left to the same review, a fixed character limit on pasted text: no fixed limit is built, because the context check and the body bound suffice, as that record found. Revive when a deployment shows import requests that the two do not bound.

#### Scenario: The residual risk is stated in full

- **WHEN** the SSRF record is read
- **THEN** it says that any signed-in user can make the server send requests to any address the server can reach

#### Scenario: The risk in production

- **WHEN** the SSRF record is read
- **THEN** it says that in production those addresses are other intranet services
- **AND** it says that the owner accepts the risk because every user is a colleague on that network

#### Scenario: The risk on the acceptance server

- **WHEN** the SSRF record is read
- **THEN** it says that on the acceptance server those addresses are the host's other services and its cloud provider's internal addresses
- **AND** it says that the owner accepts the risk because only the owner and agents can sign in, the stack listening on loopback and being reached through an SSH tunnel
- **AND** it says that this acceptance rests on the loopback rule

#### Scenario: No revive condition

- **WHEN** the SSRF record is read
- **THEN** it gives no condition under which SSRF protection is built, says that this is the owner's decision, and says that a deployment reachable from the internet would expose the risk to outsiders

#### Scenario: Only the SSRF part of the precondition is superseded

- **WHEN** the SSRF record is read
- **THEN** it names decisions 0044, 0046 and 0053 as superseded only as far as their deployment precondition names SSRF protection
- **AND** it says that the byte bound of decision 0046 stays and that the spending cap of decision 0053 stays a deployment precondition for a platform key of a metered provider

#### Scenario: The cap is a precondition of the acceptance server

- **WHEN** the SSRF record is read
- **THEN** it says that DMXAPI is a metered provider and that the spending cap is therefore a precondition of the acceptance server

#### Scenario: The first-deployment review of decision 0053 has an outcome

- **WHEN** the SSRF record is read
- **THEN** it says that this change is the first-deployment review decision 0053 asked for and that in-app spend control stays not built
- **AND** it gives the two reasons: production's platform AI is an intranet endpoint without metered billing, and the acceptance server's metered key is reachable only by the owner and agents and is capped at the provider
- **AND** it says that in-app spend control revives when a metered platform key serves other users and its cap proves insufficient

#### Scenario: The deferred character limit of decision 0054 has an outcome

- **WHEN** the SSRF record is read
- **THEN** it says that decision 0054 left a fixed character limit on pasted text to the first-deployment review, and that the outcome is no fixed limit: the context check and the body bound suffice
- **AND** it says that the limit revives when a deployment shows import requests that the two do not bound

### Requirement: The not-built record gives each item its revive condition

The not-built record SHALL state that these are not built, each with its revive condition:

| Not built                                                       | Revive when                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Login throttling                                                | the app is reachable from the internet                                                          |
| CI deployment: a deploy-on-merge pipeline, an image build in CI | manual deployments become a burden, or a deployment is blocked by a build that rotted unnoticed |
| Scheduled or off-site backups                                   | after a data incident, or when the data is worth it                                             |
| Metrics                                                         | a deployment has a problem its logs cannot explain                                              |

It SHALL note that the acceptance server, which has a public address, is not reachable from the internet while the loopback rule holds ("The acceptance server's stack listens on loopback only"), so that login throttling there rests on that rule.

It SHALL state that it amends decision 0023 only where that record defers login throttling to "before the first public deployment". The other deferrals of decision 0023 (OAuth, changing a password, the first-admin flow) are not this record's: `m6-export-and-history`'s accounts record closes them.

It SHALL restate the metrics deferral: the deployment target that the deferral waited for now exists, and metrics are still not built. It SHALL say that this default was not part of the owner's grill of 2026-12-11 and that the owner rules on it when accepting the record.

#### Scenario: Each item has its revive condition

- **WHEN** the not-built record is read
- **THEN** it lists login throttling, CI deployment, scheduled backups and metrics as not built, each with the revive condition of the table above

#### Scenario: The record notes the acceptance server

- **WHEN** the not-built record is read
- **THEN** it says that the acceptance server is not reachable from the internet while the loopback rule holds

#### Scenario: Decision 0023 is amended for login throttling only

- **WHEN** the not-built record is read
- **THEN** it names decision 0023 as amended in its deferral of login throttling and in nothing else, and the revive condition it gives for login throttling is the one of the table above and not "before the first public deployment"

#### Scenario: The metrics deferral is a default for the owner

- **WHEN** the not-built record is read while it is proposed
- **THEN** it says that metrics stay not built although a deployment target now exists
- **AND** it says that this is a default the owner rules on when accepting the record

### Requirement: The records are proposed first and implemented by the closing task

Task 1.1 SHALL add the four records under `decisions/proposed/`. The owner SHALL accept them in the pull request that adds them, the metrics default and the four defaults of "The owner rules on the defaults of the records and a different ruling is followed" included; the later tasks SHALL follow what the owner ruled there.

Task 5.4 SHALL move the records to `decisions/implemented/` with `status: implemented`, after the owner's acceptance of the acceptance deployment and after the hand-over of the bundle (`release-regression`, the owner's acceptance and the hand-over). No other task SHALL move them.

Task 5.4, and no earlier task, SHALL add to each of decisions 0023, 0044, 0046, 0053 and 0054 an amendment note that links the record amending or superseding it, or, for decision 0054, the record that holds the outcome of its deferred item. The note of decision 0023 SHALL concern its deferral of login throttling only. The note of decision 0054 SHALL concern its deferred fixed character limit on pasted text only, and SHALL link the SSRF record. The existing text of the five records SHALL NOT be rewritten or deleted.

#### Scenario: The owner's acceptance of the records is on record

- **WHEN** the merged pull request of task 1.1 is read
- **THEN** it records the owner's acceptance of the four records and the owner's ruling on the metrics default, dated before the merge of task 1.4b

#### Scenario: The records stay proposed until the closing task

- **WHEN** `decisions/` is listed after any task of this change before 5.4
- **THEN** the four records are under `decisions/proposed/` and none is under `decisions/implemented/`

#### Scenario: No amendment note before the closing task

- **WHEN** the diff of this change over the records of decisions 0023, 0044, 0046, 0053 and 0054 is taken after any task before 5.4
- **THEN** it is empty

#### Scenario: The closing task implements them

- **WHEN** `decisions/` is listed after task 5.4
- **THEN** the four records are under `decisions/implemented/` with `status: implemented`, `decisions/proposed/` holds none of them, and `pnpm decisions:check` exits 0

#### Scenario: An amended record gains a note and loses nothing

- **WHEN** the diff of this change over the records of decisions 0023, 0044, 0046, 0053 and 0054 is taken after task 5.4
- **THEN** each diff only adds lines, and the added lines link the record of this change that amends or supersedes it
- **AND** the note of decision 0054 names its deferred character limit and links the SSRF record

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

Which case applies is settled per server:

- the acceptance server's platform key is DMXAPI's, which is metered, so its cap is a precondition there. The SSRF record says so ("The SSRF record states the residual risk and has no revive condition"), and the owner ticks it among the preconditions in the Epic (`release-regression`, the owner's preconditions);
- for production, the operator's document asks whether the platform key is metered and capped (`production-deployment`, the operator's document's contents). An intranet model endpoint has no such console.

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

After task 1.4a TECH §2 and README's stack table SHALL name the deployment of this change and SHALL NOT name Vercel or a hosted Postgres as the deployment, and neither document SHALL say that a deployed service cannot reach a user's Ollama:

- TECH §2, the `部署` row: one Docker Compose project of the app, Postgres 16 and Caddy on one server.
- TECH §2, the `框架` row: its reason SHALL NOT name a Vercel deployment.
- README, the `部署` row of the stack table: the same deployment.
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

This is the default of the not-built record. If the owner rules otherwise when accepting that record ("The records are proposed first and implemented by the closing task"), the two that record the deferral SHALL state the owner's ruling in place of the default, and the comment SHALL agree with that ruling and SHALL NOT state the default.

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

- **WHEN** the owner has ruled on the not-built record that metrics are built, or that they revive on another condition
- **THEN** the `Metrics` entry of `AGENTS.md` and the `metrics_collection` entry of `constraints.yaml` state that ruling, and neither states the default
- **AND** the comment of `src/instrumentation.ts` agrees with that ruling and does not state the default

#### Scenario: The gates pass

- **WHEN** `pnpm test:guardrails`, `pnpm docs:check`, `pnpm anti-drift` and `pnpm lint` run on the branch of task 1.4b
- **THEN** each exits 0

### Requirement: PRD and README state the accepted deployment and the hand-over as M6 only after the hand-over

Task 5.4 SHALL edit PRD §8 so that the acceptance of M6 is the accepted deployment on the acceptance server and the hand-over of the bundle, and SHALL tick README's M6 line. Both edits SHALL be made after the owner's acceptance of the acceptance deployment and after the hand-over (`release-regression`, the owner's acceptance and the hand-over), and by no earlier task of this change.

The 验收 cell SHALL NOT say that production is deployed: the production deployment happens on site after M6 and is not part of this change.

That M6 closes on the accepted deployment and the hand-over is a default the owner rules on ("The owner rules on the defaults of the records and a different ruling is followed").

The M6 row of the table in PRD §8 has two owners. Its 目标 cell, the milestone wording, belongs to `m6-export-and-history` issue #754 (that change's task 10.2), which lands before task 5.4 (`release-regression` "The change archives last"). Task 5.4 SHALL edit the row's 验收 cell and SHALL leave its 目标 cell as it finds it.

#### Scenario: The M6 acceptance is the accepted deployment and the hand-over

- **WHEN** the M6 row of the table in PRD §8 is read after task 5.4, under the default
- **THEN** its 验收 cell names the accepted deployment on the acceptance server and the hand-over of the bundle, and is no longer `可对外发布`
- **AND** it does not say that production is deployed

#### Scenario: The 目标 cell is left as the earlier change wrote it

- **WHEN** the diff of task 5.4 over PRD §8 is taken
- **THEN** it changes the 验收 cell of the M6 row and no other cell of the table: the 目标 cell reads as #754 left it

#### Scenario: README ticks M6

- **WHEN** `## 路线图` in README is read after task 5.4
- **THEN** the M6 line begins `- [x] M6`

#### Scenario: Neither is edited before the hand-over

- **WHEN** the diff of any task of this change before 5.4 is taken over the M6 row of PRD §8 and over README's roadmap
- **THEN** it is empty: no task of this change before 5.4 changes that row or that line

#### Scenario: The docs gate passes

- **WHEN** `pnpm docs:check` runs on the branch of task 5.4
- **THEN** it exits 0
