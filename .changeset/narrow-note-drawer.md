---
'mindsprout': patch
---

Below 640 px, selecting a node no longer opens the note card over the canvas. The note opens on request instead: choose 备注 in the 更多 menu (it needs exactly one selected node) or 编辑备注 in the node menu, and it appears as a full-width drawer over the lower part of the canvas with the cursor in the note field. It closes by 关闭备注, by Escape pressed inside it, by a press on the visible canvas, which selects nothing, and when 对话 is chosen in the 更多 menu; only one of the two drawers is open at a time. Closing it in any of these ways saves the typed note as one undo step, and a note left unchanged saves nothing. Choosing 备注 again keeps it open, and 停止生成 and 关闭提示 keep working above it. At 640 px and wider the note panel stays docked beside the canvas and opens on selection as before.
