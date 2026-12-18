---
id: 0063
title: Full-site dark mode with a three-state switch
kind: feature
status: implemented
date: 2026-12-12
---

# Full-site dark mode with a three-state switch

## Problem

With the system in dark mode only the map nodes turn dark: `MindNodeView.module.css` switches the six node colour tokens on `prefers-color-scheme`, and every page, panel and menu stays white. The user cannot choose a theme. In the Stage 1 grill (2026-12-11) the owner decided that the whole site gets a dark mode that follows the system and has a manual switch (`openspec/changes/archive/2026-12-18-m6-ui-foundation`, capability `theme`).

## Decision

- **Every surface has a dark appearance.** Every page, panel, menu and the canvas takes its colours from the semantic tokens of `globals.css`, which have a light value and a `.dark` value ([decision 0062](../architecture/0062-adopt-tailwind-css-and-shadcn-ui.md)). The six node colour tokens keep their names and follow the theme class instead of `prefers-color-scheme`.
- **Mechanism.** `next-themes` with the class strategy, default `system`, system detection on. The choice is stored by the library in the browser's local storage.
- **Three states.** The switch offers 浅色, 深色 and 跟随系统 and marks the current choice. 浅色 and 深色 override the system; 跟随系统 follows it, and a system change while the page is open applies at once.
- **Where the switch is.** In the session menu, so every signed-in page offers it. Below 640 px the editor's session menu entries, the switch included, are in the header's overflow menu. A page that does not render the session menu (sign-in, registration, not-found, the map status pages) has no switch and follows the stored choice or the system.
- **Remembered in the browser, not with the account.** The choice survives reloads and sign-out. Another browser starts by following the system. A stored value that is none of the three states is treated as 跟随系统.
- **No wrong-theme first paint.** The theme class is set before hydration, and the root element is marked to tolerate it, so no page paints in the other theme first and no hydration warning is logged.
- **The canvas** passes the resolved theme to React Flow's colour mode.

## Alternatives considered

- **Follow the system only, with no switch:** rejected; the owner chose a dark mode that follows the system and has a manual switch (2026-12-11).
- **Store the choice with the account on the server:** not built. It needs a stored shape and an API, and this change changes neither. Revive when a user asks for the choice to follow the account.
- **Theme the exported images:** out of scope; export belongs to `m6-export-and-history` and stays light.

## Consequences

- One new dependency, `next-themes`, added by task 2.3 with the provider; the switch lands with task 9.1.
- Existing e2e specs that emulate `prefers-color-scheme` keep working, because the default is `system`.
- Each surface task of the migration shows its surface in both themes; the theme walk (task 9.2) visits every page and the editor's panels, menu and dialogs in both.
- No active decision record is superseded; no record covered theming before this one.
- The editor menu, panels and dialogs rebuilt on vendored components ([decision 0064](../architecture/0064-replace-hand-written-components-with-shadcn-ui.md)) are among the surfaces this record darkens.
- Implemented in [M6 UI Epic #659](https://github.com/DankerMu/mindsprout/issues/659): the theme provider in [#807](https://github.com/DankerMu/mindsprout/pull/807); the class-based node tokens in [#818](https://github.com/DankerMu/mindsprout/pull/818); the three-state switch in [#840](https://github.com/DankerMu/mindsprout/pull/840); the theme walk of every page and the editor's panels, menu and dialogs in both themes in [#845](https://github.com/DankerMu/mindsprout/pull/845).
