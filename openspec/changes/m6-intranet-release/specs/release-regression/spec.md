## Purpose

Check the whole product before and after the first deployment: a checklist of every user-visible behaviour of M1–M6, walked once locally and once, as a no-AI subset, on the intranet, and the gate, the evidence and the owner's acceptance of the first deployment.

"The Epic" is the Epic of this change. The task numbers are those of this change's `tasks.md`. A section of `AGENTS.md` named here means that section where task 1.2 left it: in `AGENTS.md`, or in a document it links. A step of the first deployment is one of the commands of "The first deployment is the runbook's steps in one session"; a read-only `deploy:*` command that the owner orders alone (`deployment-authorisation` "An agent deploys to production only on the owner's order and only by the runbook and the scripts") is not one.

## ADDED Requirements

### Requirement: The regression checklist lists every user-visible behaviour of M1–M6

`docs/regression-checklist.md` SHALL list every user-visible behaviour of M1–M6, one item per behaviour. The items SHALL be grouped by the capabilities in `openspec/specs/`, each group under the capability's name. Every capability in `openspec/specs/` that has a user-visible requirement SHALL have at least one item. A requirement is user-visible when one of its scenarios is observed by a person in the browser.

Each item SHALL carry:

- its steps;
- the expected result;
- one mark, AI or no-AI: an item is AI when a step of it sends a request to an AI model;
- whether it belongs to the smoke subset ("The smoke subset is the no-AI items that need no seeded data").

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
- **THEN** it has steps, an expected result, exactly one of the marks AI and no-AI, and a mark that says whether it is in the smoke subset

#### Scenario: The document passes the docs gate

- **WHEN** `pnpm docs:check` runs with `docs/regression-checklist.md` present
- **THEN** it exits 0, and the document holds a `## Known Limitations` section

### Requirement: The smoke subset is the no-AI items that need no seeded data

The smoke subset SHALL be exactly the items that are marked no-AI and need no seeded data. An item needs seeded data when its steps cannot be carried out by a freshly registered account through the user interface alone. An item marked AI SHALL NOT be in the smoke subset.

#### Scenario: An AI item is never in the subset

- **WHEN** an item is marked AI
- **THEN** it is not marked as part of the smoke subset

#### Scenario: A no-AI item that needs seeded data is not in the subset

- **WHEN** an item is marked no-AI and its steps need an account, a map or a stored key that exists before the walk begins
- **THEN** it is not marked as part of the smoke subset

#### Scenario: Every other no-AI item is in the subset

- **WHEN** an item is marked no-AI and a freshly registered account can carry out its steps through the user interface alone
- **THEN** it is marked as part of the smoke subset

### Requirement: The whole checklist is walked locally before the first deployment

After `m6-ui-foundation` and `m6-export-and-history` have archived, an agent SHALL walk every item of the checklist with `agent-browser` against the local verification server (`pnpm dev:bg`, `verification-server`), which runs the mock provider.

- Every item SHALL be walked at a viewport 1440 px wide, once in the light theme and once in the dark theme.
- Every item whose steps name the narrow layout SHALL be walked at a viewport 390 px wide.
- Evidence of every item SHALL be written to `.run/ui-evidence/regression/`.
- A console error SHALL fail the item it occurs in.
- An item that failed and was fixed SHALL be walked again.
- The result table SHALL be posted in the Epic, one row per item.

The local walk SHALL NOT use a paid AI key.

#### Scenario: The walk does not start before the earlier changes archive

- **WHEN** `openspec/changes/m6-ui-foundation/` or `openspec/changes/m6-export-and-history/` still exists outside `openspec/changes/archive/`
- **THEN** the Epic holds no result table of the local walk, and `.run/ui-evidence/regression/` holds no evidence of it

#### Scenario: Every item is walked in both themes at 1440 px

- **WHEN** the local walk has ended and `.run/ui-evidence/regression/` is listed
- **THEN** it holds evidence of every item of the checklist at a viewport 1440 px wide in the light theme and in the dark theme

#### Scenario: Narrow items are walked at 390 px

- **WHEN** the local walk has ended
- **THEN** `.run/ui-evidence/regression/` holds evidence of every item whose steps name the narrow layout, taken at a viewport 390 px wide

