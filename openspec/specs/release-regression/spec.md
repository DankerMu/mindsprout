# release-regression Specification

## Purpose

Check the whole product before and after the acceptance deployment: a checklist of every user-visible behaviour of M1–M6, walked once locally and once, as a no-AI subset, on the acceptance server through an SSH tunnel; the gate, the evidence and the owner's acceptance of that deployment; and the hand-over of its bundle for production.

"The Epic" is the Epic of this change. The task numbers are those of this change's `tasks.md`; the closing task is its last task, which design D9a calls 5.4. A section of `AGENTS.md` named here means that section where task 1.2 left it: in `AGENTS.md`, or in a document it links.

The acceptance server, production, the bundle, a bundle command, a wrapper, the operator's document and the runbook are those of `production-deployment`. The standing authorisation is that of `deployment-authorisation`. A step of the acceptance deployment is one of the commands of "The acceptance deployment is the agent's steps in one session". `pnpm deploy:build`, `pnpm deploy:bundle` and a command on the `local` transport reach no server; every other step reaches the acceptance server.

## Requirements

### Requirement: The regression checklist lists every user-visible behaviour of M1–M6

`docs/regression-checklist.md` SHALL list every user-visible behaviour of M1–M6, one item per behaviour. The items SHALL be grouped by the capabilities in `openspec/specs/`, each group under the capability's name. Every capability in `openspec/specs/` that has a user-visible requirement SHALL have at least one item. A requirement is user-visible when one of its scenarios is observed by a person in the browser.

Each item SHALL carry:

- its steps;
- the expected result;
- one mark, AI or no-AI: an item is AI when a step of it sends a request to an AI model;
- the server configuration it needs, exactly one of the four below;
- whether it belongs to the smoke subset ("The smoke subset is the no-AI items that need no seeded data").

Some behaviours show only under a configuration that the verification server and the acceptance server do not have as they start. So each item SHALL name its configuration, and the checklist SHALL say how a walk provides each:

| Configuration             | What the item needs                                                                                      | How the local walk provides it                                                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default`                 | a server with a platform AI                                                                              | the verification server as `pnpm dev:bg` starts it, with the mock provider                                                                                      |
| `AI unavailable`          | an AI status answer that says no AI is configured (`ai-availability`)                                    | the same server, with the status answer stubbed to unavailable in the browser of the walk, as the Playwright suite does for that capability                     |
| `user endpoint`           | a user's own provider configuration (`provider-settings`), to whose address the server sends the request | the same server, with a configuration stored through the settings page whose base URL is a loopback address of the development machine at which nothing listens |
| `answering user endpoint` | a user's endpoint that answers                                                                           | no walk provides it: only a paid key reaches such an endpoint, and the owner's opt-in `pnpm e2e:live:user` covers it                                            |

An item marked `user endpoint` SHALL expect what the interface shows when the endpoint does not answer. A behaviour that needs an answer from a user's endpoint SHALL be an item marked `answering user endpoint`: it is listed like every other item, and `## Known Limitations` SHALL name it as a behaviour that no walk reaches.

The checklist SHALL be written after `m6-ui-foundation` and `m6-export-and-history` have archived, so that `openspec/specs/` holds the capabilities of all of M6. It SHALL carry a `## Known Limitations` section and SHALL pass `pnpm docs:check`.

#### Scenario: Every capability with a user-visible requirement has an item

- **WHEN** the group headings of `docs/regression-checklist.md` are compared with the directories of `openspec/specs/` after the two earlier M6 changes have archived
- **THEN** every heading is the name of one of those directories
- **AND** every capability with a user-visible requirement has a group with at least one item

#### Scenario: A capability without a user-visible requirement needs no item

- **WHEN** a capability of `openspec/specs/` holds only requirements about gates, scripts or CI, such as `ci-diff-guard`
- **THEN** the checklist need not hold a group for it

#### Scenario: An item is complete

- **WHEN** any item of the checklist is read
- **THEN** it has steps, an expected result, exactly one of the marks AI and no-AI, exactly one of the four configurations, and a mark that says whether it is in the smoke subset

#### Scenario: An AI 未配置 state is an item of its own configuration

- **WHEN** an item's expected result is an `AI 未配置` state of `ai-availability`
- **THEN** the item is marked `AI unavailable`

#### Scenario: A user-endpoint item expects no answer

- **WHEN** an item is marked `user endpoint`
- **THEN** its steps store a provider configuration with a loopback base URL, and its expected result is what the interface shows when that endpoint does not answer

#### Scenario: A behaviour that needs an answering endpoint is listed and named as unreached

- **WHEN** a user-visible behaviour needs an answer from a user's own endpoint, such as a connection test that succeeds
- **THEN** the checklist holds an item for it marked `answering user endpoint`
- **AND** `## Known Limitations` names it as a behaviour that no walk reaches

#### Scenario: The checklist says how each configuration is provided

- **WHEN** `docs/regression-checklist.md` is read
- **THEN** it says for each of the four configurations how the local walk provides it, or that no walk does

#### Scenario: The document passes the docs gate

- **WHEN** `pnpm docs:check` runs with `docs/regression-checklist.md` present
- **THEN** it exits 0, and the document holds a `## Known Limitations` section

### Requirement: The smoke subset is the no-AI items that need no seeded data

The smoke subset SHALL be exactly the items that are marked no-AI, need no seeded data and have the `default` configuration: the acceptance server has a platform AI, and its walk stubs nothing and stores no provider configuration. An item needs seeded data when its steps cannot be carried out by a freshly registered account through the user interface alone. An item marked AI SHALL NOT be in the smoke subset.

#### Scenario: An AI item is never in the subset

