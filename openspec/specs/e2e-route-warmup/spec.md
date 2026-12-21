# e2e-route-warmup Specification

## Purpose

Keep cold route compiles out of Playwright test timeouts: the global setup requests every page and route handler under `src/app/` once, before any test, and fails the run on an unexpected answer.

## Requirements

### Requirement: The Playwright run warms every route before its first test

The Playwright global setup (`e2e/global-setup.ts`) SHALL, after it registers the administrator, send one request to every page route and every route handler (`route.ts`) under `src/app/`, with the administrator's session. Playwright starts no test before the global setup ends.

- **Every route, derived.** The setup SHALL derive its requests from the `page.tsx` and `route.ts` files under `src/app/`, not from a hand-kept list, so a new route is warmed without an edit to the setup. A route group segment `(name)` SHALL be dropped from the URL, and a dynamic segment SHALL be filled with a value that matches no stored record.
- **Pages.** A page SHALL be requested with GET, without following redirects, and SHALL answer 200. A redirect would mean the page was not compiled.
- **Route handlers.** A route handler SHALL be requested with OPTIONS and SHALL answer 204. The framework answers OPTIONS itself for a handler that does not export it, after it loads the handler's module, so no handler code runs. No route handler under `src/app/` exports OPTIONS. If one ever does, an answer other than 204 fails the run under **Fail loud**, and the change that adds it amends this requirement.
- **Fail loud.** Any other answer SHALL fail the run before any test, naming the method, the path and the status.
- **Visible.** The setup SHALL print one line per warm-up request: the method, the path, the status and the elapsed milliseconds.
- **Order.** The administrator SHALL remain the first account the setup registers, and the warm-up SHALL register no account.
- The user live mode, which runs no global setup, is unchanged.

#### Scenario: Routes are compiled before the first test

- **WHEN** `pnpm e2e` runs
- **THEN** the setup prints one line per page route and route handler (`route.ts`) under `src/app/`, each with status 200 (page) or 204 (route handler), and finishes without error

#### Scenario: A page that redirects is reported

- **WHEN** a page warm-up answers with a redirect, for example because the session cookie is missing
- **THEN** the setup fails before any test runs and names the method, the path and the status

#### Scenario: A route that fails is reported

- **WHEN** a warm-up request answers with status 500
- **THEN** the setup fails before any test runs and names the method, the path and the status

#### Scenario: The warm-up changes nothing

- **WHEN** the setup has finished
- **THEN** the database holds only the administrator, with no map, chat entry or provider setting, and the administrator's single session row is unexpired