#### Scenario: The server is the verification server with the mock provider

- **WHEN** the local walk runs an item marked AI
- **THEN** the request is answered by the mock provider of the server that `pnpm dev:bg` started, and no paid key is used

#### Scenario: The result table is in the Epic

- **WHEN** the Epic is read after the local walk
- **THEN** it holds a table with one row per item of the checklist and each row's result, pass or fail

#### Scenario: A console error fails the item

- **WHEN** the browser logs a console error while an item is walked
- **THEN** that item's row in the result table says fail

#### Scenario: A fixed item is walked again

- **WHEN** an item failed, its fix has merged and the item is walked again
- **THEN** its row in the result table carries the result of the second walk, with evidence of it in `.run/ui-evidence/regression/`

### Requirement: A failed item of the local walk becomes an issue and holds the first deployment

Every item that fails in the local walk SHALL become one GitHub issue, named in the item's row of the result table. The first deployment SHALL wait until each failed item is fixed, and passes when walked again, or the owner has waived it in the Epic. An agent SHALL NOT waive an item.

#### Scenario: One issue per failure

- **WHEN** three items fail in the local walk
- **THEN** three issues exist, and each failed row of the result table in the Epic links its issue

#### Scenario: An open failure holds the deployment

- **WHEN** a failed item's issue is open and the Epic holds no waiver by the owner for it
- **THEN** no step of the first deployment has reached the server, and the Epic records no deployed commit

#### Scenario: A fixed failure releases the deployment

- **WHEN** every failed item's issue is closed by a merged fix, and the item passes when walked again
- **THEN** the local walk no longer holds the first deployment

#### Scenario: A waiver is the owner's

- **WHEN** a failed item is not fixed and the owner writes in the Epic that it is waived
- **THEN** that item no longer holds the first deployment
- **AND** a waiver written by an agent does not count

### Requirement: The walks do not replace the Playwright suite

The two walks SHALL be the acceptance evidence of the first deployment and nothing more. They SHALL NOT replace the Playwright suite: this change SHALL remove, skip or weaken no test under `e2e/`, and `pnpm e2e` SHALL stay the verification of a UI change.

#### Scenario: The suite is untouched

- **WHEN** the diff of this change over `e2e/` and `playwright.config.ts` is taken
- **THEN** no test is removed or skipped

#### Scenario: The e2e job still gates the merge

- **WHEN** `.github/workflows/ci.yml` is read after this change
- **THEN** the job that runs the Playwright suite is still aggregated by `All checks passed`

#### Scenario: The Verification Matrix still names Playwright

- **WHEN** the `Web page / UI` row of the Verification Matrix in `AGENTS.md` is read after this change
- **THEN** its command is `pnpm e2e`, as before

### Requirement: The first deployment waits for the owner's preconditions and order

The Epic SHALL hold the owner's preconditions as a checklist, and the first deployment SHALL NOT start while one of them is unticked:

- the SSH destination and the site address, in `deploy/target.conf`;
- Docker Engine with the compose plugin on the server, usable by the SSH user without `sudo`, and a deployment directory that this user can create or write (`production-deployment` "deploy:preflight checks the target before a deployment");
- the intranet model's protocol, base URL, model name and key;
- that those values and the administrator's username are ready for `pnpm deploy:secrets set` in one of its two ways (`production-deployment` "deploy:secrets set sends one value on standard input"): exported as `DEPLOY_SECRET_<KEY>` in the shell that will start the agent's session, or at hand for the owner to type in a terminal of their own during the session, after the agent's `pnpm deploy:secrets init` ("The first deployment is the runbook's steps in one session"). The item says that the values are ready, not that a key is set: no key can be set before `init`;
- whether the platform key is metered and, if so, that its spending cap is set (`deployment-authorisation` "The spending cap stays a precondition for a metered platform key"): one item, which the owner ticks when the key is not metered, or when it is metered and its cap is set;
- the chosen `ADMIN_USERNAME`;
- the order to deploy.