- **WHEN** an item is marked AI
- **THEN** it is not marked as part of the smoke subset

#### Scenario: A no-AI item that needs seeded data is not in the subset

- **WHEN** an item is marked no-AI and its steps need an account, a map or a stored key that exists before the walk begins
- **THEN** it is not marked as part of the smoke subset

#### Scenario: An item of another configuration is not in the subset

- **WHEN** an item's configuration is `AI unavailable`, `user endpoint` or `answering user endpoint`
- **THEN** it is not marked as part of the smoke subset, whatever its other marks

#### Scenario: Every other no-AI item is in the subset

- **WHEN** an item is marked no-AI, its configuration is `default`, and a freshly registered account can carry out its steps through the user interface alone
- **THEN** it is marked as part of the smoke subset

### Requirement: The whole checklist is walked locally before the acceptance deployment

After `m6-ui-foundation` and `m6-export-and-history` have archived, an agent SHALL walk every item of the checklist with `agent-browser` against the local verification server (`pnpm dev:bg`, `verification-server`), which runs the mock provider. Each item SHALL be walked in the configuration it names, provided as "The regression checklist lists every user-visible behaviour of M1–M6" says: the walk starts no other server and changes no script.

An item marked `answering user endpoint` SHALL NOT be walked. Its row in the result table SHALL read `not walked` and name the configuration; such a row is no failure and becomes no issue.

The walk MAY be carried out in parts, one for each part of the checklist (tasks 4.3a to 4.3d). Each part posts its rows, and a session that ends before a part is finished is continued by a later one from the first item without a row.

- Every walked item SHALL be walked at a viewport 1440 px wide, once in the light theme and once in the dark theme.
- Every item whose steps name the narrow layout SHALL be walked at a viewport 390 px wide.
- Evidence of every item SHALL be written to `.run/ui-evidence/regression/`.
- A console error SHALL fail the item it occurs in.
- An item that failed and was fixed SHALL be walked again.
- The result table SHALL be posted in the Epic, one row per item.

The local walk SHALL NOT use a paid AI key and SHALL send no request to an address off the development machine.

#### Scenario: The walk does not start before the earlier changes archive

- **WHEN** `openspec/changes/m6-ui-foundation/` or `openspec/changes/m6-export-and-history/` still exists outside `openspec/changes/archive/`
- **THEN** the Epic holds no result table of the local walk, and `.run/ui-evidence/regression/` holds no evidence of it

#### Scenario: Every item is walked in both themes at 1440 px

- **WHEN** the local walk has ended and `.run/ui-evidence/regression/` is listed
- **THEN** it holds evidence of every walked item of the checklist at a viewport 1440 px wide in the light theme and in the dark theme

#### Scenario: Narrow items are walked at 390 px

- **WHEN** the local walk has ended
- **THEN** `.run/ui-evidence/regression/` holds evidence of every item whose steps name the narrow layout, taken at a viewport 390 px wide

#### Scenario: The server is the verification server with the mock provider

- **WHEN** the local walk runs an item marked AI
- **THEN** the request is answered by the mock provider of the server that `pnpm dev:bg` started, and no paid key is used

#### Scenario: An AI 未配置 item is walked with the status answer stubbed

- **WHEN** the local walk runs an item marked `AI unavailable`
- **THEN** the server is the one `pnpm dev:bg` started, the AI status answer is stubbed to unavailable in the browser of the walk, and the item's evidence shows the `AI 未配置` state

#### Scenario: A user-endpoint item reaches no address off the machine

- **WHEN** the local walk runs an item marked `user endpoint`
- **THEN** the base URL it stores is a loopback address of the development machine, and the walk sends no request to another host and uses no paid key

#### Scenario: An item that needs an answering endpoint is not walked

- **WHEN** the result table is read after the local walk
- **THEN** every item marked `answering user endpoint` has a row that reads `not walked` and names the configuration
- **AND** no such row links an issue or holds the acceptance deployment

#### Scenario: The walk in parts gives one table

- **WHEN** the four parts of the local walk have ended
- **THEN** the Epic's table holds one row for every item of the checklist and no row for anything else

#### Scenario: The result table is in the Epic

- **WHEN** the Epic is read after the local walk
- **THEN** it holds a table with one row per item of the checklist and each row's result: pass, fail, or `not walked` for an item marked `answering user endpoint`

#### Scenario: A console error fails the item

- **WHEN** the browser logs a console error while an item is walked
- **THEN** that item's row in the result table says fail

#### Scenario: A fixed item is walked again

- **WHEN** an item failed, its fix has merged and the item is walked again
- **THEN** its row in the result table carries the result of the second walk, with evidence of it in `.run/ui-evidence/regression/`

### Requirement: A failed item of the local walk becomes an issue and holds the acceptance deployment

Every item that fails in the local walk SHALL become one GitHub issue, named in the item's row of the result table. The acceptance deployment SHALL wait until each failed item is fixed, and passes when walked again, or the owner has waived it in the Epic. An agent SHALL NOT waive an item.

#### Scenario: One issue per failure

- **WHEN** three items fail in the local walk
- **THEN** three issues exist, and each failed row of the result table in the Epic links its issue

#### Scenario: An open failure holds the deployment

- **WHEN** a failed item's issue is open and the Epic holds no waiver by the owner for it
- **THEN** the Epic holds no result of the acceptance walk and no tick of the owner's acceptance
- **AND** a deployment an agent made to the acceptance server meanwhile ended at `pnpm deploy:status` and is not the acceptance deployment ("The acceptance deployment waits for the owner's preconditions")

#### Scenario: A fixed failure releases the deployment

- **WHEN** every failed item's issue is closed by a merged fix, and the item passes when walked again
- **THEN** the local walk no longer holds the acceptance deployment

