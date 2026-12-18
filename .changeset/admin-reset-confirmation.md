---
'mindsprout': patch
---

重置密码 on 管理后台 now asks through the shared confirmation dialog instead of the browser's confirmation, with the same sentence naming the account and the buttons 重置 and 取消. 取消 and Escape send nothing and return focus to that account's 重置密码; 重置 resets the password as before, and closing the 临时密码 box still returns focus to the account's 重置密码.
