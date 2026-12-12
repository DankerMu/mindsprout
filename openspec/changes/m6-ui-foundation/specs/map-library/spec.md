## MODIFIED Requirements

### Requirement: Create a map

The home page SHALL offer "新建导图". Activating it SHALL first examine the newest map in the list, which is its first row, and no other map.

- When that map's title is "新导图", the library SHALL read that map. A newest map with another title SHALL NOT be read.
- When the map read is untouched, the library SHALL navigate to that map's editor and SHALL create and write nothing. A map is untouched when its primary root has the text "新导图", no children, no note and no colour, and the map has no floating roots.
- In every other case, creating SHALL call the domain factory `createMindMap` to produce a map titled "新导图" whose primary root text is "新导图", save it, and navigate to its editor. The other cases are: the list is empty, the newest map has another title, the map read is not untouched, or the read fails for any reason.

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

- **WHEN** the newest listed map is titled "读书笔记", its tree is still a single root with the text "新导图", and the user clicks 新建导图
- **THEN** that map is not read, a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the library lists both maps

#### Scenario: Map with a child is not reused

- **WHEN** the newest listed map is titled "新导图", its primary root has the text "新导图" and one child, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Edited root text or a floating root is not reused

- **WHEN** the newest listed map is titled "新导图" and either its primary root text is no longer "新导图" or it has a floating root, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Root note or root colour is not reused

- **WHEN** the newest listed map is titled "新导图", its primary root has the text "新导图" and no children, the root carries a note or a colour, and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Failed read creates a map

- **WHEN** the newest listed map is titled "新导图", reading it fails (the server answers an error, or the stored map cannot be read), and the user clicks 新建导图
- **THEN** a new map titled "新导图" is created, saved and opened at `/maps/<new id>`, and the existing map is unchanged

#### Scenario: Only the newest map is examined

- **WHEN** an untouched map titled "新导图" is listed below a newer map titled "新导图" that has a child, and the user clicks 新建导图
- **THEN** a new map is created, saved and opened at `/maps/<new id>`, and the older untouched map is neither opened nor changed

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
