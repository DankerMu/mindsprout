# map-versions Specification

## Purpose

Keep earlier contents of each map on the server as versions, stored when a save overwrites them and isolated per user by the database, and let the user list them and restore one in place from the editor.

## Requirements

### Requirement: Versions are stored per map and isolated per user by row-level security

Versions SHALL be stored in the table `map_versions`, created by one numbered migration (`cloud-map-storage` "Schema is managed by ordered migrations"). Version rows SHALL be readable, insertable and deletable only by the user who owns their map. This SHALL be enforced by database row-level security, enabled and forced on the table, against the user identity set for the current transaction, through the same application role as `cloud-map-storage`. A query without a user identity SHALL see no rows, and an insert SHALL be refused. Since map ids are scoped to their owner, a version SHALL belong to the pair of owner and map id.

The application role SHALL hold `select`, `insert` and `delete` on the table and SHALL NOT hold `update`: a stored version SHALL never be modified.

When a map is deleted, every version of it SHALL be deleted with it. A map later created with the same id by the same user SHALL start with no version.

#### Scenario: Another user's versions are invisible

- **WHEN** `alice` has two versions of her map `M`, and `bob`, who also has a map with id `M` and one version of it, lists the versions of `M`
- **THEN** bob's list holds only his own version, and alice's two versions are unchanged

#### Scenario: Version query without a user identity

- **WHEN** a query on `map_versions` runs through the application role without a user identity set
- **THEN** it returns no rows, and an insert is refused

#### Scenario: Stored versions are never updated

- **WHEN** the application's database role tries to update a version row of its own user
- **THEN** the update is refused and the row is unchanged

#### Scenario: Row-level security is forced

- **WHEN** the table `map_versions` is inspected after the migrations ran
- **THEN** row-level security is enabled and forced on it, and the application role owns neither the table nor an `update` privilege on it

#### Scenario: Map deletion removes its versions

- **WHEN** a user whose map `M` has three versions deletes `M` and then saves a new map with id `M`
- **THEN** the new map `M` has no version, and no version row of the old map remains in the database

### Requirement: A version holds a map's roots and their node count

A version SHALL hold exactly: the `roots` of its map as they were stored, the number of nodes in those `roots`, and its creation time. The node count SHALL be taken when the version is written and SHALL count every node of every root: the primary root, floating roots and the descendants of collapsed nodes included. A version SHALL hold no title and nothing else of the map.

Each version SHALL have an id of its own. Wherever this capability orders the versions of a map, the newest SHALL be the one with the highest id, and older and oldest follow the same order; a version's creation time decides no order.

#### Scenario: Node count covers every root

- **WHEN** a version is stored of `roots` holding a primary root with two children, one of them collapsed with one child of its own, and a floating root with one child
- **THEN** the version's node count is 6

#### Scenario: Roots are kept without loss

- **WHEN** a version is stored of `roots` holding a floating root at (300, 200) with a collapsed, coloured child that carries a note, and that version is later restored
- **THEN** the restored map's `roots` deep-equal the `roots` the version was stored of

#### Scenario: Newest is the highest id

- **WHEN** a map has two versions and the one with the higher id carries the earlier creation time
- **THEN** the version list returns the one with the higher id first

### Requirement: A save stores the overwritten roots as a version

A save (`PUT /api/maps/{id}`) SHALL run in one transaction. Before it replaces a stored map it SHALL lock the stored row, and it SHALL store the stored `roots` as a version when all three hold:

1. a map is stored under that id for the user; the first save of a map stores no version;
2. the stored `roots` differ from the incoming `roots`, compared as `jsonb` in the database, so a difference of key order or whitespace alone is no difference;
3. the map has no version, or its newest version is at least 10 minutes old by the database clock.

When any of the three does not hold, the save SHALL store no version and SHALL replace the map as it does today. A version stored by a restore ("A restore replaces the map's roots in one transaction") counts as the newest version in condition 3.

Versions exist for schema version 1 only: a save over a stored row whose schema version is not 1 SHALL store no version, whatever the three conditions say.

Which content the version holds is defined in "A version holds the overwritten content, not the incoming one".

Saves of one map SHALL take effect one after another: each SHALL evaluate the three conditions against the map and the versions the save before it left.

#### Scenario: First save stores no version

- **WHEN** a user saves a map under an id they have no map for
- **THEN** the save answers 204 and the map has no version

#### Scenario: First changed save stores the overwritten content

- **WHEN** a map stored with only its primary root and with no version is saved with three children added under that root
- **THEN** the save answers 204 and the map has one version whose node count is 1

#### Scenario: Changed save 9 minutes after the newest version

- **WHEN** the newest version of a map was stored 9 minutes ago by the database clock and the map is saved with changed `roots`
- **THEN** the save answers 204, the stored map holds the incoming `roots`, and no version is added

