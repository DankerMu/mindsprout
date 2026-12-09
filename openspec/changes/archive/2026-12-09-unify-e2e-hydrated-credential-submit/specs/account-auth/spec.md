# Spec Delta

## MODIFIED Requirements

### Requirement: Browser sign-in evidence respects hydration boundaries

Every browser journey that submits credentials through the hydrated sign-in or registration form SHALL do so only after that form becomes interactive, through one shared synchronization that waits for the form's existing hydration marker before filling or clicking, except for the already-hydrated resubmission permitted below. This covers the controlled M2 authentication scenario, the account recovery and queued-save journeys, and every other account and administrator journey that signs in or registers through the form. The controlled scenario SHALL NOT submit credentials through either the JSON authentication API or the native fallback while React Scheduler wakeups are deliberately held. Journeys SHALL NOT accidentally exercise native authentication. These tests SHALL NOT use additional timeout, retry, skip, or weakened session-binding assertions to absorb an early submission.

Evidence that deliberately acts before hydration SHALL remain unsynchronized: the native fallback journeys, and the observations a held-hydration scenario makes before it releases hydration. A held-hydration scenario's eventual credential submission SHALL still use the shared synchronization. A resubmission on a page whose form already hydrated, made to prove that entered values survive a failed submission, MAY refill only the changed field without the shared synchronization. Evidence that fills fields without submitting is outside this requirement.

#### Scenario: Controlled sign-in crosses a held hydration boundary

- **WHEN** the controlled M2 authentication scenario reaches a visible SSR sign-in form while React Scheduler wakeups are held, then releases hydration and signs in
- **THEN** no credential submission occurs before the form becomes interactive, and the subsequent sign-in uses the existing JSON endpoint and establishes the expected session

#### Scenario: Account transitions use hydrated sign-in

- **WHEN** an account recovery or queued-save browser journey signs in through its shared credential flow
- **THEN** it waits for the interactive form before filling or clicking and retains the existing account isolation, redirect, and session assertions

#### Scenario: Every hydrated submission shares one synchronization

- **WHEN** any account or administrator browser journey registers or signs in through the form, including an attempt expected to answer 401, other than a permitted already-hydrated resubmission
- **THEN** the submission goes through the shared hydration-ready synchronization and the journey's own outcome assertions are unchanged

#### Scenario: Already-hydrated resubmission keeps entered values

- **WHEN** an administrator journey's sign-in answers 401 and the journey corrects only the password on the same page
- **THEN** it refills that one field and submits without the shared synchronization, and the previously entered username is still present

#### Scenario: Deliberate pre-hydration evidence is not synchronized

- **WHEN** the native fallback journeys run, or a held-hydration scenario inspects the form before releasing hydration
- **THEN** the native journeys still submit before hydration with their number and assertions unchanged, and the held scenario still observes the form without its hydration marker
