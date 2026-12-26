# key-route-inventory Specification

## Purpose

Keep the repository's key-route inventory aligned with API routes, pages and the checks that visit them.

## Requirements

### Requirement: Key routes agree with verification files

The documentation gate SHALL check every API route and page against the verification inventory in constraints.yaml. Each covered route SHALL have a matching request or visit in the named verification file. A pending entry SHALL require a route but no request. The check SHALL exit nonzero and name the path on drift.

#### Scenario: A declaration is missing

- **WHEN** a route.ts under src/app/api or a page.tsx under src/app lacks a corresponding entry
- **THEN** the gate reports that route or page

#### Scenario: A coverage claim is stale

- **WHEN** one handler below an API wildcard lacks a matching request in its named Hurl file, or a covered page lacks its visit
- **THEN** the gate reports the missing path even if a sibling is covered

#### Scenario: The inventory matches

- **WHEN** dynamic segments have literal or variable request values, health uses its separate Hurl file, registration has its account walk and the remaining entries are covered or pending
- **THEN** the route check passes
