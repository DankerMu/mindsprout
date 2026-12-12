## MODIFIED Requirements

### Requirement: Saves stamp updatedAt

Every save and every rename SHALL set `updatedAt` to the current time in the application layer before writing; the repository SHALL store the map as given and the reducer SHALL never touch `updatedAt`.

A version restore (`map-versions` "A restore replaces the map's roots in one transaction") is the one write of a map that does not go through the editor's save. For it the server SHALL set `updatedAt` to its own time; the editor SHALL stamp nothing and send no save, and takes `updatedAt` with the restored map from the restore's answer.

#### Scenario: Save stamps updatedAt

- **WHEN** a map with `updatedAt` T0 receives an op and the autosave fires
- **THEN** the stored map's `updatedAt` is later than T0 and its `roots` equal the editor state

#### Scenario: Restore stamps updatedAt on the server

- **WHEN** a map whose stored `updatedAt` is T0 is restored to a version at the later server time T1
- **THEN** the stored map's `updatedAt` is T1, the map in the editor carries T1 from the restore's answer, and the editor sent no save
