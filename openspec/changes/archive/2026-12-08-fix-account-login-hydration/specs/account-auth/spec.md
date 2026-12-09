# Spec Delta

## ADDED Requirements

### Requirement: Browser sign-in evidence respects hydration boundaries

The controlled M2 authentication scenario and the account recovery and queued-save browser journeys SHALL perform hydrated credential sign-in only after the existing sign-in form becomes interactive. The controlled scenario SHALL NOT submit credentials through either the JSON authentication API or the native fallback while React Scheduler wakeups are deliberately held. The account journeys SHALL synchronize before filling or clicking so they do not accidentally exercise native authentication. These tests SHALL NOT use additional timeout, retry, skip, or weakened session-binding assertions to absorb an early submission.

#### Scenario: Controlled sign-in crosses a held hydration boundary

- **WHEN** the controlled M2 authentication scenario reaches a visible SSR sign-in form while React Scheduler wakeups are held, then releases hydration and signs in
- **THEN** no credential submission occurs before the form becomes interactive, and the subsequent sign-in uses the existing JSON endpoint and establishes the expected session

#### Scenario: Account transitions use hydrated sign-in

- **WHEN** an account recovery or queued-save browser journey signs in through its shared credential flow
- **THEN** it waits for the interactive form before filling or clicking and retains the existing account isolation, redirect, and session assertions
