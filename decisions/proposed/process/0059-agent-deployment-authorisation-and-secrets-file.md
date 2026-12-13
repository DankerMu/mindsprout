---
id: 0059
title: Agent deployment authorisation and the secrets file
kind: process
status: proposed
date: 2026-12-12
---

# Agent deployment authorisation and the secrets file

## Problem

The rules let an agent do nothing on a server: "deploy to production" is under "What agents may not do", the environment tiers are "staging via CI" and "prod none", and an invariant forbids a production deploy by an agent. That rule was never a decision record; it lives in the rules file (`AGENTS.md`), `CONTEXT.md` and `constraints.yaml` (`environments`). The owner now wants agents to deploy, to two environments ([decision 0058](../architecture/0058-deployment-by-offline-bundle.md)): production, the intranet server, which only the agent on site reaches, and the acceptance server, which agents of the development machine reach. A deployment needs a secrets file on the server that no agent reads.

## Decision

- **Scope.** This record amends no earlier decision record. The old rule was never a decision record: it lived in the rules file (`AGENTS.md`), `CONTEXT.md` and `constraints.yaml`, and this record now governs the rule for servers in those three places. [Decision 0001](../../implemented/process/0001-l4-profile-and-agent-review-governance.md) (agent cross-review as the code gate) is unchanged.
- **Production: the order rule** (the agent on site works under it by default, below).
  - An agent deploys to production only when the owner orders it in that session, and only by the operator's document and the bundle commands. That agent is the agent on site; an agent that works from the development machine has no access to production and does nothing there.
  - Every bundle command run on the production server needs the owner's order, the read-only ones included (`preflight`, `status`, `ca`). The owner may order one of them alone.
  - An order covers one deployment; a later deployment needs a new order. A key update, that is `secrets set` and the `up` that applies it, is a deployment in this sense, and so is going back to an earlier tag.
- **The acceptance server: the standing authorisation of 2026-12-12.**
  - Until `m6-intranet-release` is archived (the default end, below), an agent may deploy to the acceptance server by the runbook and the `pnpm deploy:*` commands without an order for each deployment. Key updates, going back to an earlier tag and the read-only commands are covered. An agent of the development machine runs a bundle command there only through its wrapper.
  - It takes effect when this record is accepted, the rules are rewritten and the old preconditions are removed (tasks 1.1, 1.3, 1.4a and 1.4b of `m6-intranet-release` have merged), and the owner's preconditions are ticked in the Epic. Before that no `pnpm deploy:*` command reaches the acceptance server, the read-only ones included.
  - From the archive of `m6-intranet-release` on, a deployment to the acceptance server needs the owner's order as production does: given in that session, for one deployment, key updates, going back and the read-only commands included.
  - It does not cover: spending the platform key, so an agent makes no AI request on the acceptance server and the acceptance walk makes none; anything outside the deployment directory and this Compose project; a `LISTEN` other than loopback, or a port of the stack published by other means; a destructive database operation.
  - Every statement of the authorisation, here and in the places this record governs, names its end, so the archive edits none of them.
- **The loopback rule.** The acceptance server's stack listens on the loopback address only. An agent never sets a `LISTEN` there other than `loopback:<port>` and never publishes a port of the stack by other means. The rule has no end and does not depend on the standing authorisation: it holds for as long as the acceptance server runs the stack, under the authorisation and under an order alike.
- **Within a deployment** an agent may ship the bundle or, on site, create the deployment directory and unpack the bundle into it with the native commands of the operator's document; load it; write the secrets file through `secrets`; take the dump; run forward migrations; start the stack; and, on the acceptance server, run the acceptance walk.
  - `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm test:deploy` and any command on the `local` transport reach no server and need neither an order nor the standing authorisation.
  - Every other `pnpm deploy:*` command on the `ssh` transport reaches the acceptance server (`deploy:ship`, `deploy:tunnel`, `deploy:preflight`, `deploy:secrets`, `deploy:load`, `deploy:up`, `deploy:status`, `deploy:ca`) and needs the standing authorisation or, after its end, the owner's order.
