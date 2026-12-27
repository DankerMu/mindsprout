# chat-history Specification

## Purpose

Keep each map's chat turns and history summaries on the server, isolated per user by the database, so the model and the chat panel see the same conversation from any browser, and let the user read or clear it.

## Requirements

### Requirement: A map's chat history is an append-only list of turns and summaries

Each map SHALL have its own chat history, in insertion order. An entry SHALL be one of two kinds:

- a **turn**, holding the user's message, the reply text as streamed, the change counts `{ added, updated, deleted, moved }` as sent in the stream (`ai-chat-api`), a status of `completed`, `stopped` or `failed`, and its creation time;
- a **summary**, holding the summary text written by the model (`ai-context-budget`) and its creation time.

A turn SHALL also hold two nullable numbers used for calibration; their meaning is defined in `ai-context-budget`. When and with which status a turn is stored is defined in `ai-chat-api`. An entry SHALL never be modified after it is stored; entries SHALL only be added, or removed by clearing or by deleting the map. A map with no entries SHALL have an empty history.

#### Scenario: Turn holds what was streamed

- **WHEN** a chat with the message `列出要点` streams the text deltas `好的，` and `已添加。` and one `add_children` op creating two nodes, then `done`
- **THEN** the map's history ends with a turn whose user text is `列出要点`, whose reply is `好的，已添加。`, whose changes are `{ "added": 2, "updated": 0, "deleted": 0, "moved": 0 }` and whose status is `completed`

#### Scenario: Entries keep their order

- **WHEN** three chat turns complete on one map and a summary is added between the second and the third
- **THEN** the history lists turn 1, turn 2, the summary and turn 3, in that order

#### Scenario: Stored rows are never updated

- **WHEN** the application's database role tries to update a stored history row of its own user
- **THEN** the update is refused and the row is unchanged

#### Scenario: New map has an empty history

- **WHEN** a user creates a map and reads its history
- **THEN** the history has no entries

### Requirement: Chat history is isolated per user by row-level security

Chat history rows SHALL be readable, insertable and deletable only by the user who owns their map, enforced by database row-level security against the user identity set for the current transaction, through the same application role as `cloud-map-storage`. A query without a user identity SHALL see no rows, and an insert SHALL be refused. Since map ids are scoped to their owner, a history SHALL belong to the pair of owner and map id.

#### Scenario: Another user's history is invisible

- **WHEN** `alice` has chat turns on her map `M`, and `bob`, who also has a map with id `M`, reads and clears the history of `M`
- **THEN** bob sees only his own entries, his clear removes only his own entries, and alice's history of `M` is unchanged

#### Scenario: History query without a user identity

- **WHEN** a query on the chat history runs through the application role without a user identity set
- **THEN** it returns no rows, and an insert is refused

### Requirement: Deleting a map deletes its chat history

When a map is deleted, every entry of its chat history SHALL be deleted with it. A map later created with the same id by the same user SHALL start with an empty history.

#### Scenario: Map deletion removes history

- **WHEN** a user with two chat turns on map `M` deletes `M` and then saves a new map with id `M`
- **THEN** the history of the new map `M` has no entries, and no history row of the old map remains in the database

### Requirement: The model sees the latest summary and the turns after it

The model's view of a map's history SHALL be the latest summary, if any, followed by every turn stored after it, or every turn when there is no summary, in order and whatever their status. Entries before the latest summary SHALL NOT be part of it. A chat request SHALL carry the model's view as follows: the latest summary opens the Chat task's user message (`ai-provider` "Chat sees the whole map as an addressable outline"), and the turns after it are the prior messages, rendered as `ai-provider` "Prior chat turns are rendered as messages" defines. The summary SHALL NOT be a prior message.

#### Scenario: Model view after a summary

- **WHEN** a map's history is turn 1, turn 2, summary S and turn 3, and the user sends a new message
- **THEN** the prior messages are built from turn 3 only, S opens the user message, and neither turn 1's nor turn 2's text appears in the request

#### Scenario: Model view without a summary

- **WHEN** a map's history holds one `stopped` turn and one `completed` turn
- **THEN** the prior messages are built from both turns, in order

#### Scenario: Empty history

- **WHEN** the user sends the first message on a map with no history
- **THEN** the request carries no prior messages

### Requirement: The panel sees every turn and where summaries took over

The history returned to the editor SHALL be returned in pages, each in insertion order. A summary SHALL be returned only as a marker of its position, without its text; the summary text SHALL never leave the server. The two calibration numbers SHALL never be returned.

A page is cut at a bound: an entry id, or no bound for the newest page. A page SHALL hold:

- the 50 newest turns older than the bound, or all of them when fewer than 50 exist;
- every summary marker older than the bound and newer than the newest turn that is older than the page's turns, or every summary marker older than the bound when no such turn exists.

