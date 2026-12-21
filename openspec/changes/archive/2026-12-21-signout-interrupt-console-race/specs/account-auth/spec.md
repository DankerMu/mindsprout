## ADDED Requirements

### Requirement: Browser sign-out evidence waits for every expected 401's console event before a document replaces the page

Browser tests that let a new document replace the page after expected 401 responses SHALL first wait until each issued request of a declared 401 has both its response and Chromium's resource-error console event. They SHALL NOT absorb a missing console event by removing the declaration, relaxing the zero-console-noise assertion, raising the reconciliation timeout or enabling retries. A request made with the signed-out session SHALL still be refused with 401, and the explicit sign-out SHALL still end exactly at `/login`.

#### Scenario: Second queued library 401 held while a protected link interrupts login

- **WHEN** the second, StrictMode-queued `GET /api/maps` 401 of the signed-out page is held, and the test then releases the held `/login` document
- **THEN** the release happens only after each path's expected requests, the queued one included, have their 401 response and console event, and the run ends at `/login` with no console noise
