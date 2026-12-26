# Tasks

## 1. Route inventory

- [x] 1.1 Script, configuration and schema. Exercise the real gate on synthetic inventories. Cover omitted handlers and pages, stale claims, wildcard siblings, dynamic values, pending entries, wrong files and malformed statuses. Require path-specific failures.
- [x] 1.2 Discovery, file safety and errors. Check paths in the existing documentation command. Reject missing, unsafe or invalid sources. Read only intended verification files. Keep the dead-link checks.
- [x] 1.3 Compatibility and documentation. Register the existing account walk and its reason. Update AGENTS.md and the enforcement index, including limits. Keep all walks and application contracts unchanged.
- [ ] 1.4 Verify the real inventory, both instruction guards, pnpm test:guardrails, docs:check, decisions:check, anti-drift, formatting and strict OpenSpec validation. Review the whole diff as a critical gate change.

Auth, concurrency, packaging and migration are outside this read-only repository check. No runtime or dependency change.