#### Scenario: A waiver is the owner's

- **WHEN** a failed item is not fixed and the owner writes in the Epic that it is waived
- **THEN** that item no longer holds the acceptance deployment
- **AND** a waiver written by an agent does not count

### Requirement: The walks do not replace the Playwright suite

The two walks SHALL be the acceptance evidence of the acceptance deployment and nothing more. They SHALL NOT replace the Playwright suite: this change SHALL remove, skip or weaken no test under `e2e/`, and `pnpm e2e` SHALL stay the verification of a UI change.

#### Scenario: The suite is untouched

- **WHEN** the diff of this change over `e2e/` and `playwright.config.ts` is taken
- **THEN** no test is removed or skipped

#### Scenario: The e2e job still gates the merge

- **WHEN** `.github/workflows/ci.yml` is read after this change
- **THEN** the job that runs the Playwright suite is still aggregated by `All checks passed`

#### Scenario: The Verification Matrix still names Playwright

- **WHEN** the `Web page / UI` row of the Verification Matrix in `AGENTS.md` is read after this change
- **THEN** its command is `pnpm e2e`, as before

### Requirement: The acceptance deployment waits for the owner's preconditions

The Epic SHALL hold the owner's preconditions as a checklist. No deployment to the acceptance server, the acceptance deployment included, SHALL start while one of them is unticked:

- the SSH destination of the acceptance server is in `deploy/target.conf`;
- the acceptance server is amd64 and has Docker Engine with the compose plugin, usable by the SSH user without `sudo`, and that user can create or write the deployment directory (`production-deployment` "preflight runs seven checks and changes nothing");
- `DMXAPI_KEY` is exported in the shell that starts the agent's session, the key is metered and its spending cap is set (`deployment-authorisation` "The spending cap stays a precondition for a metered platform key"): one item;
- the owner has told the agent the DMXAPI protocol, base URL and model name, and the administrator's username.

The checklist SHALL hold ticks only. The owner ticks each item; an agent SHALL NOT tick one. The Epic SHALL hold none of the values behind the items: no SSH destination and no address of the acceptance server, no key, and no protocol, base URL, model name or administrator's username. The last four are plain settings (`production-deployment` "Seven keys are secret keys and ten are plain settings"): the owner tells them to the agent in the session, and the agent writes them in a command, but the Epic still holds none of them.

The checklist SHALL hold no item for an order to deploy. The standing authorisation covers a deployment to the acceptance server (`deployment-authorisation` "Agents deploy to the acceptance server under the owner's standing authorisation until this change is archived"), and the agent waits for no order beyond it.

The DMXAPI key SHALL reach the acceptance server only through `pnpm deploy:secrets set` with `--from-env DMXAPI_KEY` ("The acceptance deployment is the agent's steps in one session"). It SHALL pass through neither the Epic nor the conversation of the session.

A deployment to the acceptance server SHALL also wait for:

- the merge of tasks 1.1 and 1.3, the proposed records and the rewritten rules;
- the merge of tasks 1.4a and 1.4b, the removed preconditions.

No `pnpm deploy:*` command SHALL reach the acceptance server before those four tasks have merged and every precondition is ticked. As soon as they have and it is, the standing authorisation takes effect and allows a deployment there.

The acceptance deployment, the one the owner accepts, SHALL wait for one thing more: the local walk and its failed items ("A failed item of the local walk becomes an issue and holds the acceptance deployment"). A deployment an agent makes to the acceptance server before that is not the acceptance deployment:

- it SHALL be accepted by `pnpm deploy:status`: the command exits 0, the running tag is the one deployed and the health answer is `ok`;
- it SHALL have no walk: the agent registers no account and walks no item of the checklist;
- the owner is not asked to accept it, and the Epic holds no result of an acceptance walk for it.

Supplying the preconditions is the owner's: it is a checklist item of the Epic, not an implementation issue.

#### Scenario: An unticked precondition holds the deployment

- **WHEN** the Epic's checklist has every item ticked except the one on the plain settings and the administrator's username
- **THEN** no `pnpm deploy:*` command has reached the acceptance server, and the Epic holds no result of the acceptance walk

#### Scenario: A key without its cap holds the deployment

- **WHEN** the item on `DMXAPI_KEY`, its metering and its spending cap is unticked
- **THEN** no `pnpm deploy:*` command has reached the acceptance server, and the Epic holds no result of the acceptance walk

#### Scenario: The checklist holds no order

- **WHEN** the Epic's checklist of preconditions is read
- **THEN** it holds the four items above and no item for an order to deploy

#### Scenario: The agent deploys without an order

- **WHEN** every item of the checklist is ticked, tasks 1.1, 1.3, 1.4a and 1.4b have merged, the local walk holds nothing, and the owner has given no order to deploy in the session
- **THEN** the agent carries out the acceptance deployment under the standing authorisation

#### Scenario: A deployment before the local walk is accepted by status

- **WHEN** every item of the checklist is ticked, tasks 1.1, 1.3, 1.4a and 1.4b have merged, the local walk has not ended, and an agent deploys to the acceptance server by the runbook
- **THEN** the deployment is allowed, and its last command is `pnpm deploy:status`, which prints the deployed tag and the health answer `ok` and exits 0
- **AND** the agent registers no account and walks no item of the checklist, and the Epic holds no result of an acceptance walk

#### Scenario: The acceptance deployment waits for the local walk

- **WHEN** every item of the checklist is ticked, the four tasks have merged and a failed item of the local walk is neither fixed nor waived
- **THEN** no acceptance walk has run, and the Epic holds no tick of the owner's acceptance

