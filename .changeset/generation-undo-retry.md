---
'mindsprout': patch
---

A generation that fails after its first op now offers 撤销并重试 on its 生成中断 notice. It removes the partial result, gives the map back the title the generation replaced, puts the failed topic back in the topic input and closes the notice, without sending anything; press 生成 to try again. The button leaves the notice as soon as you undo the generation yourself, make another edit or start another AI action, and it does not come back after a redo. 生成失败 notices and the failures of growing a node, importing text and chat offer no such button.
