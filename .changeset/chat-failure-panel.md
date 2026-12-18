---
'mindsprout': patch
---

A chat failure that happens while the chat panel is open now shows inside the panel, above the message input, instead of as a notice over the canvas; the texts are unchanged. It has its own 关闭提示, stays when the panel is closed and opened again, is replaced by a newer chat failure and goes as soon as the next message is sent; dismissing it puts the cursor back in the message input, also in the chat drawer below 640 px. A failure that happens while the panel is closed is still a notice over the canvas and stays there when the panel opens. Session expiry is always a notice over the canvas, and an AI-not-configured answer with the panel open shows only the panel's AI 未配置 line.