#### Scenario: The checklist holds ticks only

- **WHEN** the Epic's checklist of preconditions is read
- **THEN** each precondition is an item the owner ticks
- **AND** the Epic holds none of the values behind them: no SSH destination, no address of the acceptance server, no protocol, base URL or model name, and no administrator's username
- **AND** the Epic holds no key, no password and no other secret value

#### Scenario: The authorisation is not in effect before its tasks merge

- **WHEN** the pull request of task 1.1 or of task 1.3 is not merged
- **THEN** no `pnpm deploy:*` command has reached the acceptance server
- **AND** neither the Epic nor a pull request of this change holds the output of a command that an agent ran against the acceptance server before both had merged

#### Scenario: The removed preconditions merge first

- **WHEN** the pull request of task 1.4a or of task 1.4b is not merged
- **THEN** no `pnpm deploy:*` command has reached the acceptance server, and the Epic holds no result of the acceptance walk

### Requirement: The acceptance deployment is the agent's steps in one session

An agent SHALL carry out the acceptance deployment in one session, with the commands of the development machine, in this order:

1. `pnpm deploy:build`;
2. `pnpm deploy:bundle`;
3. `pnpm deploy:ship`;
4. `pnpm deploy:secrets init`;
5. `pnpm deploy:secrets set`, once for each of:
   - `SITE_ADDRESS`, with the value `localhost`;
   - `LISTEN`, with the value `loopback:<port>`, where `<port>` is the `DEPLOY_TUNNEL_PORT` of the target file, the port that `pnpm deploy:tunnel` forwards;
   - the plain settings the owner told the agent, that is the protocol, the base URL, the model name and `ADMIN_USERNAME`, each with a value argument;
   - the API key of that protocol, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, with `--from-env DMXAPI_KEY` and no value;
6. `pnpm deploy:secrets list`;
7. `pnpm deploy:preflight`, which runs after the settings are written so that its port check reads `LISTEN`;
8. `pnpm deploy:load`;
9. `pnpm deploy:up`;
10. `pnpm deploy:status`;
11. `pnpm deploy:ca <file>`;
12. the acceptance walk through `pnpm deploy:tunnel` ("The smoke subset is walked on the acceptance server through the tunnel").

What each command does is defined in `production-deployment`. Each command from step 3 to step 11 runs over the `ssh` transport against the acceptance server.

A tag is bundled once (`production-deployment` "deploy:bundle writes the bundle and its checksum file"). When `deploy/out/` already holds the bundle of the current commit's tag, as after a rehearsal or an earlier deployment of that commit, steps 1 and 2 SHALL be left out and the deployment SHALL start at step 3 with the bundle that is there. The agent SHALL NOT remove that bundle to write it again.

A session that ends with no failed step SHALL be continued by a later one, under the same authorisation and without an order of the owner, with the remaining steps in the order above.

The session SHALL hold no wait for the owner between `pnpm deploy:secrets init` and `pnpm deploy:secrets list`: the owner runs no `set` of their own, and the Epic holds no item for one.

The agent SHALL write a plain setting with the value the owner told it and SHALL NOT invent one. The agent SHALL NOT print or expand `DMXAPI_KEY`: the command for the API key names two variables and no value.

The agent SHALL run nothing against the acceptance server that the runbook `docs/engineering/deployment.md` does not name. When a step fails, the agent SHALL do only what the rule for a failed command says (`deployment-authorisation` "An agent opens no shell on a server beyond the commands and changes nothing outside the deployment directory"): it stops, runs `pnpm deploy:status`, reports to the owner and goes on only as the owner says.

When the variable that `--from-env` names is unset or empty, `set` refuses, takes the value from no other source and changes nothing (`production-deployment` "The deploy:secrets set wrapper sends the value on standard input"). That is a failed step. The agent SHALL NOT ask for the secret value in the conversation.

The session's log SHALL hold no secret value: no command line in it SHALL hold a value for a secret key, and the conversation SHALL hold no request for one.

The acceptance deployment is the evidence of three things that neither `pnpm test:deploy` nor the rehearsal proves (`production-deployment` "The rehearsal proves the whole deployment locally"): the `ssh` transport against a real server; loading the images into a daemon that never pulled them; and, by the owner's generation ("The owner accepts the acceptance deployment through a tunnel"), an event stream through Caddy with a real model. None SHALL be reported as proven before it.

The Epic SHALL record the running tag and the health answer that `pnpm deploy:status` printed. Nothing the agent posts in the Epic, in an issue or in a pull request SHALL hold the SSH destination or the address of the acceptance server. Nothing it posts in the Epic SHALL hold one of the plain settings the owner told it.

#### Scenario: The steps run in order

- **WHEN** the log of the session is read
- **THEN** it holds the twelve steps in the order above: `pnpm deploy:build`, `pnpm deploy:bundle` and `pnpm deploy:ship` before `pnpm deploy:secrets init`, `pnpm deploy:preflight` after `pnpm deploy:secrets list`, and `pnpm deploy:load` between `pnpm deploy:preflight` and `pnpm deploy:up`

#### Scenario: A tag that is already bundled is shipped as it is

- **WHEN** `deploy/out/` holds the bundle and the checksum file of the current commit's tag before the session starts
- **THEN** the session's log starts at `pnpm deploy:ship`, holds no `pnpm deploy:build` and no `pnpm deploy:bundle`, and no command removed either file
- **AND** the bundle that `pnpm deploy:ship` copied is the one that was there

#### Scenario: The deployment ends healthy on the loopback address

