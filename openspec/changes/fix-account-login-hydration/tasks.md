# Tasks

## 1. Hydration-safe account sign-in evidence

- [x] 1.1 Update the existing account-auth login helper to wait for the named form's `data-hydrated="true"` before filling or clicking; verify `pnpm verify-ui "Credential-only legacy session fails closed and recovers before (same-document|new-tab) login" --repeat-each=10` passes without native-auth navigation or changed assertions, and verify `pnpm verify-ui "Queued Alice saves cannot enter Bob store after (same-document|new-tab) login"` passes once
- [x] 1.2 Verify `pnpm verify-ui "M2 authentication waits for hydration after load"` and `pnpm verify-ui "account-auth: Native"` pass, and record the exact commands plus the pre-fix 1/10 failure and retained trace path in the PR
