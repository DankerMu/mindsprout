# Spec Delta

## MODIFIED Requirements

### Requirement: The limit comes from server environment

The limit SHALL be `AI_DAILY_QUOTA`, a positive integer, with a default of 200 when the variable is unset or empty. Every nonempty value SHALL contain only ASCII digits through absolute input end and SHALL coerce to an integer of at least 1. Any other value SHALL fail environment loading with an error that names the variable and does not expose the input value.

#### Scenario: Default

- **WHEN** `AI_DAILY_QUOTA` is unset
- **THEN** the limit is 200

#### Scenario: Invalid value

- **WHEN** `AI_DAILY_QUOTA` is `0`, `-1` or `ten`
- **THEN** environment loading throws an error naming `AI_DAILY_QUOTA`

#### Scenario: Trailing line terminator

- **WHEN** `AI_DAILY_QUOTA` is `1` followed by LF, CR, U+2028, or U+2029
- **THEN** environment loading throws `EnvConfigError` whose fields contain only `AI_DAILY_QUOTA`, and neither the error message nor its serialized form exposes the raw or escaped input value