- **WHEN** the steps have run with `DEPLOY_TUNNEL_PORT=8443` and `pnpm deploy:status` runs
- **THEN** it exits 0 and prints the running tag, which is the tag of the shipped bundle's `MANIFEST` and the first 12 characters of the commit that `pnpm deploy:build` built from, and the health answer `ok`
- **AND** the one published address it prints is `127.0.0.1:8443`
- **AND** the Epic records that tag and that health answer

#### Scenario: The SSH transport carries every step on the server

- **WHEN** the log of the session is read
- **THEN** every command from `pnpm deploy:ship` to `pnpm deploy:ca` ran over the `ssh` transport against the acceptance server and exited 0

#### Scenario: The images are loaded into a daemon that never pulled them

- **WHEN** `pnpm deploy:load` and `pnpm deploy:up` have run against the acceptance server
- **THEN** the stack runs from the three tags that `load` restored from `images.tar`, and no command of the session pulled an image on the acceptance server

#### Scenario: Nothing is reported as proven before the deployment

- **WHEN** the Epic and the pull requests of this change are read before the acceptance deployment
- **THEN** none reports the `ssh` transport against a real server, the load into a daemon that never pulled the images, or an event stream through Caddy with a real model as proven

#### Scenario: Nothing outside the runbook

- **WHEN** the log of the session is read
- **THEN** every command that reached the acceptance server is a `pnpm deploy:*` command that the runbook's section on the acceptance server names, or a request of the acceptance walk through the tunnel

#### Scenario: deploy:ca is a step of the deployment

- **WHEN** the log of the session is read
- **THEN** `pnpm deploy:ca <file>` ran after `pnpm deploy:status` showed a healthy stack and before the acceptance walk began
- **AND** the file it wrote is the one the walk's chain check uses

#### Scenario: No wait after init

- **WHEN** the Epic and the log of the session are read
- **THEN** the Epic holds no item for `set` calls of the owner's own, and the agent ran `pnpm deploy:secrets list` after its own `set` commands without waiting for a tick

#### Scenario: The API key is named and never shown

- **WHEN** the owner named the OpenAI protocol and the log of the session is read
- **THEN** the API key was written by `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`
- **AND** no line of the log prints or expands `DMXAPI_KEY`

#### Scenario: A plain setting is written with a value argument

- **WHEN** the log of the session is read
- **THEN** `SITE_ADDRESS`, `LISTEN`, `ADMIN_USERNAME` and the other plain settings were each written by `pnpm deploy:secrets set <KEY> <value>`
- **AND** no value of them is in the Epic

#### Scenario: A missing variable stops the deployment

- **WHEN** `DMXAPI_KEY` is unset or empty in the shell of the session and the agent runs `pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`
- **THEN** the command exits non-zero with one line and the secrets file is unchanged
- **AND** the agent handles it as a failed step: it reports that line to the owner and goes on only as the owner says
- **AND** the agent asks for no value in the conversation

#### Scenario: A failed step is not improvised around

- **WHEN** `pnpm deploy:up` exits non-zero during the acceptance deployment
- **THEN** the agent runs `pnpm deploy:status`, reports its output and the failed command's line to the owner, and runs no other command against the acceptance server until the owner says how to go on
- **AND** the agent reads no log on the acceptance server and opens no shell there
- **AND** the Epic lists no result of the acceptance walk

#### Scenario: The log holds no secret value

- **WHEN** the log of the session is read
- **THEN** no command line holds a value for a secret key of the secrets file
- **AND** no line holds a secret value: a password, a database URL that carries one, the value of `PROVIDER_KEY_ENCRYPTION_SECRET` or an API key
- **AND** the agent asked the owner for no secret value in the conversation, and printed or expanded no variable that holds one

#### Scenario: The Epic names no server and no setting

- **WHEN** the Epic, the issues and the pull requests of this change are read after the acceptance deployment
- **THEN** none holds the SSH destination or the address of the acceptance server
- **AND** the Epic holds none of the protocol, base URL, model name and administrator's username that the owner told the agent

#### Scenario: A later session needs no order

- **WHEN** the session ends, with no step failed, before `pnpm deploy:status` has shown a healthy stack
- **THEN** a later session goes on by the runbook under the standing authorisation, without an order of the owner, and runs the remaining steps in the order above

### Requirement: The smoke subset is walked on the acceptance server through the tunnel

After `pnpm deploy:status` has shown a healthy stack and `pnpm deploy:ca` has written the root certificate, the agent SHALL open the tunnel with `pnpm deploy:tunnel` and SHALL walk the smoke subset, and no other item, with `agent-browser` against `https://localhost:<port>`, where `<port>` is the tunnel's port. The walk runs in the session of the deployment, under the standing authorisation.

- The walk SHALL reach the app through the tunnel only. It SHALL send no request to another address of the acceptance server.
- The browser of the walk SHALL run in an isolated profile and SHALL accept the site's certificate only through the root certificate in the file `pnpm deploy:ca` wrote. Either that file is the only root added to the profile, or, where the browser takes no root for one profile, the served chain is first verified against that file as the only trusted root, which is the chain check below, and the browser is then started with a pin on the public key of a certificate of that verified chain. It SHALL NOT run with an option that accepts every certificate, and the walk SHALL change no trust store of the development machine. A page whose certificate is not accepted this way therefore fails to load, and fails the walk at its first page.
- The walk SHALL register a fresh account named `smoke-<UTC time as yyyymmddThhmmssZ>`, with a random password that the agent does not store. The agent SHALL register no other account.
- The walk SHALL delete every map it created.
- The account SHALL stay: MindSprout has no account deletion. The runbook lists the smoke accounts on the acceptance server under its Known Limitations (`production-deployment` "The runbook covers the development machine and links to the operator's document").
- The agent SHALL check that the certificate served at `https://localhost:<port>` chains to the root certificate in the file that `pnpm deploy:ca` wrote (`production-deployment` "ca prints Caddy's root certificate").
- A console error SHALL fail the item it occurs in.
- Evidence of every smoke item SHALL be written to `.run/ui-evidence/regression-acceptance/`.
- The agent SHALL send no request to an AI model: the platform key is a paid one, and the standing authorisation does not cover spending it (`deployment-authorisation` "Agents deploy to the acceptance server under the owner's standing authorisation until this change is archived"). AI on the acceptance server is the owner's check ("The owner accepts the acceptance deployment through a tunnel").

