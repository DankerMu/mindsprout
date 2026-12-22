# naming-guard Specification

## Purpose

Which added paths the code-canonicality naming guard (`.git-hooks/check-naming.sh`, pre-commit and Claude Code write-time) rejects: forbidden name suffixes, scratchpad directories with the single OpenSpec archive exemption (decision 0007), and CSS Modules under `src/` (decision 0062).

## Requirements

### Requirement: Scratchpad directories are rejected except under the OpenSpec archive

The naming guard SHALL reject an added or renamed path that has a path segment named in `constraints.yaml` `code_canonicality.scratchpad_directories.paths`. The one exception is a segment that belongs to a leading prefix listed in `exempt_prefixes`. `exempt_prefixes` holds exactly `openspec/changes/archive/`, OpenSpec's fixed archive directory. Below an exempt prefix, scratchpad segments SHALL still be rejected. The forbidden-suffix rule SHALL apply to the whole path whether or not it is under an exempt prefix.

#### Scenario: OpenSpec archive is committed

- **WHEN** `openspec/changes/archive/2026-01-01-probe/proposal.md` is staged
- **THEN** the guard accepts it

#### Scenario: Other archive directories stay forbidden

- **WHEN** `src/archive/x.ts`, `archive/x.txt`, `openspec/archive/x.md` or `docs/openspec/changes/archive/x.md` is staged
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: Scratch below the archive stays forbidden

- **WHEN** `openspec/changes/archive/2026-01-01-probe/tmp/x.md` is staged
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: Forbidden suffix inside the archive

- **WHEN** `openspec/changes/archive/2026-01-01-probe/foo_v2.md` is staged
- **THEN** the guard rejects it for its forbidden suffix

### Requirement: Write-time checks judge repository paths like commits

When the guard checks a single path argument, it SHALL first make an absolute path inside the repository relative to the repository root, so that it reaches the same verdict as the staged check for the same file.

#### Scenario: Absolute archive path at write time

- **WHEN** the write-time hook passes `<repo>/openspec/changes/archive/2026-01-01-probe/proposal.md`
- **THEN** the guard exits 0

### Requirement: Invalid exemptions fail closed

An `exempt_prefixes` entry that is absolute or does not end with `/` SHALL make the guard exit non-zero, naming the entry. It SHALL NOT be silently ignored or applied.

#### Scenario: Absolute exempt prefix

- **WHEN** `exempt_prefixes` contains `/abs/`
- **THEN** the guard exits 2 with "invalid exempt prefix: /abs/"

#### Scenario: Exempt prefix without trailing slash

- **WHEN** `exempt_prefixes` contains `no-slash`
- **THEN** the guard exits 2 with "invalid exempt prefix: no-slash"

### Requirement: Staged paths are judged verbatim

The pre-commit naming guard SHALL judge each staged added or renamed path by its real bytes, so names containing non-ASCII characters or newlines get the same verdict as ASCII names. It SHALL NOT judge git's quoted display form.

#### Scenario: Non-ASCII file in a scratch directory

- **WHEN** `tmp/é.md` is staged
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: Newline in a scratch path

- **WHEN** a file named `tmp/x` + newline + `y.md` is staged
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: Extensionless forbidden suffix with non-ASCII characters

- **WHEN** `note_é_new` is staged
- **THEN** the guard rejects it for its forbidden suffix

#### Scenario: Chinese file name in the OpenSpec archive

- **WHEN** `openspec/changes/archive/2026-01-01-probe/说明.md` is staged
- **THEN** the guard accepts it

### Requirement: Write-time checks ignore paths outside the repository

When the naming guard checks a single absolute path, it SHALL resolve the path physically, including symlinks, against the repository root. A path outside the repository SHALL be accepted, because it can never be committed. A path inside the repository SHALL get its repo-relative verdict, including when it is reached through a symlink or a filesystem alias (a different letter case on a case-insensitive filesystem, a firmlink, or another Unicode normalisation). An absolute path containing a `..` segment SHALL be checked as given, without the outside-repository acceptance.

#### Scenario: Scratch file in the system temp directory

- **WHEN** the write-time hook passes `/tmp/x.md`
- **THEN** the guard exits 0

#### Scenario: Symlinked route into the repository

- **WHEN** the write-time hook passes `<link-to-repo>/scratch/x.md`, where `<link-to-repo>` is a symlink to the repository root
- **THEN** the guard exits 2

#### Scenario: Case variant of the repository path

- **WHEN** on a case-insensitive filesystem the write-time hook passes the repository path spelled in upper case followed by `/scratch/x.md`
- **THEN** the guard exits 2

#### Scenario: Parent-directory segment through a symlink

