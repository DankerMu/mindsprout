---
'mindsprout': patch
---

Bound each user-selected provider's successful generation stream to 8 MiB while preserving incremental delivery and the existing 64 KiB error and connection-probe limits. Overflow cancels the upstream body and fails without platform fallback; platform provider behavior is unchanged.