The Epic SHALL hold the result table of the walk, one row per smoke item, and the output of the chain check.

A failed item SHALL become one GitHub issue and SHALL be reported to the owner. The deployment SHALL stay up: the agent stops nothing. Stopping the stack is the owner's decision and the owner's own action, with `docker compose down` as the operator's document describes; the data volume stays.

After the fix of a failed item is deployed to the acceptance server, the agent SHALL walk that item again there, through the tunnel. It SHALL use a new smoke account, named and kept as the first, because the first one's password was not stored; a smoke account for such a walk is the only other account the agent may register. The agent SHALL NOT walk the rest of the smoke subset again.

#### Scenario: Only the smoke subset is walked

- **WHEN** the acceptance walk has ended and the Epic is read
- **THEN** it lists a result for every item of the smoke subset and for no other item

#### Scenario: The walk goes through the tunnel

- **WHEN** the acceptance walk runs with `DEPLOY_TUNNEL_PORT=8443`
- **THEN** `pnpm deploy:tunnel` is open, and every page the browser loads is under `https://localhost:8443`
- **AND** the log of the session holds no request of the walk to another address

#### Scenario: The account is fresh and its password is not kept

- **WHEN** the acceptance walk starts at 09:30:00 UTC on 2026-12-12
- **THEN** the account `smoke-20261212T093000Z` exists on the acceptance server after it
- **AND** the Epic, the evidence and the session's log name that username and hold no password

#### Scenario: The agent registers the smoke account only

- **WHEN** the log of the session is read after the acceptance walk
- **THEN** the agent registered one account, the smoke account, and none under `ADMIN_USERNAME`

#### Scenario: The maps are deleted

- **WHEN** the library of the smoke account is opened as the last step of the walk
- **THEN** it lists no map

#### Scenario: The account stays

- **WHEN** the acceptance walk has ended
- **THEN** the smoke account still exists on the acceptance server and no step of the walk tried to delete it

#### Scenario: The evidence is in its own directory

- **WHEN** the acceptance walk has ended and `.run/ui-evidence/regression-acceptance/` is listed
- **THEN** it holds evidence of every item of the smoke subset

#### Scenario: The certificate chains to the fetched root

- **WHEN** `pnpm deploy:ca /tmp/ms-root.crt` has run and the certificate served at `https://localhost:8443` through the tunnel is verified with `/tmp/ms-root.crt` as the only trusted root
- **THEN** the verification succeeds, and its output is in the Epic

#### Scenario: The browser accepts the certificate through the fetched root only

- **WHEN** the browser of the acceptance walk is started
- **THEN** it runs in a profile of its own and accepts the certificate served through the tunnel through the file `pnpm deploy:ca` wrote: as the profile's only added root, or by a pin taken from the chain that the chain check verified against that file
- **AND** no option accepts every certificate, and no trust store of the development machine has changed
- **AND** started the same way from another root certificate, or with a pin that is not of the served chain, it fails to load `https://localhost:8443`, and the Epic holds that check

#### Scenario: A certificate that does not chain fails the walk

- **WHEN** the certificate served through the tunnel does not chain to the root certificate in the fetched file
- **THEN** the first page load of the walk fails and no item is walked
- **AND** the Epic records the chain check as failed, with its output

#### Scenario: A console error fails the smoke item

- **WHEN** the browser logs a console error while a smoke item is walked
- **THEN** that item's result in the Epic says fail

#### Scenario: A failed item is an issue, reported, and the stack stays up

- **WHEN** a smoke item fails
- **THEN** one issue exists for it, its result in the Epic links the issue, and the agent's report to the owner in the session names it
- **AND** the agent ran no command that stops the stack or starts another tag, and `pnpm deploy:status` still prints the deployed tag

#### Scenario: A failed item is walked again after its fix is deployed

- **WHEN** one smoke item failed in the acceptance walk of tag `A`, its fix has merged and tag `B`, which holds the fix, is deployed to the acceptance server
- **THEN** the agent walks that item again through the tunnel, with a new account named `smoke-<UTC time as yyyymmddThhmmssZ>`, and the item's result in the Epic carries the result of the second walk
- **AND** no other item of the smoke subset is walked again

#### Scenario: No AI request by the agent

- **WHEN** the log of the session is read
- **THEN** the agent sent no generation, Grow, Import or Chat request through the tunnel

### Requirement: The owner accepts the acceptance deployment through a tunnel

The acceptance deployment SHALL be accepted by the owner, and only by the owner, through an SSH tunnel of their own, with these steps recorded as a checklist in the Epic:

1. the owner registers the account named by `ADMIN_USERNAME`, which makes it the administrator (`account-auth` "The administrator is the account named by ADMIN_USERNAME", from `m6-export-and-history`);
2. the owner runs one generation with DMXAPI. This one generation is also the proof that an event stream passes through Caddy with a real model;
3. the owner ticks the Epic.

An agent SHALL NOT tick any of them, SHALL NOT register that account and SHALL NOT run that generation.

