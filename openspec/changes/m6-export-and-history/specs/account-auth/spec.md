## ADDED Requirements

### Requirement: Sign-in accepts passwords shorter than the registration minimum

Sign-in SHALL keep accepting a password of 1–256 UTF-16 code units. The 6-character minimum applies only where a password is set: at registration ("Open registration with a username and password") and at a password change (`account-password`). An account whose stored password is shorter than 6 SHALL sign in like any other account.

The sign-in form SHALL NOT check the password's length before sending and SHALL NOT show `密码至少 6 位`. `POST /api/auth/login` SHALL answer 400 `{ "error": "invalid-input" }` for a password that is empty or longer than 256.

#### Scenario: Account with a short password still signs in

- **WHEN** `bob`, whose password `pw` was set before the 6-character rule, signs in on `/login` with `pw`
- **THEN** he is taken to `/` signed in as `bob`

#### Scenario: Sign-in form applies no minimum

- **WHEN** someone signs in as `alice` on `/login` with the wrong password `abc`
- **THEN** the request is sent and the form shows "用户名或密码错误", not `密码至少 6 位`

#### Scenario: Sign-in bounds are unchanged

- **WHEN** `POST /api/auth/login` receives a password of 1 character and of 256 characters for an account that has that password, and an empty password and one of 257 characters
- **THEN** the first two sign in, and the last two answer 400 `invalid-input` and create no session

### Requirement: The administrator is the account named by ADMIN_USERNAME

The administrator SHALL be the account named by the environment key `ADMIN_USERNAME`. Being the first account to register SHALL NOT make an account the administrator.

- `ADMIN_USERNAME` SHALL be an optional key of 1–64 characters, validated with the other keys in `src/shared/env.ts`. An empty value SHALL count as unset.
- A registration SHALL make the new account the administrator only when both hold: its username equals `ADMIN_USERNAME` exactly, without trimming, case folding or normalisation; and no administrator exists. Every other registration SHALL create a regular user.
- While `ADMIN_USERNAME` is unset, no registration SHALL create an administrator.
- An account that is the administrator SHALL stay the administrator whatever `ADMIN_USERNAME` says: unset, changed, or naming another account.
- There SHALL never be more than one administrator, even when registrations race. The registration advisory lock and the unique index `users_single_admin` SHALL stay.
- Registration is the only point at which the application grants the administrator role. Setting or changing `ADMIN_USERNAME` SHALL NOT promote an account that is already registered. The owner promotes such an account with one SQL statement run as the migration role, and `docs/engineering/database.md` SHALL give that statement.
- `.env.example` SHALL document `ADMIN_USERNAME`.
- The Playwright verification server SHALL set `ADMIN_USERNAME` to `e2e-admin`, the administrator its setup registers. `e2e/global-setup.ts` SHALL keep asserting that the first account it registers is the administrator, and SHALL fail the run otherwise.
- The smoke run SHALL need no `ADMIN_USERNAME` and SHALL assert that no account it registers is the administrator.

#### Scenario: The named account registers first

- **WHEN** `ADMIN_USERNAME` is `owner`, and the first account on an empty database registers as `owner`, followed by a second account
- **THEN** the first is the administrator and the second is not

#### Scenario: The named account races another registration

- **WHEN** `ADMIN_USERNAME` is `owner`, and registrations as `owner` and as `alice` run concurrently against an empty database
- **THEN** both accounts exist and exactly one of them, `owner`, is the administrator

#### Scenario: First registrant under another name is not admin

- **WHEN** `ADMIN_USERNAME` is `owner`, and on an empty database `alice` registers, followed by `owner`
- **THEN** `owner` is the administrator and `alice` is not

#### Scenario: Racing registrations of the named account

- **WHEN** `ADMIN_USERNAME` is `owner` and two registrations as `owner` run concurrently against a database with no administrator
- **THEN** exactly one account `owner` exists and it is the administrator, and the other registration is refused as a taken username

#### Scenario: Username match is exact

- **WHEN** `ADMIN_USERNAME` is `owner`, no administrator exists, and two accounts register: `Owner`, and `owner` followed by one space
- **THEN** neither is the administrator

#### Scenario: Key unset

- **WHEN** `ADMIN_USERNAME` is absent or empty and two accounts register on an empty database
- **THEN** both are regular users and no administrator exists

#### Scenario: Named account registers while another administrator exists

- **WHEN** `root` is the administrator, `ADMIN_USERNAME` is `owner`, and `owner` registers
- **THEN** `owner` is a regular user and `root` is still the only administrator

#### Scenario: Existing administrator outlives the key

- **WHEN** `owner` is the administrator and the server then runs with `ADMIN_USERNAME` unset, or set to `alice`
- **THEN** `owner` is still the administrator each time, and an `alice` who registers then is a regular user

#### Scenario: Setting the key does not promote a registered account

- **WHEN** `alice` registered while `ADMIN_USERNAME` was unset, the server then runs with `ADMIN_USERNAME` set to `alice`, and `alice` signs in
- **THEN** `alice` is not the administrator

#### Scenario: Owner promotes a registered account

- **WHEN** no administrator exists and the statement that `docs/engineering/database.md` gives is run as the migration role for `alice`
- **THEN** `alice` is the administrator

#### Scenario: Index refuses a second administrator

- **WHEN** `owner` is the administrator and a statement run as the migration role marks `alice` as administrator too
- **THEN** the database refuses the statement through `users_single_admin`, and `owner` is still the only administrator

#### Scenario: Key longer than 64 characters