#### Scenario: Changed save 10 minutes after the newest version

- **WHEN** the newest version of a map was stored exactly 10 minutes ago by the database clock and the map is saved with changed `roots`
- **THEN** one version is added, holding the `roots` that were stored before the save

#### Scenario: Title-only change stores no version

- **WHEN** a map with no version is saved with a new title and the same `roots`
- **THEN** the stored map has the new title and the map has no version

#### Scenario: Unchanged roots store no version

- **WHEN** a map with no version is saved again with the same `roots` and a later `updatedAt`
- **THEN** the map has no version

#### Scenario: Key order is no difference

- **WHEN** a map with no version is saved with `roots` that equal the stored ones but are serialised with their object keys in another order
- **THEN** the map has no version

#### Scenario: The 10-minute condition reads the newest version

- **WHEN** the version of a map with the highest id was stored 11 minutes ago by the database clock, a version with a lower id carries a creation time one minute ago, and the map is saved with changed `roots`
- **THEN** one version is added

#### Scenario: Stored row of another schema version

- **WHEN** the store holds a map row with schema version 2 and no version, and a save with other `roots` reaches that id
- **THEN** the map has no version after the save

#### Scenario: A restore's version counts as the newest

- **WHEN** a version of a map is restored and the map is saved with changed `roots` one minute later
- **THEN** the save adds no version

#### Scenario: Concurrent saves store one version

- **WHEN** two saves with different changed `roots` reach a map with no version at the same time
- **THEN** the map has exactly one version, holding the `roots` that were stored before both saves

### Requirement: A version holds the overwritten content, not the incoming one

A version stored by a save SHALL hold the `roots` that were stored before that save, which the save overwrites. It SHALL NOT hold the incoming `roots`: after the save they are the live map. A version stored by a restore SHALL likewise hold the `roots` the restore replaces.

#### Scenario: A save's version is the overwritten content

- **WHEN** a map stored with 3 nodes and with no version is saved with 5 nodes
- **THEN** the map has one version whose node count is 3, and `GET /api/maps/{id}` answers the 5-node map

#### Scenario: Restoring that version brings the overwritten content back

- **WHEN** a map stored with `roots` R1 and with no version is saved with `roots` R2, and the resulting version is then restored
- **THEN** the restored map's `roots` deep-equal R1

### Requirement: A map keeps at most 20 versions

After a version is stored, by a save or by a restore, the same transaction SHALL delete every version of that map except its newest 20. Retention SHALL apply per map of a user and SHALL NOT touch another map's versions.

A version SHALL NOT be removed because of its age. A version SHALL be removed only by retention or with its map.

#### Scenario: The 21st version removes the oldest

- **WHEN** a map has 20 versions, the newest at least 10 minutes old, and the map is saved with changed `roots`
- **THEN** the map has 20 versions: the one just stored and the 19 newest of the earlier ones, and the oldest earlier version is gone

#### Scenario: Retention is per map

- **WHEN** a user's maps `A` and `B` each have 20 versions and a save of `A` stores a version
- **THEN** `A` has 20 versions and `B` still has its same 20

#### Scenario: An old version does not expire

- **WHEN** a map has three versions, the newest stored 90 days ago, and the user lists its versions
- **THEN** the list holds all three

### Requirement: Saving keeps its API contract

`PUT /api/maps/{id}` SHALL keep its request, its answers and its check order (`cloud-map-storage` "Map API contract" and "Saved maps are validated"). Whether a version was stored SHALL NOT show in the answer. A save that is refused SHALL store no version.

A failure to store the version SHALL fail the save: the transaction SHALL roll back, the route SHALL answer 500 as for any store failure, and neither the map nor any version SHALL be written.

#### Scenario: A save that stores a version answers as before

- **WHEN** a signed-in client saves a map with changed `roots` and the save stores a version
- **THEN** the response is 204 with no body, and a following get answers the saved envelope

#### Scenario: A refused save stores no version

- **WHEN** a map with no version is saved with changed `roots` in a body that fails validation
- **THEN** the save answers 400 `invalid-map`, the stored map is unchanged and the map has no version

#### Scenario: A version-store failure fails the save

- **WHEN** a save should store a version and storing that version fails
- **THEN** the save answers 500, the stored map is the one from before the save, and no version is added

### Requirement: Version list route

`GET /api/maps/{id}/versions` SHALL apply these checks in order, and the first failing check SHALL answer:

1. no valid session, or a present Session binding header that differs from the session's exact username, including an empty one (`account-auth`) → 401 `unauthenticated`;
2. no map `{id}` of the signed-in user → 404 `{ "error": "not-found" }`, also when another user has a map with that id.

