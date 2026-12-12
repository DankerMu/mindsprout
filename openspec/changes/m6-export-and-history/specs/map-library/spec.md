## MODIFIED Requirements

### Requirement: Published canvas limitations

The README SHALL disclose at least the following among the entries under `## Known Limitations`; other entries that are still true MAY remain:

- no AI;
- editing one map on two devices at once keeps the last save;
- 500 ms trailing-debounce autosave, with possible loss of all pending changes since the last successful save on immediate reload. Continuous editing restarts the timer, so pending edits can be older than 500 ms;
- LR-only layout;
- no self-service recovery of a forgotten password: only the administrator can reset it, and a forgotten administrator password cannot be recovered;
- no sign-in throttling.

The README SHALL NOT state that export is unsupported, or that a user cannot change their own password: `map-export` defines the export and `account-password` the password change. The font limitation of an exported SVG is required by `map-export` "The SVG font limitation is published" and is not one of the six entries above.

The documentation gate SHALL require this section without a README allowlist or matching constraints exemption.

#### Scenario: M1 documentation closure

- **WHEN** the shipped canvas documentation is checked
- **THEN** TECH section 7 describes the implemented module locations, and the documentation and guardrail checks pass without a README exemption

#### Scenario: M2 documentation closure

- **WHEN** the shipped documentation is checked after this change
- **THEN** the README lists all six limitations and no longer claims browser-only storage, TECH section 7 describes the implemented module locations including the account context, and the documentation and guardrail checks pass without a README exemption

#### Scenario: Missing limitations are rejected

- **WHEN** the README lacks `## Known Limitations` and its exemptions have been removed
- **THEN** the documentation gate rejects the README and reports the missing required section

#### Scenario: Export and password change are no longer limitations

- **WHEN** the README's `## Known Limitations` is read after this change
- **THEN** no entry states that PNG, SVG, Markdown or OPML export is unsupported, and no entry states that a user cannot change their own password or that only the administrator can change one
- **AND** an entry still states that a forgotten password can only be reset by the administrator and that a forgotten administrator password cannot be recovered
