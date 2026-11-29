# Spec Delta

## MODIFIED Requirements

### Requirement: The diff size guard honours the PR's current exemption label

The `PR diff size guard` check SHALL pass when the pull request currently carries the label `diff-limit-exempt` (exact name). Otherwise it SHALL count changed lines as the sum of the added and deleted columns of `git diff --numstat --diff-filter=ACMR --ignore-all-space <base>...HEAD`, excluding lockfiles, snapshots, changesets and decision records. Every added or deleted line counts, including blank lines and lines whose content starts with `-` or `+`. A binary file counts 0. It SHALL fail when the count exceeds `constraints.yaml` `size_limits.max_pr_diff_lines`. "Currently" means the PR's labels at the time the check runs, not the labels in the triggering event's payload.

#### Scenario: Label added in the same command that opens the PR

- **WHEN** a PR with more than 400 counted lines is opened with `gh pr create --label diff-limit-exempt`
- **THEN** the latest `PR diff size guard` result for its head commit is success, with no close/reopen or new push

#### Scenario: Unlabelled oversize PR fails

- **WHEN** a PR with 401 counted lines carries no `diff-limit-exempt` label (any other labels may be present)
- **THEN** the check fails and names the 400-line limit

#### Scenario: A similarly named label does not exempt

- **WHEN** an oversize PR carries `not-diff-limit-exempt` but not `diff-limit-exempt`
- **THEN** the check fails

#### Scenario: Boundary is inclusive

- **WHEN** a PR has exactly 400 counted lines and no exemption label
- **THEN** the check passes

#### Scenario: List and blank lines are counted

- **WHEN** an unexempt PR adds 401 lines that each start with `- `, or 401 changed lines that include blank lines
- **THEN** the guard reports 401 and fails

#### Scenario: The count matches numstat

- **WHEN** the guard measures `696936d...1f2afb8` (PR #331) with no exemption
- **THEN** it reports 440 counted lines, the numstat sum for that diff with the same pathspec, and fails the 400-line limit

### Requirement: Generated-file exclusions apply at every path depth

The diff guard SHALL exclude `pnpm-lock.yaml` files, files within `__snapshots__` directories and `*.snapshot` files at both repository root and nested paths. Ordinary files with merely similar names SHALL remain counted. A paired `package.json` change SHALL contribute its ordinary changed-line count even when its lockfile is excluded. Existing diff filtering, whitespace handling, threshold, exemption and fail-closed semantics SHALL remain unchanged.

#### Scenario: Root lockfile alone

- **WHEN** an unexempt committed diff contains only more than 400 counted lines in root pnpm-lock.yaml
- **THEN** the guard reports 0 counted lines and exits successfully

#### Scenario: Root lockfile and paired manifest

- **WHEN** an unexempt diff changes root pnpm-lock.yaml by more than 400 counted lines and changes package.json by a known ordinary delta below the limit
- **THEN** the guard reports exactly the manifest's counted delta and succeeds

#### Scenario: Generated siblings and ordinary near-misses

- **WHEN** a diff includes root and nested lockfiles or snapshots together with ordinarily counted files whose names only resemble those exclusions
- **THEN** only the ordinary files contribute to the count, independently of directory depth

#### Scenario: Ordinary oversize diff remains rejected

- **WHEN** an unexempt diff contains 401 ordinarily counted changed lines
- **THEN** the guard reports 401 and fails against the unchanged 400-line limit

#### Scenario: Historical lockfile correction

- **WHEN** the guard measures ad97d5b^...ad97d5b with no exemption
- **THEN** it reports 1845 counted lines, the numstat sum of that diff with the same pathspec (root lockfile excluded), and still fails the 400-line limit