- **WHEN** the write-time hook passes `<outside>/l/../foo_v2.ts`, where `<outside>/l` is a symlink to the repository's `src`
- **THEN** the guard exits 2

### Requirement: CSS Modules under src are rejected

The naming guard SHALL reject an added or renamed path under `src/` whose file name ends with `.module.css`. It SHALL reach this verdict at both of its enforcement points: for a staged path at commit time, and for a single path argument at write time ("Write-time checks judge repository paths like commits"). It SHALL accept a stylesheet outside `src/`, whatever its name, and SHALL accept `src/app/globals.css`.

#### Scenario: Staged CSS Module under src

- **WHEN** `src/components/editor/EditorView.module.css` or `src/x.module.css` is staged
- **THEN** the guard rejects it as a CSS Module under `src/`

#### Scenario: CSS Module under src at write time

- **WHEN** the write-time hook passes `<repo>/src/components/x.module.css`
- **THEN** the guard exits 2

#### Scenario: Stylesheet outside src

- **WHEN** `docs/x.module.css` or `e2e/fixtures/page.css` is staged
- **THEN** the guard accepts it

#### Scenario: Global stylesheet

- **WHEN** `src/app/globals.css` is staged, or the write-time hook passes `<repo>/src/app/globals.css`
- **THEN** the guard accepts it

### Requirement: Inline comments in constraints.yaml do not change the scratchpad lists

The naming guard SHALL read `code_canonicality.scratchpad_directories.paths` and `exempt_prefixes` the same way whether or not the line ends in an inline comment.

#### Scenario: Scratch path with a commented paths line

- **WHEN** the `paths` line of `constraints.yaml` ends in ` # comment` and a path under `wip/` is checked
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: The comment's words are not scratch directories

- **WHEN** the `paths` line of `constraints.yaml` ends in ` # comment` and a path under `comment/` is checked
- **THEN** the guard does not reject it as a scratchpad directory

#### Scenario: Archive path with a commented exempt_prefixes line

- **WHEN** the `exempt_prefixes` line of `constraints.yaml` ends in ` # comment` and a path under `openspec/changes/archive/` is checked
- **THEN** the guard exempts it as before

### Requirement: Inline comments in constraints.yaml do not change the suffix patterns

The naming guard SHALL read each `code_canonicality.forbidden_suffixes.patterns` line the same way whether or not the line ends in an inline comment.

#### Scenario: Forbidden suffix with a commented pattern line

- **WHEN** the first `forbidden_suffixes` pattern line of `constraints.yaml` ends in ` # comment` and `foo_v2.ts` is checked at write time or staged
- **THEN** the guard rejects it as a forbidden suffix

#### Scenario: An uncommented pattern line is unaffected

- **WHEN** the first `forbidden_suffixes` pattern line of `constraints.yaml` ends in ` # comment` and `fooV2.ts` is checked at write time
- **THEN** the guard rejects it as a forbidden suffix

### Requirement: A naming-guard regex that does not compile fails closed

The naming guard SHALL exit 2 with a message naming the regex when the joined `FORBIDDEN_SUFFIX_RE` or `SCRATCH_DIR_RE` built from `constraints.yaml` does not compile, before it checks any path. It SHALL NOT accept a path because its regex failed to compile.

#### Scenario: Unbalanced forbidden-suffix pattern

- **WHEN** the first `forbidden_suffixes` pattern of `constraints.yaml` has an unbalanced parenthesis and `foo_v2.ts` is checked at write time or staged
- **THEN** the guard exits 2 with `invalid FORBIDDEN_SUFFIX_RE` and prints no `FORBIDDEN_SUFFIX_RE source:` line

#### Scenario: Uncompilable scratchpad path entry

- **WHEN** `scratchpad_directories.paths` of `constraints.yaml` is `["(tmp", "wip"]` and `wip/x.ts` is checked at write time
- **THEN** the guard exits 2 with `invalid SCRATCH_DIR_RE`

### Requirement: Write-time checks read a notebook edit's path

The write-time naming hook SHALL judge the path of a NotebookEdit, sent as `notebook_path`, the same way it judges a `file_path`, whether or not `jq` is installed.

#### Scenario: Notebook edit with a forbidden suffix

- **WHEN** a NotebookEdit payload with `notebook_path` `src/foo_v2.ipynb` is piped to the write-time hook, with `jq` on PATH or without it
- **THEN** the hook exits 2 with `naming violation (write-time)`

#### Scenario: Notebook edit with a clean path

- **WHEN** a NotebookEdit payload with `notebook_path` `src/clean.ipynb` is piped to the write-time hook
- **THEN** the hook exits 0
