---
id: 0062
title: Adopt Tailwind CSS and shadcn/ui
kind: architecture
status: implemented
date: 2026-12-12
---

# Adopt Tailwind CSS and shadcn/ui

## Problem

TECH §2 names Tailwind CSS + shadcn/ui for styling, and neither is installed. The app is styled by nine CSS Modules under `src/components/` and browser defaults, and has no global stylesheet and no shared control. A browser walk of every screen on 2026-12-11 found three unrelated visual styles. In the Stage 1 grill (2026-12-11) the owner decided to adopt Tailwind CSS + shadcn/ui and migrate every screen to it (`openspec/changes/archive/2026-12-18-m6-ui-foundation`).

Two repository rules stand in the way of a gradual migration. `AGENTS.md` Code Canonicality allows no parallel implementation as a transition without a written cutover exception. `docs/engineering/typescript-rules.md` forbids mixing CSS systems. Separately, the file names the shadcn CLI generates are not `PascalCase.tsx`, which `AGENTS.md` Naming asks for components.

## Decision

- **Stack.** Tailwind CSS 4 through `@tailwindcss/postcss`, configured in one global stylesheet `src/app/globals.css`, with no `tailwind.config` file. shadcn/ui is added through its CLI.
- **One flavour.** `components.json` records one component flavour for the whole app: the flavour the CLI selects by default when the task that initialises shadcn/ui runs (task 2.2). On 2026-12-11 the default is Base UI. Later tasks follow `components.json`, not the documentation's default at their time. Mixing flavours is not allowed.
- **Vendored files keep their generated names.** Vendored components live in `src/components/ui/` and keep the file names the CLI generates, so `shadcn diff` stays usable. This is the one place where a component file is not `PascalCase.tsx`. They import nothing from `src/contexts/`.
- **No gate exemption for vendored files.** Test pairing, 90% per-file coverage, knip, jscpd, lint and the naming guard apply to them as to any file under `src/`.
  - A component arrives with the task whose surface first uses it, never ahead of use.
  - The vendored file is trimmed to the parts and variants the app uses, and has a paired test that renders every remaining variant and exercises its keyboard behaviour through the DOM.
  - A file that cannot reach 90% coverage is trimmed further. An exemption would need its own decision record.
- **Tokens only.** Components take colours from the semantic tokens in `globals.css`. A raw colour value outside `globals.css` is a review finding.
- **Cutover exception.** This is the written cutover exception `AGENTS.md` Code Canonicality requires for running two styling systems side by side. It suspends the "mixing CSS systems" rule of `docs/engineering/typescript-rules.md` for the length of the exception and no longer.
  - **Start:** task 2.1, which installs Tailwind CSS and adds `globals.css`.
  - **While it runs:** CSS Modules and Tailwind CSS coexist in the repository, never on one surface. The pull request that restyles a surface removes that surface's CSS Module import. A module is deleted by the pull request that removes its last import.
  - **End:** task 11.1. It lands after the last CSS Module is deleted, and from then on the naming guard rejects any `*.module.css` under `src/`. The "mixing CSS systems" rule is in force again.
  - Rollback during the exception is `git revert` of a surface's pull request, which restores its module.