The checklist SHALL hold ticks only: the Epic SHALL hold none of the values the owner supplies for it, that is no SSH destination, no site address, no model protocol, base URL, name or key, and no admin username. The owner ticks each item. The model's key SHALL reach the server only through `pnpm deploy:secrets set` (`production-deployment` "deploy:secrets set sends one value on standard input"). It SHALL pass through neither the Epic nor the conversation of the session.

The order SHALL be both the ticked item and the owner's instruction in the session that deploys (`deployment-authorisation` "An agent deploys to production only on the owner's order and only by the runbook and the scripts"). Neither alone is an order.

The first deployment SHALL also wait for:

- the merge of tasks 1.3, 1.4a and 1.4b, the rewritten production rules and the removed preconditions;
- the local walk and its failed items ("A failed item of the local walk becomes an issue and holds the first deployment").

Supplying the preconditions is the owner's: it is a checklist item of the Epic, not an implementation issue.

#### Scenario: An unticked precondition holds the deployment

- **WHEN** the Epic's checklist has every item ticked except `ADMIN_USERNAME`
- **THEN** no step of the first deployment has reached the server, and the Epic records no deployed commit

#### Scenario: A metered key without a cap holds the deployment

- **WHEN** the item on the metered key and its spending cap is unticked
- **THEN** no step of the first deployment has reached the server, and the Epic records no deployed commit

#### Scenario: A tick without the instruction is no order

- **WHEN** every item of the checklist is ticked, the order among them, and the owner has not instructed the agent to deploy in the session
- **THEN** the agent runs no step of the first deployment

#### Scenario: An instruction without the tick is no order

- **WHEN** the owner instructs the agent to deploy in the session and the order item of the checklist is unticked
- **THEN** the agent runs no step of the first deployment

#### Scenario: The checklist holds ticks only

- **WHEN** the Epic's checklist of preconditions is read
- **THEN** each precondition is an item the owner ticks
- **AND** the Epic holds none of the values behind them: no SSH destination, no site address, no model protocol, base URL, name or key, and no admin username
- **AND** the Epic holds no password and no other secret value

#### Scenario: The rules merge first

- **WHEN** the pull request of task 1.3, of task 1.4a or of task 1.4b is not merged
- **THEN** no step of the first deployment has reached the server, and the Epic records no deployed commit

### Requirement: The first deployment is the runbook's steps in one session

On the owner's order an agent SHALL carry out the first deployment in one session, in this order:

1. `pnpm deploy:preflight`;
2. `pnpm deploy:secrets init`;
3. `pnpm deploy:secrets set <KEY>` for each key whose value the owner exported as `DEPLOY_SECRET_<KEY>` (`production-deployment` "deploy:secrets set sends one value on standard input");
4. the wait for the owner's tick on their own `set` calls, defined below;
5. `pnpm deploy:secrets list`, which confirms by name the keys the owner set in a terminal of their own;
6. `pnpm deploy:build`;
7. `pnpm deploy:ship`;
8. `pnpm deploy:up`;
9. `pnpm deploy:status`;
10. `pnpm deploy:ca <file>`;
11. the wait for the owner's registration of the administrator ("The owner registers the administrator before the address is shared");
12. the intranet walk ("The smoke subset is walked on the intranet after the first deployment").

The owner's own terminal comes after `init`. `pnpm deploy:secrets set` refuses while no secrets file exists (`production-deployment` "deploy:secrets set sends one value on standard input"), and `init` creates the file in this session. So step 4 is:

- after `init` and its own `set` commands, the agent SHALL add one item for the owner to the Epic, SHALL tell the owner in the session that `init` has run, and SHALL wait;
- the owner then runs `pnpm deploy:secrets set <KEY>` in a terminal of their own for each key they did not export, and ticks the item. An owner who exported every value ticks it without running anything;
- before that tick the agent SHALL NOT run step 5 or any later step;
- after it the agent SHALL run `pnpm deploy:secrets list`, SHALL report the key names it prints to the owner in the session, and SHALL NOT run `set` for a key the owner set.

The item names no key and holds no value. It is not one of the preconditions of "The first deployment waits for the owner's preconditions and order": it cannot be ticked before `init`, and the agent adds it to the Epic only then. An agent SHALL NOT tick it. That the keys in the file make a valid environment is proven by the environment check of `pnpm deploy:up` (`production-deployment` "deploy:up refuses an invalid environment before it changes anything").

