# account-auth Specification Delta

## ADDED Requirements

### Requirement: Browser sign-out evidence waits for the library's last list load

Browser tests that sign out from the map library SHALL first wait until the library shows the list from its last, uncancelled load. Under development StrictMode that is the second of two queued list requests. They SHALL NOT sign out as soon as the library URL is reached. They SHALL NOT absorb the resulting 401 by declaring it, or by relaxing the zero-console-noise assertion. A request made with the signed-out session SHALL still be refused with 401.

#### Scenario: Slow library list before sign-out

- **WHEN** the library's list requests each take 300 ms longer than usual, and the test returns to the library and then signs out
- **THEN** the sign-out happens after the list has rendered, no 401 for `/api/maps` is logged, and the final URL is exactly `/login`