A summary marker SHALL NOT count toward the 50. A page has an older page exactly when a turn older than the page's turns exists. A page that holds fewer than 50 turns therefore has none. Reading the newest page and then, each time bounded by the first entry of the page just read, every older page SHALL list every turn and every summary marker of the history exactly once.

Paging applies to this view only. The model's view ("The model sees the latest summary and the turns after it") and clearing ("History clear route") are unchanged: the model's view is never cut into pages, and one clear removes the entries of every page.

#### Scenario: Summary text never returned

- **WHEN** a map's history holds fewer than 50 turns and a summary whose text is `摘要正文`
- **THEN** the history returned to the editor contains the summary as a marker in its place, every turn including those before the summary, and no occurrence of `摘要正文`

#### Scenario: A summary among a page's turns does not count toward the 50

- **WHEN** a map's history is turns 1 to 30, a summary, and turns 31 to 60
- **THEN** the newest page holds 51 entries, turns 11 to 60 with the summary marker between turn 30 and turn 31, and has an older page
- **AND** the page bounded by turn 11 holds turns 1 to 10 and has no older page

#### Scenario: A summary between two pages is on the newer page

- **WHEN** a map's history is turns 1 to 50, a summary, and turns 51 to 100
- **THEN** the newest page holds 51 entries, the summary marker first and then turns 51 to 100, and has an older page
- **AND** the page bounded by that summary marker holds turns 1 to 50 and no summary marker, and has no older page

#### Scenario: A summary after the newest turn is on the newest page

- **WHEN** a map's history is three turns followed by a summary
- **THEN** the newest page holds the three turns and then the summary marker, and has no older page

#### Scenario: Paging leaves the model's view whole

- **WHEN** a map's history holds 120 turns and no summary, and the user sends a new message
- **THEN** the prior messages are built from all 120 turns, in order

#### Scenario: Clearing removes every page

- **WHEN** a map's history holds 120 turns, and the user clears it and then reads the newest page
- **THEN** the page holds no entries and has no older page

### Requirement: History read route

`GET /api/maps/{id}/chat` SHALL apply these checks in order, and the first failing check SHALL answer:

1. no valid session, or a present Session binding header that differs from the session's exact username, including an empty one (`account-auth`) → 401 `unauthenticated`;
2. a `before` query parameter that is empty or not a decimal string, which is one or more of the digits `0` to `9` and nothing else → 400 `{ "error": "invalid-cursor" }`;
3. no map `{id}` of the signed-in user → 404 `{ "error": "not-found" }`, also when another user has a map with that id.

Otherwise it SHALL answer 200 `{ "entries": [...], "hasMore": <boolean> }`. `entries` SHALL be one page as "The panel sees every turn and where summaries took over" defines it, oldest first:

- without `before`, the newest page;
- with `before`, the page bounded by that value: only entries whose `id` is smaller, as a number, than `before`.

`before` SHALL only bound the page. A decimal string that names no entry of the map, whatever its length, SHALL NOT be an error and SHALL NOT answer 500. `hasMore` SHALL be `true` exactly when the returned page has an older page, and `false` otherwise.

Each entry SHALL be exactly one of:

- `{ id, kind: "turn", userText, assistantText, changes, status, createdAt }`, where `changes` is `{ added, updated, deleted, moved }` of non-negative integers and `status` is `completed`, `stopped` or `failed`;
- `{ id, kind: "summary", createdAt }`.

`id` SHALL be a decimal string, unique within the history and greater, as a number, than the `id` of every entry stored before it. `createdAt` SHALL be an ISO 8601 timestamp. Reading without `before` and then, while `hasMore` is `true`, with `before` set to the `id` of the first entry of the page just received SHALL return every entry of the history exactly once.

#### Scenario: Read the history

- **WHEN** a signed-in user reads the history of their map holding one completed turn and one summary
- **THEN** the response is 200 with two entries, the turn with every listed field and the summary with only `id`, `kind` and `createdAt`, and `hasMore` is `false`

#### Scenario: Read an empty history

- **WHEN** a signed-in user reads the history of their map that has none
- **THEN** the response is 200 `{ "entries": [], "hasMore": false }`

#### Scenario: Read a map not owned

- **WHEN** `bob` reads the history of an id for which only `alice` has a map
- **THEN** the response is 404 `not-found` and contains none of alice's entries

#### Scenario: Read signed out

- **WHEN** a request without a session cookie reads a history
- **THEN** the response is 401 `unauthenticated`

#### Scenario: Read with a stale binding

- **WHEN** a signed-in user reads a history with a Session binding for a different username
- **THEN** the response is 401 `unauthenticated` and no history is read

#### Scenario: Fifty turns fill one page

- **WHEN** a signed-in user reads, without `before`, the history of their map holding 50 turns and no summary
- **THEN** the response is 200 with all 50 turns, oldest first, and `hasMore` is `false`

#### Scenario: Fifty-one turns take two pages

- **WHEN** a signed-in user reads, without `before`, the history of their map holding 51 turns and no summary, and then reads it with `before` set to the `id` of the first entry received
- **THEN** the first response holds turns 2 to 51 with `hasMore` `true`
- **AND** the second response holds turn 1 alone with `hasMore` `false`