What each script does is defined in `production-deployment`. Every step runs in that one session and under that one order, `pnpm deploy:ca` and the intranet walk included.

The agent SHALL run nothing against the server that the runbook `docs/engineering/deployment.md` does not name. When a step fails, the agent SHALL do only what the runbook says for that failure: it stops, runs `pnpm deploy:status`, reports to the owner and goes on only as the owner says (`deployment-authorisation` "An agent opens no shell on the server beyond the scripts and changes nothing outside the deployment directory").

The session's log SHALL hold no secret value: every `pnpm deploy:secrets set` in it SHALL name its key and hold no value, and the conversation SHALL hold no request for one. The Epic SHALL record the commit that was deployed.

#### Scenario: The deployment ends healthy

- **WHEN** the steps have run and `pnpm deploy:status` runs
- **THEN** it prints the running tag, which is the first 12 characters of the commit deployed, and a healthy stack (`production-deployment` "deploy:status reports the running deployment")
- **AND** the Epic records that commit

#### Scenario: Nothing outside the runbook

- **WHEN** the log of the session is read
- **THEN** every command that reached the server is a `pnpm deploy:*` script named in the runbook's first-deployment section or a step of the intranet walk

#### Scenario: deploy:ca is a step of the deployment

- **WHEN** the log of the session is read
- **THEN** `pnpm deploy:ca <file>` ran after `pnpm deploy:status` showed a healthy stack and before the intranet walk began
- **AND** the file it wrote is the one the walk's chain check uses

#### Scenario: A failed step is not improvised around

- **WHEN** `pnpm deploy:up` exits non-zero during the first deployment
- **THEN** the agent runs `pnpm deploy:status`, reports its output and the failed command's line to the owner, and runs no other command against the server until the owner says how to go on
- **AND** the agent reads no log on the server and opens no shell there
- **AND** the Epic lists no result of the intranet walk

#### Scenario: The log holds no secret value

- **WHEN** the log of the session is read
- **THEN** each `pnpm deploy:secrets set` appears with its key name only: no command line holds a value for a key of the secrets file
- **AND** no line holds a secret value: a password, a database URL that carries one, the value of `PROVIDER_KEY_ENCRYPTION_SECRET` or an API key
- **AND** the agent asked the owner for no value in the conversation, and printed or expanded no variable that holds one

#### Scenario: The agent waits for the owner's own set calls

- **WHEN** `pnpm deploy:secrets init` has run in the session and the Epic's item for the owner's own `set` calls is unticked
- **THEN** the agent has run no `pnpm deploy:secrets list` that confirms a key, no `pnpm deploy:build` and no later step
- **AND** the Epic holds that item, added after `init`, and the agent has told the owner in the session that `init` has run

#### Scenario: A key the owner set is confirmed by name

- **WHEN** the owner ran `pnpm deploy:secrets set OPENAI_API_KEY` in a terminal of their own after the agent's `init`, and ticked the item
- **THEN** the agent runs `pnpm deploy:secrets list` after the tick, finds `OPENAI_API_KEY` among the names, and does not run `set` for that key

#### Scenario: An owner who exported every value ticks without a set call

- **WHEN** the owner exported every value as `DEPLOY_SECRET_<KEY>` before the session, the agent has run `set` for each of those keys, and the owner ticks the item without running `set`
- **THEN** the agent runs `pnpm deploy:secrets list` and goes on to `pnpm deploy:build`

#### Scenario: The item is not a precondition

- **WHEN** the Epic is read before `pnpm deploy:secrets init` has run
- **THEN** its checklist of preconditions holds no item for the owner's own `set` calls, and the first deployment does not wait for one before its first step

#### Scenario: One session

- **WHEN** the session ends before `pnpm deploy:status` has shown a healthy stack
- **THEN** a later session continues only on a new order of the owner (`deployment-authorisation`)

### Requirement: The owner registers the administrator before the address is shared

