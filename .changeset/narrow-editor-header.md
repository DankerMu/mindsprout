---
'mindsprout': patch
---

Below 640 px the editor header is one row: 返回, the map title cut off with an ellipsis, the save status and a 更多 button. 更多 opens a menu with 对话, 模型设置, the theme choice (浅色, 深色, 跟随系统, with the current one marked), 退出登录 and, for the administrator, 管理后台. While an AI session runs, 停止生成 stays in the row, so it can be pressed without opening the menu. From 640 px the header is unchanged, except that a refused 退出登录 now shows 请求失败，请重试 on its own line under the header row, at every width.
