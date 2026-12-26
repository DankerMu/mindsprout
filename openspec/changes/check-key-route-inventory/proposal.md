# Check the key-route inventory

## Why

A route or a claimed smoke request can disappear without a failing check. The registration page already has a walk outside the smoke file and is absent from the inventory.

## What Changes

Check the inventory in the blocking documentation gate, record the registration walk and refer both engineering guides to the check.

## Capabilities

### New Capabilities

- `key-route-inventory` checks route and coverage declarations against repository files.

## Impact

- Issue type: test (#913)
- Fixture level: expanded
- Upstream suggested level: absent. The gate reads source and configuration.
- Blast radius: local and CI documentation checks
- Selected risk packs: script entry, configuration and schema, file discovery and safety, compatibility, errors, documentation
- Evidence floor: guardrail self-tests, docs and decision checks, strict OpenSpec validation and static checks
