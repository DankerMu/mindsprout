## ADDED Requirements

### Requirement: The platform live spec reads its stored chat history without an idle keep-alive socket

The platform live spec SHALL read `/api/maps/{id}/chat` after the chat turn through a request context opened for each read from the signed-in page's cookies, so the read SHALL NOT fail because the e2e server closed an idle keep-alive socket of the page's request context as it was reused. Its assertions and the poll timeout SHALL stay as they are.

#### Scenario: Stored history read after the live walk

- **WHEN** the keyless rehearsal `AI_PROVIDER=mock pnpm e2e:live` reaches the stored-history read after the chat turn
- **THEN** the read returns 200 with one completed turn, and no request reaches a real provider
