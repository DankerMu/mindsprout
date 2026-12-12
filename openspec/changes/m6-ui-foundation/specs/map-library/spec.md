## MODIFIED Requirements

### Requirement: Create a map

The home page SHALL offer "新建导图". Activating it SHALL first look for the newest untouched map among the listed maps.

- **Which maps are examined.** The library SHALL examine the listed maps whose title is "新导图", in list order, which is newest first ("List maps"), reading one map at a time. A map with another title SHALL NOT be read.
- **Untouched.** A map is untouched when its primary root has the text "新导图", no children, no note and no colour, and the map has no floating roots. Only the stored map decides. The map's stored chat history (`chat-history`) does not count: a map whose only trace is a conversation is untouched.
- **Reuse.** The first map read that is untouched ends the examination: the library SHALL navigate to that map's editor and SHALL create and write nothing. No map listed below it SHALL be read. A reused map opens with whatever chat history it has.
- **Create.** In every other case, creating SHALL call the domain factory `createMindMap` to produce a map titled "新导图" whose primary root text is "新导图", save it, and navigate to its editor. The other cases are: the list is empty, no listed map is titled "新导图", none of the maps read is untouched, or a read fails for any reason. A failed read SHALL end the examination: no further map is read before the map is created.

#### Scenario: Create from the empty state

- **WHEN** there are no maps and the user clicks 新建导图
- **THEN** the editor at `/maps/<new id>` opens with a single root node titled "新导图" and the header shows the title "新导图"

#### Scenario: Newest untouched map is reused

- **WHEN** the newest listed map is titled "新导图", its primary root has the text "新导图", no children, no note and no colour, it has no floating roots, and the user clicks 新建导图
- **THEN** the editor at `/maps/<that map's id>` opens
- **AND** no map is created or written: the library lists the same maps, and that map's stored record, including its `updatedAt`, is unchanged

#### Scenario: Two activations leave one map

- **WHEN** there are no maps, the user clicks 新建导图, returns to the library without editing, and clicks 新建导图 again
- **THEN** the second click opens the editor of the map the first click created, and the library lists one map titled "新导图"

#### Scenario: Renamed empty map is not reused

- **WHEN** the only listed map is titled "读书笔记", its tree is still a single root with the text "新导图", and the user clicks 新建导图
- **THEN** that map is not read, a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the library lists both maps

#### Scenario: Map with a child is not reused

- **WHEN** the only listed map titled "新导图" has a primary root with the text "新导图" and one child, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Edited root text or a floating root is not reused

- **WHEN** the only listed map titled "新导图" either has a primary root whose text is no longer "新导图" or has a floating root, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Root note or root colour is not reused

- **WHEN** the only listed map titled "新导图" has a primary root with the text "新导图" and no children, the root carries a note or a colour, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Failed read creates a map

- **WHEN** the newest listed map titled "新导图" cannot be read (the server answers an error, or the stored map cannot be read), an older untouched map titled "新导图" is listed below it, and the user clicks 新建导图
- **THEN** the older map is not read, a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and both existing maps are unchanged

#### Scenario: An older untouched map is reused

- **WHEN** an untouched map titled "新导图" is listed below a newer map titled "新导图" that has a child, and the user clicks 新建导图
- **THEN** the newer map is read first, then the older one, and the editor at `/maps/<the older map's id>` opens
- **AND** no map is created or written, and both stored records are unchanged

#### Scenario: Maps with other titles are skipped

- **WHEN** the list holds, newest first, a map titled "读书笔记", a map titled "新导图" that has a child, a map titled "我的计划" and an untouched map titled "新导图", and the user clicks 新建导图
- **THEN** only the two maps titled "新导图" are read, and the editor of the untouched one opens

#### Scenario: No untouched map creates one

- **WHEN** two maps titled "新导图" are listed, each has a child, and the user clicks 新建导图
- **THEN** both are read, a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the library lists three maps

#### Scenario: Maps below the reused one are not read

- **WHEN** two untouched maps titled "新导图" are listed and the user clicks 新建导图
- **THEN** only the newer one is read, and its editor opens

#### Scenario: A conversation does not make a map touched

- **WHEN** the newest listed map titled "新导图" has an untouched tree and two stored chat turns, and the user clicks 新建导图
- **THEN** the editor of that map opens, no map is created or written, and its chat panel lists the two turns

### Requirement: Readable list presentation

The signed-in home page SHALL present maps without browser-default bullet markers, with consistent row spacing and wrapping, visually distinct timestamps and clearly styled action controls. Hiding markers SHALL NOT remove list semantics for assistive technology. Each row SHALL show its last-updated time as `更新于 <time>`: the label 更新于 followed by the time. The time element's own text and its `dateTime` SHALL stay as "List maps" states. Existing inline rename forms and delete confirmations SHALL remain visibly associated with the row that initiated them.

#### Scenario: Map rows and controls are visually structured

- **WHEN** a signed-in user's library contains maps
- **THEN** the list has no bullet markers, retains explicit list semantics for assistive technology, has rows with consistent spacing and wrapping, and visually distinguishable timestamps and action controls

#### Scenario: Row time carries its label

- **WHEN** a signed-in user's library contains a map
- **THEN** its row shows 更新于 followed by the localized last-updated time
- **AND** the time element holds only that time as its text and the original `updatedAt` as its `dateTime`

#### Scenario: Inline mutations retain their visual target

- **WHEN** a user opens rename or delete confirmation from a map row, including one of two same-title rows
- **THEN** the form or confirmation remains within that initiating row and its controls remain visible and usable without changing the captured map target
