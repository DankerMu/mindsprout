---
'mindsprout': patch
---

Reloading or closing the editor's tab while the header reads 保存中… or 保存失败 now raises the browser's leave confirmation; staying keeps the editor and its pending changes, and leaving may still lose them. At 已保存 the page leaves without asking, and 返回导图列表 never asks: it still saves the pending map as the editor closes.
