---
'mindsprout': patch
---

Add authenticated `GET /api/settings/provider` and `DELETE /api/settings/provider` endpoints for reading and clearing configurations with `hasKey`-only responses, including without the encryption secret.
