---
'mindsprout': patch
---

Resolve `POST /api/ai/generate` providers per signed-in user, return 503 `provider-settings-unavailable` when saved settings cannot be used, and tag generation stream errors with their `platform` or `user` source.