- **Rule edits that follow, and the task that makes each.** Each edit lands with the task that makes the old text false:

  | Document                                                              | Edit                                                                                                                                                                | Task                    |
  | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
  | `docs/TECH.md` §2, style row                                          | Tailwind CSS + shadcn/ui, the flavour rule, a link to this record                                                                                                   | 1.1                     |
  | `docs/engineering/typescript-rules.md`, "mixing CSS systems"          | a note that this record's cutover exception suspends the rule, with a link to this record                                                                           | added 2.1, removed 11.1 |
  | `docs/TECH.md` §7, directory tree                                     | `app/globals.css`; `components/ui/`                                                                                                                                 | 2.1; 2.2                |
  | `knip.json` `project`                                                 | adds `src/**/*.css` so knip follows the stylesheet's `@import "tailwindcss"` and does not report `tailwindcss` as unused; this widens the check and exempts nothing | 2.1                     |
  | `AGENTS.md` Naming                                                    | vendored files under `src/components/ui/` keep their generated names, with a link here                                                                              | 2.2                     |
  | `constraints.yaml` `code_canonicality` + `.git-hooks/check-naming.sh` | the CSS Module ban under `src/`, read by the guard from `constraints.yaml`                                                                                          | 11.1                    |
  | `AGENTS.md` Code Canonicality → Enforcement                           | a row for the CSS Module ban                                                                                                                                        | 11.1                    |
  | `docs/engineering/enforcement-index.md`, naming guard row             | the CSS Module ban                                                                                                                                                  | 11.1                    |
  | `docs/TECH.md` §2, style row                                          | the flavour `components.json` records                                                                                                                               | 11.2                    |

  The two `AGENTS.md` edits are proposals the owner accepts before their pull request merges, as `AGENTS.md` requires.

- Full-site dark mode on these tokens is [decision 0063](../feature/0063-full-site-dark-mode-with-three-state-switch.md). Replacing the hand-written components with vendored ones is [decision 0064](0064-replace-hand-written-components-with-shadcn-ui.md).

## Alternatives considered

- **Hand-written tokens and controls on CSS Modules, with no new dependency:** rejected by the owner (2026-12-11), who chose the stack TECH §2 already names.
- **Exempt vendored files from coverage or knip:** rejected; a vendored file is trimmed until it passes, and an exemption would need its own decision record.
- **Rename vendored files to `PascalCase.tsx`:** rejected; `shadcn diff` and later CLI updates would no longer find them.
- **Fix the flavour to Base UI in this record:** rejected; the flavour is the CLI default at the moment of initialisation, and `components.json` is its one home.

## Consequences

- New dependencies: `tailwindcss`, `@tailwindcss/postcss`, `postcss`, the runtime packages of the chosen flavour, `class-variance-authority`, a class-merge helper, `lucide-react` and `tw-animate-css`. Each passes `pnpm licenses:check` in the task that adds it.
- `knip.json` `project` includes `src/**/*.css`, so knip follows the stylesheet's `@import "tailwindcss"` and does not report `tailwindcss` as unused. This widens the check and exempts nothing.
- Tailwind's base reset reaches unmigrated screens from task 2.1: their controls lose browser-default chrome until their own task lands. Behaviour and e2e stay green through the exception.
- A vendored control keeps the behaviour an earlier decision pins, for example the native field values of [decision 0032](../../implemented/bug-fix/0032-native-credential-input-ownership.md) on the sign-in and registration forms.
- No active decision record is superseded. The supersession search for this change found no record about styling, CSS Modules, themes or component libraries.
- The links to this record from `docs/TECH.md` and `AGENTS.md` are updated when task 11.2 moves it to `decisions/implemented/`; the link from `typescript-rules.md` goes with its note at 11.1.
- Implemented in [M6 UI Epic #659](https://github.com/DankerMu/mindsprout/issues/659): the records in [#801](https://github.com/DankerMu/mindsprout/pull/801); Tailwind CSS and the tokens in [#802](https://github.com/DankerMu/mindsprout/pull/802); shadcn/ui with the Base UI flavour (`components.json` `style`: `base-nova`) in [#806](https://github.com/DankerMu/mindsprout/pull/806). The cutover exception ran from [#802](https://github.com/DankerMu/mindsprout/pull/802) to [#858](https://github.com/DankerMu/mindsprout/pull/858), which bans CSS Modules under `src/` in the naming guard; the guard reads the rule from `constraints.yaml` and treats a broken entry as a configuration error. `lucide-react` and `tw-animate-css` were not added: the vendored files inline their few icons and use no animation plugin.
