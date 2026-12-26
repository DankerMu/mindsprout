---
id: 0070
title: Check key routes in the documentation gate
kind: testing
status: implemented
date: 2026-12-26
---

## Problem

Smoke and browser tests can pass while an API route or page is missing from the verification inventory or the named test omits its visit.

## Decision

Use the blocking layer 4 documentation gate to compare the inventory with the application tree and the named test files. Check every member of a wildcard separately. A pending entry needs an application path and can wait for its test.

## Alternatives considered

Manual review missed the registration page. A guardrail warning alone would still let that omission merge. A separate CI command would duplicate the existing documentation check's setup.

## Consequences

New route and test syntax may require extending the matcher. The static check reads tests as data. Smoke and Playwright runs remain responsible for runtime evidence.