- **WHEN** the environment is loaded with an `ADMIN_USERNAME` of 65 characters
- **THEN** environment validation fails

#### Scenario: Playwright server names its administrator

- **WHEN** `e2e/global-setup.ts` registers `e2e-admin` as its first account against the Playwright verification server, whose database has no administrator
- **THEN** the server runs with `ADMIN_USERNAME` equal to `e2e-admin`, the registration answer has `isAdmin` equal to `true`, and the setup's assertion passes

#### Scenario: Playwright setup fails without its administrator

- **WHEN** `e2e/global-setup.ts` runs against a server whose `ADMIN_USERNAME` is unset
- **THEN** the registration answer has `isAdmin` equal to `false` and the setup fails the run

#### Scenario: Smoke run registers no administrator

- **WHEN** the smoke run registers an account against a server whose environment holds no `ADMIN_USERNAME`
- **THEN** the registration answer has `isAdmin` equal to `false`, and the run asserts it

#### Scenario: Key and promotion are documented

- **WHEN** `.env.example` and `docs/engineering/database.md` are read
- **THEN** `.env.example` names `ADMIN_USERNAME` and says what it does, and `database.md` gives the promotion statement and says to run it as the migration role

## MODIFIED Requirements

### Requirement: Open registration with a username and password

Anyone SHALL be able to register with a username and a password. A username SHALL be 1–64 characters and a password 6–256 UTF-16 code units, with no other format or strength rule. `POST /api/auth/register` SHALL answer 400 `{ "error": "invalid-input" }` for a password shorter than 6, as for every other value outside these bounds. Usernames SHALL be stored and compared exactly as entered: no trimming, case folding or normalisation. A taken username SHALL be refused. A successful registration SHALL sign the new user in. Only a password hash SHALL ever be stored; the password SHALL never be stored, logged or returned.

The registration form SHALL have a 确认密码 field besides 用户名 and 密码; the sign-in form SHALL NOT. Before sending, the hydrated registration form SHALL run two checks in this order, and the first that fails SHALL show its message and send no request:

1. 密码 is shorter than 6 UTF-16 code units: `密码至少 6 位` beside 密码.
2. 确认密码 differs from 密码: `两次输入的密码不一致` beside 确认密码.

At most one of the two messages SHALL show, and each submission SHALL run the checks again. The confirmation SHALL NOT be sent: the request body carries the username and the password only.

#### Scenario: Register and land signed in

- **WHEN** a visitor registers as `alice` on `/register` with `secret` in both 密码 and 确认密码
- **THEN** they are taken to `/` signed in as `alice`, and the header shows `alice`

#### Scenario: Taken username

- **WHEN** `alice` exists and a visitor registers as `alice`
- **THEN** registration is refused with "用户名已被占用" and no account is created

#### Scenario: Usernames are exact

- **WHEN** `alice` exists and a visitor registers as `Alice`
- **THEN** a separate account `Alice` is created

#### Scenario: Out-of-bounds input

- **WHEN** `POST /api/auth/register` receives an empty username, a 65-character username, an empty password, a 5-character password or a 257-character password
- **THEN** it answers 400 `invalid-input` and no account is created

#### Scenario: Password is never stored in plaintext

- **WHEN** an account is registered with password `secret-pw`
- **THEN** the stored credential is a salted hash that does not contain `secret-pw`, and verifying `secret-pw` against it succeeds while verifying `secret-px` fails

#### Scenario: Passwords at the bound

- **WHEN** `POST /api/auth/register` receives a password of 6 characters, one of 256 characters, and `😀😀😀` (6 UTF-16 code units), each with a new username
- **THEN** each account is created

#### Scenario: Short password is refused in the form

- **WHEN** a visitor enters `alice`, `12345` in 密码 and `12345` in 确认密码 on `/register` and submits
- **THEN** `密码至少 6 位` is shown beside 密码, no request is sent and no account is created

#### Scenario: Mismatched confirmation

- **WHEN** a visitor enters `alice`, `secret1` in 密码 and `secret2` in 确认密码 on `/register` and submits
- **THEN** `两次输入的密码不一致` is shown beside 确认密码, no request is sent and no account is created

#### Scenario: Short password is reported before a mismatch

- **WHEN** a visitor enters `12345` in 密码 and `54321` in 确认密码 and submits, then changes 密码 to `secret1`, leaves 确认密码 and submits again
- **THEN** the first submission shows only `密码至少 6 位`, beside 密码
- **AND** the second shows only `两次输入的密码不一致`, beside 确认密码, and neither sends a request

#### Scenario: Confirmation is not sent

- **WHEN** a visitor registers with matching 密码 and 确认密码
- **THEN** the body of the request to `POST /api/auth/register` has the members `username` and `password` and no other

#### Scenario: Sign-in form has no confirmation

- **WHEN** a visitor opens `/login`
- **THEN** the form shows 用户名 and 密码 and no 确认密码 field

## REMOVED Requirements

### Requirement: First account becomes the single admin

**Reason**: Being the first account to register no longer makes an account the administrator. On a public deployment the first registrant can be anyone, so the rule is replaced, not adjusted: its name and its two scenarios, "First registrant is admin" and "Racing first registrations", state what is no longer true.

**Migration**: "The administrator is the account named by ADMIN_USERNAME" replaces it. An administrator already in the database stays the administrator. A deployment that relied on the first registrant sets `ADMIN_USERNAME` before the named account registers, or promotes a registered account with the SQL statement `docs/engineering/database.md` gives. The single-administrator guarantee, the registration advisory lock and the index `users_single_admin` carry over unchanged.