Otherwise it SHALL answer 200 `{ "versions": [...] }` with the map's versions, newest first, at most 20. Each version SHALL be exactly `{ id, createdAt, nodeCount }`: `id` a decimal string unique among the versions, `createdAt` an ISO 8601 timestamp, and `nodeCount` an integer. The route SHALL NOT return the `roots` of a version.

A failure of the store SHALL answer 500 `{ "error": "internal" }` (`api-failure-diagnostics` "API route failures log a safe, allow-listed cause").

#### Scenario: List the versions

- **WHEN** a signed-in user lists the versions of their map that has a version of 3 nodes and a newer one of 5 nodes
- **THEN** the response is 200 with two versions, the 5-node one first, each with only `id`, `createdAt` and `nodeCount`

#### Scenario: List a map without versions

- **WHEN** a signed-in user lists the versions of their map that has none
- **THEN** the response is 200 `{ "versions": [] }`

#### Scenario: List at the cap

- **WHEN** a signed-in user lists the versions of their map that has 20
- **THEN** the response is 200 with 20 versions, newest first

#### Scenario: List a map not owned

- **WHEN** `bob` lists the versions of an id for which only `alice` has a map
- **THEN** the response is 404 `not-found` and contains none of alice's versions

#### Scenario: List signed out

- **WHEN** a request without a session cookie lists versions
- **THEN** the response is 401 `unauthenticated`

#### Scenario: List with a stale binding

- **WHEN** a signed-in user lists versions with a Session binding for a different username
- **THEN** the response is 401 `unauthenticated` and no version is read

#### Scenario: Session checked before the map

- **WHEN** a request without a session cookie lists the versions of an id no user has a map for
- **THEN** the response is 401 `unauthenticated`, not 404

#### Scenario: List when the store fails

- **WHEN** a signed-in user lists the versions of their map and the store fails
- **THEN** the response is 500 `{ "error": "internal" }`

### Requirement: Version restore route

`POST /api/maps/{id}/versions/{versionId}/restore`, sent with the body `{}`, SHALL apply these checks in order, and the first failing check SHALL answer:

1. no valid session, or a present Session binding header that differs from the session's exact username, including an empty one (`account-auth`) → 401 `unauthenticated`;
2. a content type other than `application/json` → 415 (`account-auth` "Mutating API requests are JSON");
3. no map `{id}` of the signed-in user → 404 `{ "error": "not-found" }`, also when another user has a map with that id;
4. a map whose stored schema version is not 1 → the answer `GET /api/maps/{id}` gives for that map: 409 `{ "error": "unsupported-schema-version", "found": <n> }` (`cloud-map-storage` "Map API contract"). Versions exist for schema version 1 only;
5. a `versionId` that is not a decimal string, that is a decimal string beyond the range of version ids, or that names no version of that map → 404 `{ "error": "not-found" }`. A version of another map, of the same user or of another, names no version of that map.

No failing check SHALL change the map or any version. Otherwise the route SHALL restore the version ("A restore replaces the map's roots in one transaction") and answer 200 with the body `GET /api/maps/{id}` answers for the map after the restore (`cloud-map-storage` "Map API contract").

The route SHALL NOT inspect the request body: with the JSON content type, a body other than `{}` restores as `{}` does, and nothing in a body changes what is restored.

A failure of the store SHALL answer 500 `{ "error": "internal" }` (`api-failure-diagnostics` "API route failures log a safe, allow-listed cause").

#### Scenario: Restore a version

- **WHEN** a signed-in user whose map `M` is titled `计划` and holds `roots` R2 posts `{}` to the restore route of a version of `M` that holds R1
- **THEN** the response is 200 `{ schemaVersion, map }` whose `map.roots` deep-equal R1 and whose `map.title` is `计划`
- **AND** a following `GET /api/maps/M` answers the identical body

#### Scenario: Restore on a map not owned

- **WHEN** `bob` posts a restore for an id for which only `alice` has a map, with the id of one of alice's versions
- **THEN** the response is 404 `not-found`, and alice's map and versions are unchanged

#### Scenario: Version of another map

- **WHEN** a user who owns maps `A` and `B` posts a restore to `/api/maps/A/versions/<id of a version of B>/restore`
- **THEN** the response is 404 `not-found`, and neither map nor any version is changed

#### Scenario: Unknown version

- **WHEN** a signed-in user posts a restore for their own map with a decimal `versionId` that names none of its versions
- **THEN** the response is 404 `not-found` and the map is unchanged

#### Scenario: Version id that is not a decimal string

- **WHEN** a signed-in user posts a restore for their own map with the `versionId` `abc`
- **THEN** the response is 404 `not-found` and the map is unchanged

#### Scenario: Version id beyond the id range

- **WHEN** a signed-in user posts a restore for their own map with the `versionId` `99999999999999999999999999`
- **THEN** the response is 404 `not-found`, not a server error, and the map is unchanged

#### Scenario: A body other than {} is not inspected

