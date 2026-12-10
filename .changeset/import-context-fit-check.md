---
'mindsprout': patch
---

`POST /api/ai/import` now refuses a pasted text too large for the model's context length before calling the AI provider: the stream ends with `error` `context-too-large` and no nodes are added.