An account becomes the administrator when it registers under `ADMIN_USERNAME` while no administrator exists (`account-auth` "The administrator is the account named by ADMIN_USERNAME", from `m6-export-and-history`). From `pnpm deploy:up` on, anyone who reaches the site address can register. So the administrator SHALL be registered before anyone else learns the address:

- after `pnpm deploy:ca`, the agent SHALL post the owner's checklist in the Epic ("The owner accepts the first deployment") and SHALL wait;
- the owner SHALL then register the account named by `ADMIN_USERNAME`, before the site address is given to anyone else, and SHALL tick that item in the Epic;
- before that tick the agent SHALL NOT start the intranet walk and SHALL NOT give the site address to anyone.

When the registration is refused because the name is already taken, the deployment SHALL NOT be accepted. What follows is the owner's decision; no agent step repairs it.

#### Scenario: The administrator is registered before the walk

- **WHEN** the Epic is read after the intranet walk
- **THEN** the item for the administrator's registration was ticked by the owner before the first result of the intranet walk was recorded

#### Scenario: No walk without the registration

- **WHEN** `pnpm deploy:status` has shown a healthy stack and the item for the administrator's registration is unticked
- **THEN** the agent has not started the intranet walk, and no `smoke-` account exists on the server

#### Scenario: The name was already taken

- **WHEN** the owner's registration under `ADMIN_USERNAME` is refused because the name is taken
- **THEN** the owner does not tick the item, the agent starts no walk, and the Epic records that the deployment is not accepted

### Requirement: The smoke subset is walked on the intranet after the first deployment

After the first deployment, and after the owner has registered the administrator ("The owner registers the administrator before the address is shared"), an agent SHALL walk the smoke subset, and no other item, with `agent-browser` against the site address. The walk runs in the session of the deployment and under its order.

- The walk SHALL register a fresh account named `smoke-<UTC time as yyyymmddThhmmssZ>`, with a random password that the agent does not store.
- The walk SHALL delete every map it created.
- The account SHALL stay: MindSprout has no account deletion. The runbook lists the accounts left behind as a known limitation (`production-deployment` "The runbook is the one home for how to deploy").
- The agent SHALL check that the certificate served at the site address chains to the root certificate in the file that `pnpm deploy:ca` fetched (`production-deployment` "Caddy serves HTTPS with its internal CA").
- A console error SHALL fail the item it occurs in.
- Evidence of every smoke item SHALL be written to `.run/ui-evidence/regression-intranet/`.
- The agent SHALL send no request to an AI model on the intranet; AI there is the owner's check ("The owner accepts the first deployment").

The Epic SHALL list the result of every smoke item and the output of the chain check.

A failed item SHALL become one GitHub issue and SHALL be reported to the owner. The deployment SHALL stay up: the agent stops nothing. Stopping it is the owner's decision and the owner's own action from the runbook.

#### Scenario: Only the smoke subset is walked

- **WHEN** the intranet walk has ended and the Epic is read
- **THEN** it lists a result for every item of the smoke subset and for no other item

#### Scenario: The account is fresh and its password is not kept

- **WHEN** the intranet walk starts at 09:30:00 UTC on 2026-12-12
- **THEN** the account `smoke-20261212T093000Z` exists on the server after it
- **AND** the Epic, the evidence and the session's log name that username and hold no password

#### Scenario: The maps are deleted

- **WHEN** the library of the smoke account is opened as the last step of the walk
- **THEN** it lists no map

#### Scenario: The account stays

- **WHEN** the intranet walk has ended
- **THEN** the smoke account still exists on the server and no step of the walk tried to delete it

#### Scenario: The evidence is in its own directory

- **WHEN** the intranet walk has ended and `.run/ui-evidence/regression-intranet/` is listed
- **THEN** it holds evidence of every item of the smoke subset

#### Scenario: The certificate chains to the fetched root

- **WHEN** `pnpm deploy:ca /tmp/ms-root.crt` has run and the certificate served at the site address is verified with `/tmp/ms-root.crt` as the only trusted root
- **THEN** the verification succeeds, and its output is in the Epic

#### Scenario: A certificate that does not chain fails the walk

- **WHEN** the certificate served at the site address does not chain to the root certificate in the fetched file
- **THEN** the Epic records the chain check as failed, with its output

