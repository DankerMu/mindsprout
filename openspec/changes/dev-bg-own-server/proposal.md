# Proposal: dev-bg-own-server

Issue type: bug
Fixture level: expanded
Upstream suggested level: absent. Expanded: `scripts/test-guardrails.sh` is a Critical Path (gate integrity), and `pnpm dev:bg` sits in front of `pnpm smoke`, the Verification Matrix and CI layer3. Once #305 adds a generation entry to smoke, a wrong server on `:3000` is a billing incident.
Blast radius: a wrong edit could

- keep reporting another process's server as ready;
- kill a process that is not ours;
- break the normal `pnpm dev:bg && pnpm smoke && pnpm dev:stop` path, locally or in CI layer3;
- leave guardrail stubs running.
  Selected risk packs:
- State transitions: pidfile, start, ready, and exit paths.
- Resource limits: every stub and fake server is reaped; no stray process.
- Auth/secrets: verification never reaches a real provider.
  Not selected: Public API (healthz is unchanged), Schema, Config, File IO, Legacy, Release, Docs (no AGENTS edit).
  Evidence floor:
- `pnpm test:guardrails` exits 0. Its output has PASS lines for m1, m2 (updated from #306) and f1–f4, and ends `0 failed`.
- Each case bites. Remove its check, re-run, and the named case FAILs. Then restore the script and confirm with `cmp`.
  - No pre-start check: f1 fails.
  - Reuse instead of restart, which is the old code: f2 fails.
  - No exited-before-ready check: f3 fails on its reason. A plain non-zero exit is not enough, because the timeout path also exits 1.
  - No alive check after a successful probe: f4 fails.
- Live, with `:3000` confirmed free first, run in sequence:
  - `pnpm dev:bg`
  - `pnpm dev:status` reports health OK
  - `pnpm smoke` passes. Smoke has no generation entry yet, and the server forces the mock.
  - A second `pnpm dev:bg` restarts the server: the pid changes and health is OK again.
  - `pnpm dev:stop`, after which the port is free.
- Live foreign server: only a `node -e` HTTP server that answers `/api/healthz`, never a `pnpm dev`, because that reads `.env` and may configure a real provider.
  - Confirm `:3000` is free first, then start the stub in the background and record its pid.
  - `pnpm dev:bg` exits non-zero, never prints `ready` and names `:3000`.
  - Kill the stub and confirm the port is free.
- `bash -n` passes on the changed scripts, and `shellcheck` reports no new finding.
- PR CI passes, including "Integration tests + API smoke" (layer3).

Review round 1, deferred P2s, filed as a follow-up:

- No guardrail case yet covers the spec scenario "Earlier server does not stop". In that scenario the old group ignores TERM and still answers, and the expected result is a refusal that names `:3000`. Until the follow-up lands, this path is covered only by code structure: the pre-start probe is unconditional.
- No guardrail case covers the pid-leader guard, which leaves a live pidfile pid that does not lead its own group unsignalled.
- The `dev-bg.sh` comment "removed without signalling anything" overstates the guarantee. A reused pid that leads its own group is still stopped.

## Issue #336 Fixture Triage

Issue type: test + bug (gate)
Fixture level: expanded. Agrees with this change's level: `scripts/test-guardrails.sh` is a Critical Path, and `pnpm dev:bg` sits in front of `pnpm smoke`.
Blast radius: once #305's generation smoke entry exists, these stop paths stand in front of billing. Without tests:

- a refactor that skips the pre-start probe when a pidfile exists would report a TERM-ignoring earlier server as ready;
- dropping the leader check would signal an unrelated process group.

A pidfile containing `1` makes both scripts run `kill -- -1`, a SIGTERM broadcast to every process the user owns. The owner's session would end.

Selected risk packs:

- **Error handling:** the "Earlier server does not stop" refusal. Proven by f5.
- **Concurrency / shared state:** never signal another process group. Proven by f6, f7, f8 and f9.
- **Public API / script entry:** the `pnpm dev:bg` and `pnpm dev:stop` behaviour. f5–f9 (and the f7-shim precondition) run the real scripts.
- **Not selected:**
  - Config, Schema, File IO beyond `.run/`, Resource limits, Legacy and Release: none change.
  - Docs: there is no AGENTS change; only the script comment is corrected.

Governing invariant: a dev script sends a group signal only to a live pid that is greater than 1 and leads its own group. Every other pidfile is removed without a signal. A successful `dev:bg` still means this run started the server on `:3000`.

Interface:

1. **`scripts/dev-bg.sh:17-19` comment.** It states the real rule: a pidfile pid that is dead, non-numeric, ≤ 1, or alive but not a group leader is removed without signalling. A live leader is stopped as ours, even when it is a reused pid; see Risks.
   - The condition at `:23` adds `&& [ "$old_pid" -gt 1 ]`. The numeric check comes first, so `-gt` never sees garbage.
2. **`scripts/dev-stop.sh`.** It signals the group only when the pid is numeric, greater than 1, and live, and the pid leads its own group (`pgid = pid`). In every other case it prints `ignoring stale pidfile: no live dev:bg process group`, removes the pidfile and sends no signal. That covers a dead, non-numeric, ≤ 1 or non-leader pid. A real dev:bg server always leads its group, because it is started with `set -m`, so normal stops are unchanged.
3. **`scripts/test-guardrails.sh` section 9b.** New cases use the existing stubs, `dev_bg`, `stop_dev_bg`, `dev_bg_left` and `spawn_fixture`.
   - **f5, earlier server ignores TERM.**
     - `spawn_fixture f5-old sh -c 'trap "" TERM; sleep 60'`. Write its pid to `dev-bg-f5/.run/dev.pid`, pre-create the `healthz` marker, and use mode `serve`.
     - Assert `expect_reject --absent ready "…(f5)…" "$foreign_msg"`, then `dev_bg_left … provider-seen .run/dev.pid`.
     - Finally the case itself sends SIGKILL to the f5 group. It ignores TERM, so it must not be left for section 10.
     - It takes about 10–11 s, because of `STOP_WAIT_TENTHS=100`. That is the accepted cost; no env knob is added.
   - **f6, live pid that is not a group leader.**
     - `spawn_fixture f6-host sh -c 'sleep 60 & echo $! > <dir>/child; wait'`, then wait until the child file is non-empty (`-s`). The pid in it goes into the pidfile.
     - Before calling `dev_bg`, check the setup: `ps -o pgid= -p <child>` equals the host pid and differs from the child pid. Otherwise the case FAILs as a broken setup.
     - `expect_accept` a helper that asserts all of the following:
       - `dev_bg` exits 0;
       - the host group is still alive (`kill -0 -- -<host>`);
       - the pidfile names a new pid;
       - the stub recorded `mock`.
     - Then `stop_dev_bg` stops the new server.
   - **Kill shim (safety rule for f7, f8 and f9).** These cases run the scripts with an exported bash function `kill`:
     - `kill -0 …` passes through to `builtin kill`, which only checks and sends nothing;
     - every other call appends `kill <args>` to a per-case `kill-log` and sends nothing.

     Where it lives:
     - The shim is defined and exported (`kill() { … }; export -f kill`, together with an exported `KILL_LOG` path) **only inside a subshell** `( … )` that wraps each shimmed script command.
     - It is never defined in the test-guardrails shell itself. The test's own `kill` calls must stay real: `reap_fixtures`, `stop_dev_bg`, `reap_server` (which SIGKILLs the serve stub `dev_bg_spares` started, if it still leads its group), the f5 and f9 SIGKILLs and the residue sweep.
     - The exported function reaches the `env … bash script` child through the subshell's environment.
     - **Precondition case (f7-shim).** Before any pidfile containing `1` is used, a dry case proves the shim reaches the child script. A pidfile names a spawned group leader, `dev-stop.sh` runs under the shim, and the case asserts both that the kill-log recorded `kill -- -<leader>` and that the leader is still alive. If this fails, f7–f9 are skipped as FAIL and never run unshimmed.
     - With the shim, a lost guard shows up as a red case instead of a SIGTERM broadcast. This holds in the weekly guardrail run too.
       - A lost `dev-stop.sh` guard shows up as a kill recorded by the shim.
       - A lost `dev-bg.sh` guard shows up as the printed `stopping the earlier dev:bg server` line. `dev-stop.sh` guards too, so it sends no signal.
     - The red for f7–f9 therefore runs on the real unfixed scripts.

   - **f7, pidfile `1` in `dev:bg`, shimmed.** Asserts `dev_bg` exits 0; its output has no `stopping the earlier dev:bg server`; the kill-log has no `-- -1` entry; the pidfile is replaced. `stop_dev_bg` then stops the new server.
     - `stop_dev_bg` runs unshimmed, on a real leader pid. This is safe, because the pidfile now names the stub server.
   - **f8, pidfile `1` in `dev:stop`, shimmed.** Asserts exit 0, the line `ignoring stale pidfile: no live dev:bg process group`, an empty kill-log, and no pidfile left.
   - **f9, live non-leader pid in `dev:stop`, shimmed.** It uses the f6-style host and child, with the same setup check. Asserts the ignoring line, an empty kill-log, the host group still alive, and no pidfile left. The case then SIGKILLs the host group.

Mutation bites, each reported and then reverted on the real scripts:

- Move the pre-start probe into the no-pidfile branch: f1–f4 still PASS, and f5 goes red.
- Drop `&& [ "$old_pgid" = "$old_pid" ]` in `dev-bg.sh`: f1–f5 still PASS, and f6 goes red on the printed `stopping the earlier dev:bg server` line. `dev-stop.sh`'s own leader guard means no signal is sent, so that line is the only bite. With the unfixed `dev-stop.sh` as well, f6 goes red because the host group is killed.
- Drop the `-gt 1` guard in `dev-bg.sh`: f7 goes red on the same printed stop line. `dev-stop.sh`'s own `-gt 1` guard means no kill is recorded. On the unfixed scripts, f7 is red with `kill -- -1` recorded by the shim.
- Drop the `-gt 1` or leader guard in `dev-stop.sh`: f8 or f9 goes red, with the shim recording the kill.

Must preserve:

- f1–f4, m1 and m2, unchanged.
- The pre-start probe and the alive-gated readiness, unchanged.
- `dev-status.sh`, unchanged.
- The section 10 residue sweep PASSes.
- The only accepted increase in `pnpm test:guardrails` time is f5's wait.

Not in this follow-up (recorded):

- After f5, `dev-bg.sh` removes the pidfile even though the earlier group survived, so `pnpm dev:stop` loses its handle. That is a behaviour change with its own trade-offs; it stays as the issue's optional observation.
- The `lstart`/mtime identity check: its portability is unverified.
- The `DEV_BG_STOP_WAIT_TENTHS` knob: rejected, because test and production waits must stay the same.

Evidence floor:

- **Red:**
  - f5 and f6 pass on the current scripts, which are correct for them, so they are proven red through the mutation bites above.
  - f7, f8 and f9, shimmed, are red on the unfixed scripts: the shim records `kill -- -1` or the group kill.
  - The f7-shim precondition passes first.
- **Green:** `pnpm test:guardrails` exits 0, with the f7-shim and f5–f9 PASS lines, residue PASS, and the section 9b duration recorded.
- `bash -n` and `shellcheck` pass on `dev-bg.sh`, `dev-stop.sh` and `test-guardrails.sh`; existing warnings are noted and must not grow.
- `design.md` records the `pid > 1` and `dev:stop` leader rules, replacing the line "`pnpm dev:stop` run by hand is unchanged".
- A live `pnpm dev:bg && pnpm dev:status && pnpm dev:stop` exits 0.
- The PR flags the Critical Path guardrail edit.

## Why

Issue #333. `scripts/dev-bg.sh` declares the server ready as soon as anything on `:3000` answers `/api/healthz`. It also reuses any live `.run/dev.pid` as is.

Two scenarios defeat #306's `export AI_PROVIDER=mock`:

- The owner runs a foreground real-provider `pnpm dev`. The new `next dev --port 3000` then exits with `EADDRINUSE` or on the dev lock, but curl reaches the owner's server and dev-bg reports ready.
- A dev:bg server started before #306 is still alive, and dev-bg reuses it.

Today smoke has no generation entry. #305 adds one, after which a local `pnpm smoke` could bill a real provider (AGENTS Important Note 5). The owner decided to fix this before #305.

## What Changes

`scripts/dev-bg.sh` has one exit for each state:

- **Restart, never reuse.**
  - A `.run/dev.pid` whose pid is alive and leads its own process group is stopped through `dev-stop.sh` (`ps -o pgid= -p $pid` must equal `$pid`). Our child always leads its group under `set -m`.
  - The script then waits up to 10 s for that process group to disappear, with `kill -0 -- -$pid` failing.
  - A pidfile that fails the group check, or whose pid is dead, is stale. It is removed and never signalled.
  - Every path then reaches the pre-start probe. Every successful `dev:bg` therefore returns a server started by this run, with this run's environment.
- **Refuse a foreign server.**
  - If `/api/healthz` answers before our server starts, the script exits 1 and never starts `pnpm dev`. The probe uses `curl --max-time 2`.
  - The stderr message reads `something else is serving :3000 (not started by dev:bg); stop it first`. This includes an earlier server that did not stop within 10 s.
- **Ownership at ready.** Each poll probes first. A success counts only if our child pid is still alive afterwards. Otherwise the script exits 1 with the same `:3000` message.
- **Exited before ready.** A failed probe with our child dead exits 1 at once with `dev server exited before ready` and the tail of `.run/dev.log`, without waiting out the 90 s timeout.
- **Every non-zero exit after start runs `dev-stop.sh`, so no failed run leaves a pidfile.** This covers exited-before-ready, foreign-at-ready and timeout.

`scripts/test-guardrails.sh` section 9b:

- **Stubs.** `$tmp/bin` holds the stubs. Each case directory holds a mode file that selects the stub behaviour.
  - A **serve** `pnpm` stub records `${AI_PROVIDER-<unset>}`, creates the `healthz` marker, then `exec sleep 60` until it is stopped. The `curl` stub answers only while the marker exists.
  - Every accepting case (m1, m2, f2) ends by running `bash "$repo_root/scripts/dev-stop.sh"` in its directory. It then confirms within 5 s that the stub's process group is gone. `dev_bg_sees_mock` stops before it asserts, and no longer waits for the child to exit by itself.
- **m1 and m2** keep their meaning: an inherited `anthropic`, and an unset value with a `.env`.
- **f1, foreign.** The marker exists before the run, and there is no pidfile.
  - `expect_reject --absent ready`, with the `:3000` reason.
  - Neither `provider-seen` nor `.run/dev.pid` exists afterwards, which proves `pnpm dev` never started.
  - If a mutant starts a stub, it is stopped.
- **f2, earlier server.**
  - `spawn_fixture f2-old sleep 60` gives it its own process group and lets `reap_fixtures` back it up. That pid goes into `$dir/.run/dev.pid`. There is no marker at start.
  - The run must:
    - exit 0;
    - leave the old process group dead;
    - write a new `.run/dev.pid` that differs from the old pid;
    - record `mock` in `provider-seen`.
- **f3, exits before ready.** The `pnpm` stub prints a log line and exits 1 without creating the marker. `expect_reject`, with reason `dev server exited before ready` and that log line.
- **f4, health answers while our child is dead.**
  - The `curl` stub blocks deterministically. While `.run/dev.pid` is absent, which is the pre-start probe, it exits 7. Otherwise it waits up to 5 s for that pid to die and then exits 0.
  - The `pnpm` stub only records the provider and exits 0.
  - `expect_reject --absent ready`, with the `:3000` reason.
  - Bash reaps the background child while it waits on curl in the foreground, so the probe succeeds only after the child is dead. This also catches an implementation that checks liveness only before the probe.

`scripts/dev-status.sh` and `dev-stop.sh` are unchanged.

## Impact

Local verification scripts and the guardrail self-test only. There is no product code change and no decision record, because this is a mechanical hardening of a local script behind decision 0039. There is no changeset, because nothing is user-visible.

The visible behavior change: a second `pnpm dev:bg` restarts the server instead of reporting `already running`. The AGENTS Runtime Lifecycle line is unaffected ("Start (background)"). Closes #333; unblocks #305.