- **Destructive database operations stay forbidden.** An agent never runs one in a non-local environment, in production or on the acceptance server: drop, truncate, restoring a dump, rolling a migration back, or writing to a server's database directly. No order and no authorisation changes that, an order that names the operation included. The owner restores a dump by hand, from the operator's document.
  - Definition, not exception: a committed migration under `db/migrations` that `up` applies after the dump is a forward migration, whatever statement it holds, a `drop` or a `truncate` included. Such a file reaches `db/migrations` only through a reviewed pull request on a Critical Path, and the dump precedes it; a database never migrated has no dump because it holds no data. An agent drops or truncates nothing on a server in any other way.
  - Using the application as a user, as the acceptance walk does, is not a direct write to a server's database.
  - The two existing statements of the rule (the rules file's clause "run destructive database operations against any non-local environment" and the `CONTEXT.md` row on `drop`, `truncate` and migration rollback) stay word for word. Restore and direct writes are named, with the definition above, here, in the paragraph on servers of the rules file and in the operator's document.
- **On a server** an agent opens no interactive shell for anything the commands do not cover, and changes only the deployment directory and what Docker keeps for this Compose project: its images, containers, volumes and network. The acceptance server holds other things of the owner's; an agent touches none of them.
- **After a failed command** against a server the agent stops: it runs `status`, reports that output and the failed command's line to the owner, and runs nothing else against the server until the owner says how to go on (run the command again once the cause is removed, or go back). A `status` that exits non-zero is its report, not a second failed command. No command reads a server's logs; reading them, and any other diagnosis there, is the owner's, by hand, with the native commands of the operator's document.
- **The secrets file** is `<deployment directory>/secrets.env`, mode 600, the deployment's whole configuration on the server. `init` writes the five generated values (`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `PROVIDER_KEY_ENCRYPTION_SECRET`), `NODE_ENV` and `LOG_LEVEL`, and never replaces a value that exists. `set` writes the site settings `SITE_ADDRESS` and `LISTEN` and the app's ten keys, and refuses every key `init` writes except `LOG_LEVEL`. A command that names another key is refused. Each container receives only its own keys, and every `docker` command of a bundle command starts with a cleared environment, so the file is the only source of a key.
  - **Secret keys and plain settings.** The secret keys are the five generated values and the two keys that end in `_API_KEY`. Every other key is a plain setting: an address, a name, a number. Under the default below, a plain setting may be said in the conversation and written in a command as the value argument of `secrets set`; a secret key never is.
  - An agent writes the file only through the `secrets` command (`pnpm deploy:secrets` for the acceptance server, `./deploy secrets` on site) and may create it and update a key when needed, under the rule of that server. It never reads or prints the file or a secret value of it. `secrets list`, which prints key names only, is not a read.
  - A secret value never passes through an agent's session: an agent never puts one into a command, never asks for one in the conversation, and never prints or expands a variable that holds one. A secret value reaches `secrets set` only by `--from-env <NAME>` on the development machine, which names a local variable (`pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY` names two variables and no value); by `DEPLOY_SECRET_<KEY>`, exported before the agent's session; or at the command's prompt, which does not echo, where on site the person the agent works for types it.
  - A changed key takes effect at the next `up`.
  - The owner keeps a copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server, made by hand; an agent never makes it.
- The operator's document states, in its own words, every rule of this record that binds the agent on site, who has the bundle and not the repository.

## Alternatives considered

- **Keep the old rule (no agent on any server):** rejected by the owner; agents deploy.
- **An order for each deployment to the acceptance server:** replaced by the owner's standing authorisation of 2026-12-12 for the duration of M6.
- **An exception for migrations in the destructive-operations rule, or an edit of its two statements:** rejected; the rule stays as written, and a committed migration is defined as a forward migration instead.
- **`set` creating the file for `init` to complete:** rejected; it gives a file that exists without its generated keys.
- **`set` reading a variable under the key's bare name:** rejected; `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AI_PROVIDER` and the like are read by an agent's own tools and the repository's local commands, and exporting them for a deployment would repoint those.
- **A command that reads a server's logs:** not built. Revive when a failed deployment could not be diagnosed from the commands' output and the owner's own look at the logs.

## Consequences

- The rules file, `CONTEXT.md`, `constraints.yaml` `environments`, `docs/engineering/agent-operating-rules.md` and `docs/engineering/enforcement-index.md` state these rules, written by the change that carries this record; none states the old rule.
- An agent deploys to the acceptance server without asking. The authorisation covers that server only, does not cover spending the key, and ends with the archive under the default.
- A failed deployment may need the owner to look; the agent stops and reports.
- A lost `PROVIDER_KEY_ENCRYPTION_SECRET` makes stored user keys unreadable; `init` never replaces it and the owner keeps the copy.

## Defaults for the owner's ruling

The owner rules on each default when accepting the record. Where a ruling differs, this record states the ruling before its pull request merges, and the places this record governs state the ruling, not the default.

- **The standing authorisation ends when `m6-intranet-release` is archived.**
- **The agent on site works under the order rule.**
- **A plain setting may be written in a command.** This reaches further than wording: the commands, the runbook and the acceptance deployment take a plain setting as a value argument. A ruling against it revises `m6-intranet-release` before the task that adds `secrets set` starts.
