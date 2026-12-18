---
'mindsprout': patch
---

Below 640 px the chat panel opens from 对话 in the 更多 menu as a full-width drawer over the lower part of the canvas, instead of squeezing the canvas beside it. The header row and any editor notice stay usable above it, so 停止生成, 更多 and 关闭提示 keep working while it is open; the canvas behind it cannot be selected, edited or reached with Tab. It closes by 关闭对话, by Escape pressed inside it and by a press on the visible canvas, which selects nothing, each time with focus on the canvas; choosing 对话 again also closes it. At 640 px and wider the chat panel stays docked beside the canvas as before.
