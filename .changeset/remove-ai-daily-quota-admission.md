---
'mindsprout': patch
---

Stop counting platform AI requests: `POST /api/ai/generate` and `POST /api/ai/grow` no longer answer 429 `quota-exceeded`, so a user's repeated generations and Grow actions are never refused for their number.