#### Scenario: A hundred and twenty turns take three pages

- **WHEN** a signed-in user reads the history of their map holding 120 turns and no summary, first without `before` and then twice more, each time with `before` set to the `id` of the first entry of the response just received
- **THEN** the responses hold turns 71 to 120 with `hasMore` `true`, turns 21 to 70 with `hasMore` `true`, and turns 1 to 20 with `hasMore` `false`
- **AND** every turn is returned exactly once

#### Scenario: Before the oldest entry of the newest page

- **WHEN** a map holds 120 turns and no summary, and the read carries `before` set to the `id` of turn 71, the oldest entry of the newest page
- **THEN** the response does not contain turn 71, its last entry is turn 70 and its first entry is turn 21

#### Scenario: A cursor that names no entry

- **WHEN** a map holds three turns and the user reads its history with `before=99999999999999999999999999999999`, and then with `before=0`
- **THEN** the first response is 200 with the three turns and `hasMore` `false`
- **AND** the second response is 200 `{ "entries": [], "hasMore": false }`

#### Scenario: Invalid cursor

- **WHEN** a signed-in user reads the history of their own map with `before=abc`, and again with `before=-1`, with `before=1.5` and with an empty `before=`
- **THEN** each response is 400 `invalid-cursor` and contains no entry

#### Scenario: Session checked before the cursor

- **WHEN** a request without a session cookie reads a history with `before=abc`
- **THEN** the response is 401 `unauthenticated`, not 400

#### Scenario: Cursor checked before the map

- **WHEN** `bob` reads, with `before=abc`, the history of an id for which only `alice` has a map
- **THEN** the response is 400 `invalid-cursor`, not 404, and contains none of alice's entries

### Requirement: History clear route

`DELETE /api/maps/{id}/chat` SHALL apply these checks in order, and the first failing check SHALL answer:

1. no valid session, or a present Session binding header that differs from the session's exact username, including an empty one (`account-auth`) → 401 `unauthenticated`;
2. a content type other than `application/json` → 415 (`account-auth` "Mutating API requests are JSON");
3. no map `{id}` of the signed-in user → 404 `{ "error": "not-found" }`, also when another user has a map with that id.

This is the order of `DELETE /api/maps/{id}`. No check SHALL delete anything. Otherwise the route SHALL delete every turn and summary of the map and answer 204, also when the history is already empty. Clearing SHALL NOT change the map itself. After clearing, the next chat request SHALL carry no prior messages.

#### Scenario: Clear the history

- **WHEN** a signed-in user clears the history of their map holding three turns and a summary, then reads it
- **THEN** the clear answers 204, the read answers `{ "entries": [], "hasMore": false }`, and the stored map is unchanged

#### Scenario: Clear an empty history

- **WHEN** a signed-in user clears the history of their map that has none, twice
- **THEN** both responses are 204

#### Scenario: Clear a map not owned

- **WHEN** `bob` clears the history of an id for which only `alice` has a map
- **THEN** the response is 404 `not-found` and alice's history is unchanged

#### Scenario: Clear signed out

- **WHEN** a request without a session cookie clears a history
- **THEN** the response is 401 `unauthenticated` and nothing is deleted

#### Scenario: Form-encoded clear

- **WHEN** a signed-in user sends the clear request for their own map with content type `application/x-www-form-urlencoded`
- **THEN** the response is 415 and the history is unchanged

#### Scenario: Session checked before the content type

- **WHEN** a request without a session cookie sends a form-encoded clear
- **THEN** the response is 401 `unauthenticated`, not 415

#### Scenario: Content type checked before the map

- **WHEN** `bob` sends a form-encoded clear for an id for which only `alice` has a map
- **THEN** the response is 415, not 404, and alice's history is unchanged

### Requirement: History routes published contract matches

`schemas/openapi.yaml` SHALL describe `GET` and `DELETE /api/maps/{id}/chat` with all of the following:

- the optional `before` query parameter of `GET`;
- the 200 body of `GET` with `entries`, both entry shapes and the required boolean `hasMore`;
- the 400 `invalid-cursor` answer of `GET`;
- the 204 answer of `DELETE`;
- the 401 and 404 `not-found` answers of both routes;
- the 415 answer of `DELETE`.

`smoke/api.hurl` SHALL exercise the 401 case, the 200 read of the smoke user's own map with its `hasMore`, the 400 `invalid-cursor` case, the 204 clear of that map, sent as `application/json`, and the 404 case. The key-route inventory in `constraints.yaml` SHALL list the routes as covered by smoke.

#### Scenario: History contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes both history routes with every listed parameter, body and response, and matches the document

#### Scenario: History smoke

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`
- **THEN** the history 401, 200, 400, 204 and 404 cases pass, and the 200 read of the smoke user's empty history answers `{ "entries": [], "hasMore": false }`
