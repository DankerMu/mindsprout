# Tasks

## 1. Test-first accessible-name regression

- [x] 1.1 Update `menu.test.ts` to assert both `折叠子节点` and `展开子节点`, add `Expand on collapsed target distinguishes Grow from expanding children` to `node-grow.spec.ts` using existing Grow helpers, and retain red results from `pnpm vitest related --run src/contexts/map/application/menu/menu.test.ts` and `pnpm verify-ui "Expand on collapsed target distinguishes Grow from expanding children"` against unchanged production code

## 2. Atomic label cutover

- [x] 2.1 Change only the collapse registry label, migrate affected context-menu assertions without changing Grow locators, and verify the two red commands plus `pnpm verify-ui "(context-menu|node-grow)"` pass; the new browser case must prove unique accessible names, zero requests for 展开子节点, and exactly one settled expand request for Grow
- [x] 2.2 Ship synchronized capability deltas, glossary distinction, decision 0050, and a patch changeset; verify `openspec validate disambiguate-collapse-grow-labels --strict --no-interactive`, `pnpm docs:check`, `pnpm decisions:check`, and `pnpm fmt:check` pass, and disclose carried #478 archive commit `d54882a720` in the PR
