---
'mindsprout': minor
---

BREAKING CHANGE: 新数据库不再自动授予首位注册用户管理员权限。请在注册前设置 `ADMIN_USERNAME`，只有用户名完全匹配且尚无管理员时才会授予权限。留空则所有注册账号均为普通用户，已有管理员不受影响。已注册的账号可按 `docs/engineering/database.md` 中的步骤提升权限。
