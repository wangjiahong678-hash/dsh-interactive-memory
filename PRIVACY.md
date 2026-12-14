# Privacy / 隐私

The adapter defaults to disabled. When constructing InteractiveMemory directly, set autoCapture to false and oldClient to null for explicit-only local use. Use a separate disposable directory per workspace. Plaintext events, caches and diagnostics persist. Archive and expiry only change retrieval state. The optional bridge sends query text to a configured server. Host tools and injected context may expose records to a model provider. Use synthetic examples only.

直接使用核心类时，设置 autoCapture 为 false、oldClient 为 null，并为不同工作区指定独立临时目录。事件、缓存、诊断信息可能以明文保存。归档和过期均不保证擦除。启用历史库后，即使关闭注入也可能发送查询。宿主模型可能收到工具返回值或注入内容。请仅使用虚构数据。
