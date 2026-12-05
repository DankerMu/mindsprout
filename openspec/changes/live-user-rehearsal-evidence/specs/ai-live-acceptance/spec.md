# Spec Delta

## ADDED Requirements

### Requirement: User-provider rehearsal diagnostics and success evidence remain truthful

A user-provider rehearsal SHALL report fixed phase labels for configuration/generation and cleanup failures without replacing a primary label or exposing raw exception/configuration values. Success evidence SHALL use a run-specific path and SHALL be captured and reported only after primary work, cleanup and final request-count assertions all pass. A failed rehearsal SHALL NOT present an earlier image as current success evidence.

#### Scenario: Primary and cleanup both fail

- **WHEN** configuration or generation fails and cleanup also fails
- **THEN** the diagnostic contains both fixed phase labels in execution order and contains none of the raw errors or configuration values

#### Scenario: Screenshot capture fails

- **WHEN** primary work, cleanup and final assertions succeed but screenshot capture fails
- **THEN** the diagnostic is a fixed evidence-capture label and no success-evidence path is reported

#### Scenario: Primary failure with screenshot failure armed

- **WHEN** configuration fails and a screenshot failure is armed for any incorrectly attempted capture
- **THEN** the primary fixed label survives, no evidence-capture label or path replaces it, no image is published and no raw exception/configuration value appears

#### Scenario: Cleanup alone fails

- **WHEN** primary work succeeds but cleanup alone fails
- **THEN** only the fixed cleanup label is reported, cleanup was attempted and no success-evidence path or image is published

#### Scenario: Final request-count assertion fails

- **WHEN** otherwise successful work and cleanup produce a genuine final request-count mismatch
- **THEN** the assertion fails before publication and no success-evidence path or image is published

#### Scenario: Failure follows a successful rehearsal

- **WHEN** a successful rehearsal has published an image and a later rehearsal fails before publication
- **THEN** the later run reports no current success-evidence path, creates no replacement image and does not present the earlier path as its own evidence

#### Scenario: Successful publication

- **WHEN** primary work, cleanup and final request-count assertions all succeed in a mock rehearsal
- **THEN** one run-specific post-clear image exists and its unique path is printed only after those successes
