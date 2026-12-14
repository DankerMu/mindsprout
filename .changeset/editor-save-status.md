---
'mindsprout': patch
---

The editor header shows the save status between the map title and the AI status: 已保存, 保存中… while an edit is not stored yet, or 保存失败 with a 重试 button that saves the pending edit at once. A failed save no longer raises the 保存失败 notice, so the header status is its one signal. A save refused because the session expired shows 保存失败 with 重试 beside the session-expiry notice and its 重新登录 link; after signing in again, 重试 saves the edit and the notice disappears. The status keeps its size in every state, so the other header controls do not move.
