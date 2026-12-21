## 1. Inline comments in the scratchpad lists

- [x] 1.1 Add the guardrail cases first and show they fail on the current hook. Each case uses a `constraints.yaml` whose list line ends in ` # comment`:
  - `paths`: `wip/x` is rejected;
  - `paths`: `comment/x` is not rejected;
  - `exempt_prefixes`: the archive path is exempt.
- [x] 1.2 Strip a trailing inline comment in the `scratchpad_directories` branch of `yaml_get`, with the `css_modules` branch's expression. Verify: `pnpm test:guardrails` passes, including the new cases.