#### Scenario: A console error fails the smoke item

- **WHEN** the browser logs a console error while a smoke item is walked
- **THEN** that item's result in the Epic says fail

#### Scenario: A failed item is an issue, reported, and the stack stays up

- **WHEN** a smoke item fails
- **THEN** one issue exists for it, its result in the Epic links the issue, and the agent's report to the owner in the session names it
- **AND** the agent ran no command that stops the stack or starts another tag, and `pnpm deploy:status` still prints the deployed tag

#### Scenario: No AI request by the agent

- **WHEN** the log of the session is read
- **THEN** the agent sent no generation, Grow, Import or Chat request to the site address

### Requirement: The owner accepts the first deployment

The first deployment SHALL be accepted by the owner, and only by the owner, with these steps recorded as a checklist in the Epic:

1. the owner registers the account named by `ADMIN_USERNAME`, which makes it the administrator (`account-auth` "The administrator is the account named by ADMIN_USERNAME", from `m6-export-and-history`). This step comes before the intranet walk ("The owner registers the administrator before the address is shared");
2. the owner trusts Caddy's root certificate on a client, as the runbook describes;
3. the owner runs one generation with the intranet model. This one generation is also the proof that an event stream passes through Caddy;
4. the owner ticks the Epic.

An agent SHALL NOT tick any of them.

#### Scenario: The acceptance checklist is in the Epic

- **WHEN** the Epic is read after `pnpm deploy:ca` has run
- **THEN** it holds the four steps as a checklist for the owner, the administrator's registration first

#### Scenario: A generation that streams is the proof

- **WHEN** the owner generates a map from one topic on the site address with the intranet model and the generation completes
- **THEN** the owner ticks the generation item, and the agent runs no other check of an event stream through Caddy

#### Scenario: Without the tick nothing closes

- **WHEN** the owner has not ticked the acceptance in the Epic
- **THEN** task 5.4 is not started: the decision records stay proposed, the 验收 cell of the M6 row of PRD §8 and README's M6 line are unchanged, and the change is not archived

### Requirement: A later deployment is accepted by deploy:status

A deployment after the first, that is an upgrade, a key update or going back, SHALL be accepted by `pnpm deploy:status`: the running tag is the one deployed and the health answer is `ok`. This change specifies no smoke walk for a later deployment; the intranet walk belongs to the first deployment. So a smoke account is left once per smoke walk, not once per deployment.

The runbook's upgrade section SHALL end at `pnpm deploy:status` (`production-deployment` "The runbook is the one home for how to deploy"). A failed step of a later deployment is handled as the runbook's section on a failed step says.

#### Scenario: An upgrade ends at deploy:status

- **WHEN** tag `B` is deployed over tag `A` by the runbook's upgrade section
- **THEN** the last command is `pnpm deploy:status`, which prints the tag `B` and the health answer `ok`
- **AND** no account is registered and no item of the checklist is walked

#### Scenario: Smoke accounts number one per walk

- **WHEN** the first deployment and two upgrades have been made
- **THEN** the server holds one account whose name begins `smoke-`

### Requirement: The change archives last

`openspec archive m6-intranet-release --yes` SHALL run only after the owner's acceptance and after `m6-ui-foundation` and `m6-export-and-history` have archived. It is part of task 5.4, the closing task, with the edits of `deployment-authorisation` "The records are proposed first and implemented by the closing task" and "PRD and README state the intranet release as M6 only after the owner's acceptance".

#### Scenario: An earlier change is still open

- **WHEN** `openspec/changes/m6-ui-foundation/` or `openspec/changes/m6-export-and-history/` still exists outside `openspec/changes/archive/`
- **THEN** `m6-intranet-release` is not archived

#### Scenario: The acceptance is missing

- **WHEN** both earlier M6 changes have archived and the owner has not ticked the acceptance in the Epic
- **THEN** `m6-intranet-release` is not archived

#### Scenario: The specs are valid after the archive

- **WHEN** `openspec archive m6-intranet-release --yes` has run after both conditions hold
- **THEN** `openspec validate --specs --strict` exits 0, and `openspec/specs/` holds `deployment-authorisation`, `production-deployment` and `release-regression`
