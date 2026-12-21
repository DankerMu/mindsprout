# acceptance-walks Specification

## Purpose

Keep each milestone acceptance walk in e2e/ within its per-test budget and make a failure name its scenario: one walk is split into independent tests, and each test sets up its own state and keeps every assertion of its scenario.

## Requirements

### Requirement: The M2 acceptance walk is three independent tests

The M2 acceptance walk (`e2e/m2-acceptance.spec.ts`) SHALL be three tests in one `test.describe('M2 acceptance')`, each with its own 30 s budget, titled exactly `two devices and pending-edit recovery`, `owner-only maps for another user` and `owner-only maps for the administrator`.

**Two devices and pending-edit recovery.**

- Alice registers through the form and builds her map through the UI. The floating root's saved position is finite and not `{0,0}`, and the stored record equals the built map.
- A second browser context signs in as Alice through the form. Its library lists exactly that map, linking to `/maps/<id>`, and it opens the map with the same rendering, and the same stored record.
- After Alice signs out in the first library tab, a rename in the open editor gets PUT 401 and the session-expired notice shows, and the stored record is unchanged. The 重新登录 link has `href` `/login?next=%2F` and `target` `_blank`.
- Signing in through that link opens the library, not the editor. The editor keeps its URL and its document. The next rename gets PUT 204, the notice and the link disappear, and the stored record holds both edits.
- The map renders the same after Escape and after the editor reloads.
- Screenshots: `second-device`, `relogin-library`, `relogin-recovered`.

**Owner-only maps for another user.**

- Alice's account is registered and her map seeded through the API, with a page in her own browser context.
- Bob registers through the form in a fresh browser context, creates a map whose id differs from Alice's, and renames it in the library. His library lists exactly that map and has no link to Alice's map.
- After a reload, Alice's library lists exactly her map and has no link to Bob's.
- Bob gets the 404 page on Alice's map, and Alice's stored map is unchanged.
- With the library list load delayed, Bob follows 返回导图列表, the library lists exactly his map, and he signs out (#342).
- Screenshots: `bob-library`, `bob-not-found`.

**Owner-only maps for the administrator.**

- Alice's account is registered and her map seeded through the API, with a page in her own browser context.
- The administrator signs in through the form in a fresh browser context, and the session reports `{ username, isAdmin: true }`.
- The administrator gets the 404 page on Alice's map, and Alice's stored map is unchanged.
- Screenshot: `admin-not-found`.

Each test SHALL set up the state it needs itself and SHALL NOT depend on another test having run. Each test SHALL assert zero unexpected responses and console messages on every page it opens. No test SHALL use a retry, a skip, `test.slow`, `test.setTimeout`, or a changed global timeout.

#### Scenario: Each scenario passes alone

- **WHEN** one of the three tests is run alone with `pnpm verify-ui "<its title>"`
- **THEN** exactly one test runs and it passes

#### Scenario: A slow scenario is named

- **WHEN** one scenario exceeds its budget
- **THEN** the failure names that test, and the other two tests still report their own result
