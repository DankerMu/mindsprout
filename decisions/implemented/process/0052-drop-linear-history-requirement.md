---
id: 0052
title: Drop the linear-history requirement on main
kind: process
status: implemented
date: 2026-12-09
---

# Drop the linear-history requirement on main

## Problem

Branch protection on `main` had `required_linear_history` enabled, and [decision 0001](0001-l4-profile-and-agent-review-governance.md), `AGENTS.md`, `constraints.yaml` and the enforcement index all recorded linear history as part of the gate. Practice did not follow it. The merge command in use is `gh pr merge <PR#> --merge`, and of the 200 most recent first-parent commits on `main` at `d577bc5`, 174 are merge commits, among them all of the latest 80. The other 26 have a single parent and satisfied the requirement. GitHub accepted the merge commits only because the merging account is a repository administrator and `enforce_admins` is `false`.

So the documents claimed a gate that most merges did not pass, and the claim hid a second fact: each of those merges went through the administrator exemption, the same exemption that would let that account merge without the three required checks or from a stale branch (issue #524).

## Decision

- **Stop requiring linear history.** Turn `required_linear_history` off on `main` and remove the claim from `AGENTS.md`, `constraints.yaml` and the enforcement index. PRs keep landing as merge commits. This is the owner's choice among three options on issue #524, recorded [there](https://github.com/DankerMu/mindsprout/issues/524#issuecomment-7551578587); the option chosen, verbatim: "关闭要求，我来改设置".
- **Change exactly one remote field.** After this record merges, the agent updates `required_linear_history` and nothing else. The protection settings are saved before and after, and the comparison is posted on issue #524. The owner's choice authorizes this single change; any other protection field needs its own decision.
- **Describe the administrator exemption as it is.** The server enforces the three required checks and the up-to-date rule on non-administrators. It does not stop the administrator account, and that account performs every routine merge. For it, both rules hold through the merge procedure: before the merge the PR branch is up to date with `main` and all three required checks pass on its head, and merging as administrator to skip either is forbidden. The enforcement index states both levels.

Once the remote requirement is off, a merge that follows the procedure no longer uses the exemption at all.

## Alternatives considered

- **Squash or rebase merges, so history really is linear** — not chosen by the owner: it changes commit granularity on `main` and what `git log --first-parent` shows, to satisfy a rule nothing depends on.
- **Enable `enforce_admins`** — not chosen in this decision: it would make the required checks binding on every identity, which is a stronger gate than today's. While linear history was required it would also have blocked every merge-commit merge; once the remote requirement is off, that obstacle is gone. It remains a separate decision.
- **Correct the documents and leave the setting on** — rejected: every routine merge would keep depending on the administrator exemption, and the setting would keep describing a rule no merge obeys.

## Consequences

- Protection is remote GitHub state. Reverting this document does not turn the requirement back on, and merging it does not turn it off; the remote update is a separate, recorded step.
- Unchanged: the three required checks and their GitHub Actions source pins ([decision 0013](0013-pin-required-checks-to-github-actions.md)), strict up-to-date checking, no force-push, no branch deletion, `enforce_admins: false`, and no required human review (decision 0001).
- Decision 0001's statement that branch protection requires linear history is superseded by this record. The rest of 0001 stands.
- The `branch_protection_required_review` downgrade in `constraints.yaml` loses the words "+ linear history". No threshold or check changes.
- Requiring linear history again needs a merge method that produces it, decided together in a new record.