- **WHEN** a signed-in user posts a restore of a version that holds R1, with the content type `application/json` and the body `{ "roots": [] }`
- **THEN** the response is 200 and the map's `roots` deep-equal R1

#### Scenario: A body that is not JSON is not inspected

- **WHEN** a signed-in user posts a restore of a version that holds R1, with the content type `application/json` and the body `not json`
- **THEN** the response is 200 and the map's `roots` deep-equal R1

#### Scenario: Map of another schema version

- **WHEN** the user's store holds a map row with schema version 2 that has a version, and the user posts a restore of that version
- **THEN** the response is the one `GET /api/maps/{id}` gives for that map, 409 `unsupported-schema-version` with `found` 2, and the row and its versions are unchanged

#### Scenario: Schema version checked before the version id

- **WHEN** the user's store holds a map row with schema version 2, and the user posts a restore for it with the `versionId` `abc`, and again with a decimal `versionId` that names none of its versions
- **THEN** each response is 409 `unsupported-schema-version` with `found` 2, not 404

#### Scenario: Restore signed out

- **WHEN** a request without a session cookie posts a restore
- **THEN** the response is 401 `unauthenticated` and nothing is changed

#### Scenario: Form-encoded restore

- **WHEN** a signed-in user posts a restore of a version of their own map with content type `application/x-www-form-urlencoded`
- **THEN** the response is 415, and the map and its versions are unchanged

#### Scenario: Session checked before the content type

- **WHEN** a request without a session cookie posts a form-encoded restore
- **THEN** the response is 401 `unauthenticated`, not 415

#### Scenario: Content type checked before the map

- **WHEN** `bob` posts a form-encoded restore for an id for which only `alice` has a map
- **THEN** the response is 415, not 404, and alice's map is unchanged

### Requirement: A restore replaces the map's roots in one transaction

A restore SHALL run in one transaction that locks the map row and then:

1. stores the map's current `roots` as a version. The conditions of "A save stores the overwritten roots as a version" SHALL NOT apply: the version is stored whatever the age of the newest version, and whether or not the current `roots` equal those of the version being restored;
2. replaces the map's `roots` with the `roots` of the version being restored;
3. sets the map's `updatedAt` to the server's time;
4. applies the retention of "A map keeps at most 20 versions".

The map's title, and everything of the map other than `roots` and `updatedAt`, SHALL stay as it was. The version being restored SHALL be read before the retention runs, so a restore of the oldest of 20 versions SHALL still restore its content. A restore SHALL NOT remove the version it restores, except by that retention.

The restore SHALL be atomic: when any step fails, the route SHALL answer the 500 `internal` of "Version restore route" and neither the map nor any version SHALL be changed. A restore and a save of the same map SHALL take effect one after the other, never interleaved.

#### Scenario: Current content becomes a version regardless of the 10-minute rule

- **WHEN** a map holds 5 nodes and has two versions, the newest stored one minute ago, and the user restores the older one, of 3 nodes
- **THEN** the map has three versions, the newest of them with node count 5, and the restored 3-node version is still listed

#### Scenario: Restoring content equal to the current content

- **WHEN** a map whose `updatedAt` is T0 holds `roots` R1 and has one version that also holds R1, and the user restores that version at the later server time T1
- **THEN** the map has two versions that both hold R1, its `roots` deep-equal R1, and its `updatedAt` is T1

#### Scenario: A restore can be taken back

- **WHEN** a map holds `roots` R2, the user restores a version that holds R1, and then restores the newest version of the list
- **THEN** the map's `roots` deep-equal R2 again

#### Scenario: Restore keeps the title

- **WHEN** a map titled `旧标题` gets a version, is renamed to `新标题`, and that version is restored
- **THEN** the map's title is `新标题`

#### Scenario: Restore sets updatedAt

- **WHEN** a map whose `updatedAt` is T0 is restored to a version at the later server time T1
- **THEN** the answered and the stored map's `updatedAt` is T1, and `GET /api/maps` lists that map before every map updated earlier than T1

#### Scenario: Restore the oldest of 20 versions

- **WHEN** a map has 20 versions and the user restores the oldest one, which holds R1, while the map holds R2
- **THEN** the map's `roots` deep-equal R1, the map has 20 versions, the newest of them holds R2, and the restored version is no longer listed

#### Scenario: A failing restore changes nothing

- **WHEN** replacing the map's `roots` fails after the current `roots` were stored as a version in the same restore
- **THEN** the response is 500 `{ "error": "internal" }`, the map holds the `roots`, title and `updatedAt` from before the request, and no version was added or removed

#### Scenario: A save during a restore waits

- **WHEN** a restore of a map is held inside its transaction after locking the map row, a save of that map with other `roots` is invoked, and the restore is then released
- **THEN** the save takes effect after the restore: the stored map holds the save's `roots`, and the save added no version because the restore's version is less than 10 minutes old

