# Tasks: route-failure-diagnostics

## 1. Issue #363: safe failure diagnostics

- [ ] 1.1 Red: add the failing tests from the evidence floor: `env.test.ts` (`EnvConfigError.fields`), `failure-log.test.ts`, the register acceptance case and `instrumentation.test.ts`. Record the failures.
- [ ] 1.2 `src/shared/env.ts`: add `EnvConfigError` and throw it from `loadEnv`, with the message unchanged.
- [ ] 1.3 `src/shared/failure-log.ts`: add `logFailure`, with its paired test.
- [ ] 1.4 Switch all 11 API route catches to `logFailure` (eight bare `catch {` become `catch (error)`), and update each route test's log assertion. Response assertions stay unchanged.
- [ ] 1.5 `src/instrumentation.ts`: make `register()` async, keep OTel first, and add the log-only startup check with the guarded dynamic import on the Node.js runtime. Read the Next 16 instrumentation guide first.
- [ ] 1.6 Add decision record `decisions/implemented/bug-fix/0042-*`, covering the diagnostic shape and decisions 1–6. AGENTS.md is unchanged.
- [ ] 1.7 Verify against the evidence floor, including the valid and invalid boot round trips, `pnpm smoke`, the `verify-ui` boot and the measured diff size.