The administrator's registration is part of this acceptance and no gate before the acceptance walk. Nobody else can take the administrator's name first: the stack listens on the loopback address only and is reached through an SSH tunnel (`production-deployment` "Caddy listens on every interface or on loopback only, as LISTEN says"), so only the owner and agents reach the address, and an agent registers its smoke account only.

#### Scenario: The acceptance checklist is in the Epic

- **WHEN** the Epic is read after the acceptance walk has ended
- **THEN** it holds the three steps as a checklist for the owner
- **AND** the checklist names the variable `ADMIN_USERNAME` and not its value

#### Scenario: The walk does not wait for the administrator

- **WHEN** `pnpm deploy:ca` has run and no account is registered under `ADMIN_USERNAME`
- **THEN** the agent starts the acceptance walk, and the Epic holds no item for the administrator's registration that the walk waits for

#### Scenario: The owner's registration makes the administrator

- **WHEN** the owner opens the app through a tunnel of their own after the acceptance walk and registers under `ADMIN_USERNAME`
- **THEN** the registration succeeds and that account is the administrator
- **AND** the owner ticks the registration item

#### Scenario: A generation that streams is the proof

- **WHEN** the owner generates a map from one topic through the tunnel with DMXAPI and the generation completes
- **THEN** the owner ticks the generation item, and the agent runs no other check of an event stream through Caddy

#### Scenario: Without the tick nothing closes

- **WHEN** the owner has not ticked the acceptance in the Epic
- **THEN** the Epic holds no record of a hand-over ("The accepted bundle is handed over for production")
- **AND** the closing task is not started: the decision records stay proposed, the 验收 cell of the M6 row of PRD §8 and README's M6 line are unchanged, and the change is not archived

### Requirement: The accepted bundle is handed over for production

After the owner's acceptance the agent SHALL record in the Epic the tag and the SHA-256 of the bundle that was deployed, and SHALL tell the owner where the two files are: `deploy/out/mindsprout-<tag>.tar` and `deploy/out/mindsprout-<tag>.tar.sha256` (`production-deployment` "deploy:bundle writes the bundle and its checksum file").

- The bundle handed over SHALL be the bundle that was deployed and accepted: the file that `pnpm deploy:ship` copied to the acceptance server, of the tag that was running when the owner ticked the acceptance. A walk that failed, a fix and a later deployment move it to the later tag: the bundle of an earlier tag SHALL NOT be handed over.
- That bundle, and no rebuilt one, goes to production. From its `pnpm deploy:ship` until the owner's tick on the hand-over, no `pnpm deploy:bundle` SHALL write that tag's two files again. The command enforces it: it refuses a tag whose bundle is in `deploy/out/` (`production-deployment` "deploy:bundle writes the bundle and its checksum file"). An agent SHALL NOT remove either file in that time.
- The SHA-256 in the Epic SHALL be the SHA-256 of the file in `deploy/out/` and the value its checksum file holds.
- The owner SHALL tick the hand-over in the Epic. An agent SHALL NOT tick it. Carrying the two files to production is the owner's.
- That neither file is committed is `production-deployment` "deploy:bundle writes the bundle and its checksum file".

#### Scenario: The hand-over follows the acceptance

- **WHEN** the owner has not ticked the acceptance in the Epic
- **THEN** the Epic holds no tag and no SHA-256 of a bundle handed over, and no tick on the hand-over

#### Scenario: The Epic records the tag and the checksum

- **WHEN** the owner has accepted the deployment of tag `0123456789ab` and the Epic is read after the hand-over
- **THEN** it holds the tag `0123456789ab` and the 64 hexadecimal characters of the bundle's SHA-256
- **AND** the agent's report to the owner in the session names `deploy/out/mindsprout-0123456789ab.tar` and `deploy/out/mindsprout-0123456789ab.tar.sha256`

#### Scenario: The recorded tag is the accepted one

- **WHEN** the tag in the Epic's hand-over record is compared with the tag that `pnpm deploy:status` printed for the deployment the owner accepted
- **THEN** the two are the same

#### Scenario: A fix moves the hand-over to the later tag

- **WHEN** the acceptance walk of tag `A` failed an item, its fix merged, tag `B` was deployed, and the owner ticked the acceptance while tag `B` was running
- **THEN** the tag and the SHA-256 in the Epic's hand-over record are those of the bundle of tag `B`
- **AND** the bundle of tag `A` is not the one handed over

#### Scenario: The recorded checksum is the file's

- **WHEN** the SHA-256 of `deploy/out/mindsprout-0123456789ab.tar` is computed at the hand-over
- **THEN** it is the value in the Epic and the value in `deploy/out/mindsprout-0123456789ab.tar.sha256`

#### Scenario: No rebuilt bundle is handed over

- **WHEN** the log of the sessions between the `pnpm deploy:ship` of the accepted bundle and the owner's tick on the hand-over is read
- **THEN** no `pnpm deploy:bundle` wrote the files of that tag again, and no command removed either of them

#### Scenario: The hand-over tick is the owner's

- **WHEN** the agent has recorded the tag and the SHA-256 in the Epic
- **THEN** the hand-over item is unticked until the owner ticks it, and a tick by an agent does not count

### Requirement: This change holds no production deployment and no walk in production

Production SHALL be deployed on site after M6, from the handed-over bundle, by the operator's document, on the owner's order there (`deployment-authorisation` "An agent deploys to production only on the owner's order and only by the operator's document and the bundle's commands"). This change SHALL hold:

- no task for the production deployment;
- no walk in production. The person on site has an acceptance of their own, which differs from the owner's on the acceptance server. The operator's document gives it, and what it holds is `production-deployment` "The operator's document is the one home for every step on a server";
- no evidence of the production deployment: neither the Epic nor `.run/ui-evidence/` holds an output or a result from production.