### Requirement: Version routes published contract matches

`schemas/openapi.yaml` SHALL describe `GET /api/maps/{id}/versions` and `POST /api/maps/{id}/versions/{versionId}/restore` with the 200 `versions` body and its version shape, the 200 map envelope of the restore, the 401 and 404 `not-found` answers of both routes, and the 409 `unsupported-schema-version` answer and the 415 answer of the `POST`. The 409 SHALL use the `UnsupportedSchemaVersion` schema that `GET /api/maps/{id}` already uses. The published OpenAPI snapshot SHALL match the document. `smoke/api.hurl` SHALL exercise both routes on the smoke user's own map: the 200 list and the 200 restore, sent as `application/json`. The key-route inventory of `constraints.yaml` (`verification.key_api_routes`) SHALL list both routes as covered by smoke.

#### Scenario: Version contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes both version routes with every listed response, and matches the document

#### Scenario: The restore's 409 is published

- **WHEN** the restore route's responses in `schemas/openapi.yaml` are inspected
- **THEN** they include 409 with the `UnsupportedSchemaVersion` schema, the one the 409 of `GET /api/maps/{id}` refers to

#### Scenario: Version smoke

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`
- **THEN** the version list and the version restore cases pass

#### Scenario: Key-route inventory

- **WHEN** `verification.key_api_routes` in `constraints.yaml` is inspected
- **THEN** it lists `/api/maps/{id}/versions` and `/api/maps/{id}/versions/{versionId}/restore`, each as covered by `smoke/api.hurl`

### Requirement: The 版本 button opens the version history

At a viewport width of 640 px or more, the editor header SHALL hold a button 版本 in the place `editor-chrome` "The header holds its controls in a fixed order" keeps for other capabilities' header controls, after the 导出 button (`map-export`). Below 640 px, 版本 SHALL be an entry of the header's overflow menu (`responsive-viewing` "The narrow editor header collapses into an overflow menu") and SHALL NOT be in the header row. It SHALL be the entry directly after 导出, whose place `map-export` "导出 is an overflow menu entry below 640 px" defines.

Activating 版本, at either width, SHALL open the 版本历史 dialog ("The 版本历史 dialog lists the map's versions"). 版本 SHALL be disabled while an AI session of any kind (Generate, Grow, Import or Chat) runs, at every width: the header button and the overflow menu entry alike.

#### Scenario: Header position at desktop width

- **WHEN** a map is open at a viewport 1280 px wide
- **THEN** the header shows the button 版本 after 导出 and before the 对话 button

#### Scenario: The button opens the dialog

- **WHEN** no AI session runs and the user activates 版本
- **THEN** a dialog titled 版本历史 is shown

#### Scenario: Disabled during an AI session

- **WHEN** a generation, a Grow session, an Import session and a Chat session each run
- **THEN** 版本 is disabled during each of them, and enabled again once the session has ended

#### Scenario: Overflow entry below 640 px

- **WHEN** a map is open at a viewport 390 px wide and the user opens the header's overflow menu and chooses 版本
- **THEN** the header row held no 版本 button, the overflow menu offered 版本 as the entry after 导出, and the 版本历史 dialog is shown

#### Scenario: Disabled in the overflow menu

- **WHEN** a Grow session runs at a viewport 390 px wide and the user opens the header's overflow menu
- **THEN** the 版本 entry is disabled, and it is enabled again once the session has ended

### Requirement: The 版本历史 dialog lists the map's versions

The dialog SHALL be modal, SHALL be titled 版本历史 and SHALL be built on the shared dialog (`ui-foundation` "Shared controls come from one vendored component set"). It SHALL close the ways the shared dialog closes: this capability adds no way to close it besides the close after a successful restore and after a flushed save answered 401 ("Restoring replaces the editor's document") and the close after a restore answered 401 ("A failed restore changes nothing in the editor"). It removes none, except that the dialog cannot be closed while a restore is in flight ("A restore in flight holds the dialog"). It SHALL read the map's versions ("Version list route") each time it opens and SHALL NOT show a list kept from an earlier opening.

- **Reading.** While the read is pending, the dialog SHALL show the shared loading presentation (`page-states` "Pending content uses one loading presentation") with the text `正在读取版本…`.
- **Failed read.** A read that fails, by a missing response or by any answer other than 200, a 401 included, SHALL show `读取版本失败` and a 重试 button. 重试 SHALL read the list again. A failed read SHALL raise no editor notice; a 401 SHALL NOT show the session-expiry notice.
- **Rows.** A list with versions SHALL show one row per version, in the order the route returns them. A row SHALL show `<time> · <n> 个节点` and a 恢复 button whose accessible name is `恢复 <time> 的版本`. `<time>` is the version's `createdAt` in the shared timestamp format the library uses for a map's last-updated time (`map-library` "List maps"); `<n>` is its `nodeCount`.
- **No versions.** An empty list SHALL show `还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。` and no row.

The dialog SHALL offer no preview of a version, no control that stores a version on demand and no way to name a version: 恢复 is the only control of a row.

#### Scenario: Loading, then rows

- **WHEN** the user opens the dialog for a map with two versions and the list has not arrived yet
- **THEN** the dialog shows the shared loading presentation with the text `正在读取版本…`
- **AND** once the list arrives it shows two rows, the newer version first, each with a 恢复 button

#### Scenario: Row text

- **WHEN** the list holds a version with `nodeCount` 12
- **THEN** its row reads `<time> · 12 个节点`, where `<time>` is that version's `createdAt` in the shared timestamp format and not the raw ISO string

#### Scenario: Accessible name of 恢复

- **WHEN** the dialog shows two rows
- **THEN** the 恢复 button of each row has the accessible name `恢复 <time> 的版本` with its own row's time

#### Scenario: Empty list

- **WHEN** the user opens the dialog for a map with no version
- **THEN** the dialog shows `还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。` and no 恢复 button

#### Scenario: Failed read and retry

- **WHEN** the list request fails as the dialog opens, and the user activates 重试 once the route answers again
- **THEN** the dialog first shows `读取版本失败` and a 重试 button, and after 重试 it shows the map's versions

#### Scenario: A 401 fails the read like any failure

- **WHEN** the user opens the dialog and the list request is answered 401
- **THEN** the dialog shows `读取版本失败` and a 重试 button, and the notice `登录已过期，请在新标签页重新登录后继续编辑` is not shown

#### Scenario: The dialog is modal

- **WHEN** the dialog is open
- **THEN** the editor outside the dialog cannot be operated

#### Scenario: Closing restores nothing

- **WHEN** the dialog shows its list and the user closes it without activating 恢复
- **THEN** no restore request was sent and the map in the editor is unchanged

#### Scenario: Each opening reads again

- **WHEN** the user opens the dialog and sees one version, closes it, a save stores a second version, and the user opens the dialog again
- **THEN** a second list request is sent and the dialog shows two versions

#### Scenario: A row offers 恢复 only

- **WHEN** the dialog shows a list of versions
- **THEN** each row holds exactly one control, 恢复, and the dialog holds no control that stores a version

### Requirement: 恢复 asks for confirmation

Activating 恢复 on a row SHALL open the shared confirmation dialog with the question `恢复到 <time> 的版本吗？当前内容会先存为一个版本。`, the confirming button 恢复 and 取消. `<time>` is the row's time. `ui-foundation` "The shared confirmation dialog behaves the same everywhere" is binding here. Cancelling SHALL send no request and SHALL leave the 版本历史 dialog open with its list.

#### Scenario: Confirmation text and buttons

- **WHEN** the user activates 恢复 on the row of a version
- **THEN** a confirmation asks `恢复到 <time> 的版本吗？当前内容会先存为一个版本。` with that row's time, and offers exactly 恢复 and 取消

#### Scenario: 取消 restores nothing

- **WHEN** the confirmation is open and the user chooses 取消, or presses Escape
- **THEN** the confirmation closes, no save and no restore request is sent, the map in the editor is unchanged, and the 版本历史 dialog still shows its list

### Requirement: Restoring replaces the editor's document

When the user confirms 恢复, the editor SHALL act in this order:

1. flush a pending save and wait for it to settle (`map-persistence` "Autosave after every change"). When that save fails, the editor SHALL send no restore request and restore nothing, the 版本历史 dialog SHALL stay open, and the failure SHALL show as `map-persistence` "Save failures are visible" defines. When that save is answered 401, the dialog SHALL close instead, as for a restore answered 401, so that the session-expiry notice can be reached;
2. send the restore request for that version ("Version restore route"), with the body `{}`.

The restore request SHALL go through the same in-session operation queue as the map repository's requests (`map-persistence` "Same-session persistence operations retain invocation order"): it waits for every earlier pending operation of the session, and a later operation waits for it. It SHALL carry the Session binding and be bound to the invoking account as `account-auth` "Deferred map operations remain bound to the invoking account" defines for those requests.

When the restore answers 200, the editor SHALL:

- replace its document with the map of the answer;
- clear the undo history and the redo history, so the restore cannot be undone with 撤销;
- clear the selection;
- show the save status 已保存 (`map-persistence` "Editor header shows the save status"); the replacement is not an edit and SHALL NOT send a save;
- close the 版本历史 dialog;
- raise the notice `已恢复到 <time> 的版本` with the level `info`, in addition to the notices that `notices` "The editor shows one levelled notice at a time" lists for that level; `<time>` is the row's time. The notice carries no action.

The map's link, its title and its chat history SHALL be unchanged by a restore.

#### Scenario: Restore from the dialog

- **WHEN** the save status is 已保存, the map has a version of 3 nodes, the canvas shows 5 nodes with one selected, and the user confirms 恢复 on that version
- **THEN** the canvas shows the 3 nodes of the version, nothing is selected, the header shows 已保存, the 版本历史 dialog is closed, and the notice `已恢复到 <time> 的版本` is shown with `data-level="info"`
- **AND** the only request sent after the confirmation is the restore request

#### Scenario: Undo and redo are unavailable after a restore

- **WHEN** the user makes two edits, undoes one, and then restores a version
- **THEN** 撤销 and 重做 are both disabled, and Cmd/Ctrl+Z changes nothing

#### Scenario: A pending save is flushed first

- **WHEN** the user renames a node, opens the dialog within the save delay and confirms 恢复 on a version
- **THEN** the save carrying the rename completes before the restore request is sent
- **AND** after the restore the newest version of the map holds the renamed node

#### Scenario: A flush answered 401 closes the dialog

- **WHEN** the user confirms 恢复 with an unsaved edit and the flushed save is answered 401
- **THEN** no restore request is sent, the 版本历史 dialog is closed and the session-expiry notice of `account-auth` "Session expiry while editing keeps pending edits" shows

#### Scenario: A failed flush restores nothing

- **WHEN** the user renames a node, confirms 恢复 on a version within the save delay, and the save request fails
- **THEN** no restore request is sent, the canvas still shows the rename, the header shows 保存失败 with its 重试 control, and the 版本历史 dialog is still open

#### Scenario: The restore waits in the session queue

- **WHEN** a request of the session's map repository is held before it settles, the user confirms 恢复 with no edit pending, and the held request is then released
- **THEN** the restore request is not sent before the held request settles, and is sent after it

#### Scenario: The restore is bound to the invoking account

- **WHEN** Alice confirms 恢复 behind a request that has not settled, Bob signs in through another tab sharing the browser cookie jar, and the request then settles
- **THEN** the restore request carries Alice's Session binding and is answered 401 `unauthenticated`, and no map or version of Alice or of Bob is changed

#### Scenario: Link, title and chat history stay

- **WHEN** a map at `/maps/M` titled `计划` has two chat turns and the user restores a version of it
- **THEN** the address is still `/maps/M`, the header title is `计划`, and the chat panel still lists the two turns

#### Scenario: Reload after a restore

- **WHEN** the user restores a version and reloads the page
- **THEN** the canvas shows the restored content

### Requirement: A restore in flight holds the dialog

A restore SHALL be in flight from the moment the user confirms 恢复 until it settles. It settles when the flushed save fails, or when the restore request is answered or fails without a response ("Restoring replaces the editor's document", "A failed restore changes nothing in the editor"). The time the restore request waits in the session queue is part of the flight.

While a restore is in flight:

- the 版本历史 dialog SHALL show `正在恢复…` above its list, with `role="status"`;
- every 恢复 button of the dialog SHALL be disabled, so no second restore can be confirmed;
- the dialog SHALL NOT close: its close control SHALL be disabled, and Escape and a press outside the dialog SHALL do nothing;
- the dialog stays modal ("The 版本历史 dialog lists the map's versions"), so nothing outside it can be operated: not 导出, not 版本, not 对话, no tree edit and no control or shortcut that starts an AI session;
- the editor SHALL send no second restore request: a restore invoked while one is in flight SHALL be ignored.

When the restore settles, `正在恢复…` SHALL go and the outcome SHALL be the one its requirement defines: after a 200 and after a 401 the dialog closes; after any other failure the dialog stays open, its 恢复 buttons are enabled and it can be closed again.

#### Scenario: Escape during a held restore

- **WHEN** the user confirms 恢复, the restore request is held before it is answered, and the user presses Escape, activates the dialog's close control and presses outside the dialog
- **THEN** the dialog is still open and shows `正在恢复…`, and its close control is disabled
- **AND** once the request answers 200 the canvas shows the version's content and the dialog is closed

#### Scenario: A second 恢复 during a held restore

- **WHEN** the dialog lists two versions, the user confirms 恢复 on the first, and the restore request is held before it is answered
- **THEN** the 恢复 buttons of both rows are disabled, and exactly one restore request was sent

#### Scenario: Held behind a pending save

- **WHEN** the user confirms 恢复 with an unsaved edit and the flushed save is held before it settles
- **THEN** the dialog shows `正在恢复…`, every 恢复 is disabled, the dialog cannot be closed, and no restore request has been sent yet

#### Scenario: An AI entry during a held restore

- **WHEN** a node was selected before the dialog opened, a restore is held before it is answered, and the user presses Ctrl/Cmd+Enter and Ctrl/Cmd+/ and tries to activate 导出, 版本 and 对话
- **THEN** no AI request is sent, no AI session starts, nothing is exported, the chat panel does not open or close, and the map is unchanged

#### Scenario: A failed restore releases the dialog

- **WHEN** a restore is in flight and the restore request answers 500
- **THEN** `正在恢复…` is no longer shown, `恢复失败，请重试` is shown, the 恢复 buttons are enabled, and Escape closes the dialog

#### Scenario: A failed flush releases the dialog

- **WHEN** the user confirms 恢复 with an unsaved edit and the flushed save fails
- **THEN** `正在恢复…` is no longer shown, the 恢复 buttons are enabled and the dialog can be closed

#### Scenario: The store ignores a second restore

- **WHEN** the editor's restore is invoked a second time while the first is in flight
- **THEN** the second invocation sends no request and changes nothing, and the first settles as it would alone

### Requirement: A failed restore changes nothing in the editor

When the restore request fails, by a missing response or by any answer other than 200 or 401, the editor SHALL keep its document, its undo and redo history and its selection as they were, SHALL keep the 版本历史 dialog open, and SHALL show `恢复失败，请重试` inside the dialog, above the list, with `role="alert"`. It SHALL raise no editor notice.

The text SHALL stay until the user next confirms 恢复 or the dialog closes. A dialog opened again SHALL NOT show it.

A restore answered 401 SHALL likewise change nothing in the editor: its document, its undo and redo history and its selection stay as they were. It SHALL NOT keep the dialog open: the editor SHALL close the 版本历史 dialog and SHALL show the session-expiry notice of `account-auth` "Session expiry while editing keeps pending edits" as an editor notice, so its 重新登录 link can be reached. It SHALL NOT show `恢复失败，请重试`.

#### Scenario: Restore fails on the server

- **WHEN** no notice is shown, the user confirms 恢复 and the restore request answers 500
- **THEN** the canvas shows the same nodes as before, the 版本历史 dialog is still open and shows `恢复失败，请重试` with `role="alert"` above its list, and no editor notice is shown

#### Scenario: Restore without a response

- **WHEN** the user confirms 恢复 while the network is down
- **THEN** the canvas is unchanged, and the dialog is still open and shows `恢复失败，请重试` above its list

#### Scenario: The version is gone

- **WHEN** the user confirms 恢复 on a version that retention removed after the list was read, so the route answers 404
- **THEN** the canvas is unchanged, and the dialog is still open and shows `恢复失败，请重试` above its list

#### Scenario: Undo history survives a failed restore

- **WHEN** the user makes an edit, waits for the save, confirms 恢复 on a version, and the restore request answers 500
- **THEN** 撤销 is still enabled and undoes that edit

#### Scenario: The text goes on the next 恢复

- **WHEN** the dialog shows `恢复失败，请重试`, the user activates 恢复 on a row and confirms, and that restore request is held before it is answered
- **THEN** the text is still shown while the confirmation is open, and is no longer shown once the user has confirmed

#### Scenario: The text goes when the dialog closes

- **WHEN** the dialog shows `恢复失败，请重试`, and the user closes the dialog and opens it again
- **THEN** the dialog shows its list without `恢复失败，请重试`

#### Scenario: Session ended before the restore

- **WHEN** the user's session ends after the dialog read its list, the save status is 已保存, and the user confirms 恢复
- **THEN** the notice `登录已过期，请在新标签页重新登录后继续编辑` with its 重新登录 link is shown, the canvas is unchanged, the 版本历史 dialog is closed, and `恢复失败，请重试` is not shown

### Requirement: Version history retains focus while restoring

After the restore confirmation closes and until the restore settles, keyboard focus SHALL remain inside 版本历史, including while a save is being flushed or the request is queued. This applies at every width even when every button is disabled. All restrictions and completion outcomes in "A restore in flight holds the dialog" SHALL still apply.

#### Scenario: Confirm and wait with no enabled buttons

- **WHEN** a user confirms 恢复 from the desktop or narrow editor and the save or restore is held
- **THEN** focus is in 版本历史 after confirmation closes and remains there after Tab, Shift+Tab, Escape and clicks outside the dialog
- **AND** the status remains readable, all restore and close controls remain disabled, and no second restore or AI action starts

#### Scenario: Recovery after a failed restore

- **WHEN** a restore fails without ending the session
- **THEN** the dialog stays open with its failure message and keyboard users can reach the retry and close controls

#### Scenario: Cancellation and closing outcomes

- **WHEN** a user cancels confirmation instead of restoring
- **THEN** the version list stays available and no restore is sent
- **AND** on a later confirmation that succeeds or reports an expired session, the dialog closes and focus returns to 版本 on desktop or 更多 in the narrow header. After session expiry, the 重新登录 link remains keyboard accessible
