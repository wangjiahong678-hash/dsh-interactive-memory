# DSH Interactive Memory

**0.1.0-alpha.1 · Single-user preview** | [中文说明](README.zh-CN.md)

A small memory layer for DeepSeek Harness (DSH). Save a preference in one session and retrieve it in another using local keyword matching. The core uses Node.js built-ins and does not require a model, embeddings or an API key. Chinese commands only. Hindsight is an optional integration.

## Try it offline

Download and extract the source archive. Open a terminal in the directory containing package.json. With Node.js 26, run:

    node --test smoke.mjs privacy.test.mjs

No npm install is needed. Tests use synthetic records in temporary directories. See [smoke.mjs](smoke.mjs) for a complete example. A successful run reports zero failures.

| Input | Meaning |
| --- | --- |
| 记住：示例项目交接使用纯文本代码块 | Save a handoff preference |
| 示例项目交接 | Retrieve context in another session |
| 更新记忆：<id> => 示例项目交接使用列表 | Replace the record text |
| 忘掉记忆：<id> | Archive a record |
| 恢复记忆：<id> | Restore an archived record |

Replace <id> with the returned record ID. These are plugin inputs, not shell commands.

## Integration status

The DSH adapter is experimental and disabled by default. Host installation has not been verified. For evaluation use the standalone tests above. The adapter looks for .local/plugin-config.json beside index.mjs. Leave it absent for the disabled defaults. Never point this preview at an existing memory store.

## Privacy and limitations

Records, logs and caches may contain plain text. Sessions sharing a data directory can recall each other's records. Archiving does not erase historical content. Expiration may lag until another event or reload. Do not use sensitive data. Enabling the optional history bridge can send prompts to the configured endpoint even if injection is off. Injected content can reach the host model. Core and adapter defaults differ. See [privacy notes](PRIVACY.md).

## Roadmap and feedback

Next steps are workspace separation, expiration on read, cache invalidation and host integration tests. Report reproducible issues using synthetic data only. Do not attach real logs or config files. This is an independent project, unaffiliated with DSH and Hindsight.

## Credits

Parts of the DSH adapter were adapted from [Hindsight](https://github.com/hindsightai/hindsight). See [copyright and MIT terms](THIRD_PARTY_NOTICES.txt). Design references include [dsh-memory-layers](https://github.com/mllun/dsh-memory-layers) for archiving and [OpenViking](https://docs.openviking.ai/) for staged retrieval.

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.txt) for adapted code.
