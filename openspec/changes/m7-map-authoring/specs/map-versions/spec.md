## ADDED Requirements

### Requirement: Layout stays outside root snapshots

A layout-only PUT is a normal save whose effective direction differs while every other map field except `updatedAt` compares equal as JSONB. It SHALL persist the preference and incoming timestamp without adding a version or changing any version or its timestamp. The existing root comparison remains decisive even if title and layout change together. A save that also changes roots SHALL follow "A save stores the overwritten roots as a version". Restoring a version SHALL preserve the live map's layout, including absence, in storage, the response and the editor.

#### Scenario: A direction save does not consume the snapshot window

- **WHEN** a map with no versions and no layout receives a valid layout-only PUT with `TB` and a later timestamp
- **THEN** it answers 204, the saved map carries both changes and the version list stays empty
- **AND** changing roots and layout together one minute later creates one snapshot containing only the overwritten roots as content

#### Scenario: Restore under the current direction

- **WHEN** a snapshot of a map with two branches is restored while `BOTH` is current
- **THEN** the restored tree renders bilaterally, the response and next read still have `BOTH`, and restore stores the replaced roots under the normal restore rule
