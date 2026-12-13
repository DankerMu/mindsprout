---
'mindsprout': patch
---

模型设置's 清除配置 now asks first: `确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型`, with 清除 and 取消. 取消 and Escape send nothing and a press outside leaves the question open; 清除 clears as before. The Ollama hint now asks for an address the deployment server can reach (`http://<主机>:11434/v1`) instead of naming localhost.
