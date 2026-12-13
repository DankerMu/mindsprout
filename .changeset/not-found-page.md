---
'mindsprout': patch
---

A route the app does not have now shows the app's own page instead of the framework's English 404: 找不到页面, the sentence 链接可能有误，或页面已被移除。 and the link 返回导图列表, in the light and the dark theme. The page is the same for every visitor and shows no session menu. A signed-out visit to an unknown route still goes to sign-in; a signed-out visit to a child path of `/native-auth/`, such as `/native-auth/login/child`, answers 404 with this page, and its link leads to sign-in.