The closing task and the archive SHALL NOT wait for the production deployment.

The acceptance deployment proves the path production takes: the same bundle and the same bundle commands. It SHALL NOT be reported as proof of production itself. What this change does not prove for production, and where that is listed, is `production-deployment` "The rehearsal proves the whole deployment locally".

#### Scenario: No task deploys to production

- **WHEN** `tasks.md` of this change is read
- **THEN** no task runs a command on the production server and no task walks the checklist there

#### Scenario: No evidence from production

- **WHEN** the Epic and `.run/ui-evidence/` are read when the change archives
- **THEN** the Epic holds no output of a bundle command run in production and no walk result from production
- **AND** the walks' evidence is in `.run/ui-evidence/regression/` and `.run/ui-evidence/regression-acceptance/` and in no directory for production

#### Scenario: The change closes without production

- **WHEN** the owner has ticked the hand-over and production is not deployed
- **THEN** the closing task may run and the change may archive

#### Scenario: The acceptance server's evidence is not production's

- **WHEN** the Epic and the pull request of the closing task are read
- **THEN** neither states that production is deployed or verified
- **AND** neither reports the listen mode without `LISTEN`, the HTTP redirect, a site address other than `localhost` or the intranet model endpoint as proven by a deployment

### Requirement: A later deployment is accepted by deploy:status

A deployment to the acceptance server after the acceptance deployment, that is an upgrade, a key update or going back, SHALL be accepted by `pnpm deploy:status`: the command exits 0, the running tag is the one deployed and the health answer is `ok` (`production-deployment` "status reports the running deployment"). This change specifies no walk for a later deployment, except that an item that failed in the acceptance walk is walked again after the deployment of its fix ("The smoke subset is walked on the acceptance server through the tunnel"); the acceptance walk belongs to the acceptance deployment. So a smoke account is left once per acceptance walk and once per walk of fixed items, not once per deployment. A deployment made before the acceptance deployment is accepted the same way ("The acceptance deployment waits for the owner's preconditions").

A later deployment SHALL follow the order that the runbook's section on a later deployment gives for its kind and SHALL end at `pnpm deploy:status` (`production-deployment` "The runbook covers the development machine and links to the operator's document"):

- an upgrade: `pnpm deploy:build`, `pnpm deploy:bundle`, `pnpm deploy:ship`, `pnpm deploy:load`, `pnpm deploy:up`, `pnpm deploy:status`;
- a key update: `pnpm deploy:secrets set`, `pnpm deploy:up`, `pnpm deploy:status`;
- going back: `pnpm deploy:up --tag <previous tag>`, `pnpm deploy:status`.

When that `pnpm deploy:status` does not exit 0, the deployment is not accepted. That and a failed step are handled as "The acceptance deployment is the agent's steps in one session" says for a failed step. In production the operator's document gives a later deployment the same acceptance: its upgrade section ends at `status` (`production-deployment` "The operator's document is the one home for every step on a server").

This change makes a later deployment to the acceptance server only when one is needed: the fix of a failed smoke item, or a key update. It makes none to prove the orders, because an upgrade moves the tag that is accepted and handed over. That the three orders work as written is proven with the `local` transport (`production-deployment` "The runbook covers the development machine and links to the operator's document").

#### Scenario: An upgrade ends at deploy:status

- **WHEN** tag `B` is deployed over tag `A` on the acceptance server
- **THEN** the commands are those of the runbook's order for an upgrade, and the last is `pnpm deploy:status`, which prints the tag `B` and the health answer `ok` and exits 0
- **AND** no account is registered and no item of the checklist is walked, when the upgrade does not deploy the fix of a failed item

#### Scenario: A status that does not exit 0 accepts nothing

- **WHEN** the `pnpm deploy:status` that ends a later deployment exits 1
- **THEN** the deployment is not accepted: the agent reports the output to the owner, runs nothing else against the acceptance server and goes on only as the owner says

#### Scenario: Smoke accounts number one per walk

- **WHEN** the logs of the sessions from the acceptance deployment to the hand-over are read
- **THEN** every later deployment in them ended at a `pnpm deploy:status` that exited 0 with the deployed tag
- **AND** the accounts agents registered on the acceptance server number one for the acceptance walk and one for each second walk of a fixed item, and a deployment that carried no fix registered none

### Requirement: The change archives last

`openspec archive m6-intranet-release --yes` SHALL run only after the hand-over, which follows the owner's acceptance, and after `m6-ui-foundation` and `m6-export-and-history` have archived. It is part of the closing task, with that task's edits to the decision records, PRD and README (`deployment-authorisation` "The records are proposed first and implemented by the closing task" and "PRD and README state the accepted deployment and the hand-over as M6 only after the hand-over").

#### Scenario: An earlier change is still open

- **WHEN** `openspec/changes/m6-ui-foundation/` or `openspec/changes/m6-export-and-history/` still exists outside `openspec/changes/archive/`
- **THEN** `m6-intranet-release` is not archived

#### Scenario: The acceptance is missing

- **WHEN** both earlier M6 changes have archived and the owner has not ticked the acceptance in the Epic
- **THEN** `m6-intranet-release` is not archived

#### Scenario: The hand-over is missing

- **WHEN** both earlier M6 changes have archived, the owner has ticked the acceptance and has not ticked the hand-over
- **THEN** the closing task is not started and `m6-intranet-release` is not archived

#### Scenario: The specs are valid after the archive

- **WHEN** `openspec archive m6-intranet-release --yes` has run after the conditions hold
- **THEN** `openspec validate --specs --strict` exits 0, and `openspec/specs/` holds `deployment-authorisation`, `production-deployment` and `release-regression`
