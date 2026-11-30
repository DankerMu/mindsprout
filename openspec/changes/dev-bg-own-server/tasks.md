# Tasks

## 1. dev:bg owns the server it reports

- [x] 1.1 `scripts/dev-bg.sh`:
  - Restart a live `.run/dev.pid` that leads its own process group through `dev-stop.sh`, then wait up to 10 s for that group to disappear. A stale pidfile is removed and never signalled.
  - Exit 1 without starting `pnpm dev` when healthz answers before start. The stderr message names `:3000`.
  - While polling, count a probe success only while our child pid is alive. A dead child exits 1 at once, with `dev server exited before ready` and the tail of `.run/dev.log`.
  - Run `dev-stop.sh` on every non-zero exit after start. Probe with `curl --max-time 2`.
  - Comments name each failure mode (#333).
- [x] 1.2 `scripts/test-guardrails.sh` section 9b:
  - Mode-selected stubs: a serve `pnpm` that records, creates the marker and sleeps until stopped; a marker-gated `curl`; f4's blocking `curl`. Accept cases stop their server and confirm the group is gone.
  - Keep m1 and m2.
  - Add f1 (foreign; no pidfile, no record), f2 (`spawn_fixture` old server replaced; old group dead, new pid, `mock`), f3 (reason `dev server exited before ready`) and f4 (health answers, child dead).
  - Prove each case bites by removing its check, then restore.
- [x] 1.3 Verify (evidence in PR #335's Runtime evidence):
  - `pnpm test:guardrails`;
  - `bash -n` and `shellcheck`;
  - live `pnpm dev:bg`, `pnpm dev:status`, `pnpm smoke`, a second `pnpm dev:bg` that restarts, and `pnpm dev:stop`;
  - a live refusal against a `node -e` healthz stub only;
  - PR CI layer3.

## 2. Follow-up #336: the untested stop paths

- [x] 2.1 `scripts/dev-bg.sh`:
  - the stale-pidfile comment states the real rule (see the proposal's "Issue #336 Fixture Triage");
  - a pid ≤ 1 is never a stop target.
- [x] 2.2 `scripts/dev-stop.sh`: signal only a live pid that is numeric, greater than 1, and its own group leader. Any other pidfile is removed with `ignoring stale pidfile: no live dev:bg process group`.
- [x] 2.3 `scripts/test-guardrails.sh` section 9b: add the f7-shim precondition and cases f5, f6, f7, f8 and f9. f7–f9 run under the exported `kill` shim. Prove the mutation bites, and show f7–f9 red on the unfixed scripts, shimmed.
- [x] 2.4 Update `design.md`: add the `pid > 1` and `dev:stop` leader rules, and replace "`pnpm dev:stop` run by hand is unchanged".
- [x] 2.5 Verify:
  - `pnpm test:guardrails`, with the residue PASS and the section 9b time noted;
  - `bash -n` and `shellcheck` on the three scripts;
  - a live `pnpm dev:bg` → `pnpm dev:status` → `pnpm dev:stop` round trip.

Suggested fixture level: expanded - gate integrity (`scripts/test-guardrails.sh`) and the verification server in front of smoke
Minimal mergeable slice: atomic - the script checks and their guardrail cases must land together, or the fixtures either fail or prove nothing
