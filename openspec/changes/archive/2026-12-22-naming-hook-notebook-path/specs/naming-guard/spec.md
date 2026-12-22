## ADDED Requirements

### Requirement: Write-time checks read a notebook edit's path

The write-time naming hook SHALL judge the path of a NotebookEdit, sent as `notebook_path`, the same way it judges a `file_path`, whether or not `jq` is installed.

#### Scenario: Notebook edit with a forbidden suffix

- **WHEN** a NotebookEdit payload with `notebook_path` `src/foo_v2.ipynb` is piped to the write-time hook, with `jq` on PATH or without it
- **THEN** the hook exits 2 with `naming violation (write-time)`

#### Scenario: Notebook edit with a clean path

- **WHEN** a NotebookEdit payload with `notebook_path` `src/clean.ipynb` is piped to the write-time hook
- **THEN** the hook exits 0
