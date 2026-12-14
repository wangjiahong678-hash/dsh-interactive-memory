# DSH 互动记忆

[English](README.md) · 0.1.0-alpha.1 · 单用户开发预览

在一个会话里保存约定，另一个会话根据关键词找回。核心使用 Node.js 内置模块，无需模型、向量数据库或 API 密钥。当前支持中文命令。

## 离线试用

解压源码，在包含 package.json 的目录打开终端。使用 Node.js 26 运行以下命令，无需安装 npm 依赖。

    node --test smoke.mjs privacy.test.mjs

看到 fail 0 即通过。测试只使用临时目录和虚构记录。[示例代码](smoke.mjs) 演示了如何保存、去重、跨会话召回并归档。

| 输入示例 | 作用 |
| --- | --- |
| 记住：示例项目交接使用纯文本代码块 | 保存约定 |
| 示例项目交接 | 检索相关内容 |
| 更新记忆：记录ID => 示例项目交接使用列表 | 修改约定 |
| 忘掉记忆：记录ID | 归档 |
| 恢复记忆：记录ID | 恢复 |

以上是插件消息，不能直接在终端执行。记录 ID 使用写入后返回的实际值。

## 使用边界

DSH 入口默认关闭。尚未验证宿主安装流程，请先用离线示例，不要接入日常记忆库。入口读取项目内 .local/plugin-config.json，缺省配置不启用插件。核心类与宿主入口默认值不同，详见[隐私说明](PRIVACY.md)。

共用目录的会话可互相召回。归档不擦除原文，到期判断可能滞后。后续计划完善工作区隔离、读取时过期判断、缓存失效和宿主集成测试。反馈问题请使用虚构数据，勿附真实日志或配置。项目独立维护，与 DSH 和 Hindsight 无官方隶属关系。

## 来源与致谢

DSH 消息提取与注入等适配逻辑改编自 [Hindsight](https://github.com/hindsightai/hindsight)，详见[版权及 MIT 许可声明](THIRD_PARTY_NOTICES.txt)。可恢复归档和分步检索的设计分别参考了 [dsh-memory-layers](https://github.com/mllun/dsh-memory-layers) 和 [OpenViking](https://docs.openviking.ai/)。

## 许可证

[MIT](LICENSE)。改编部分见[第三方声明](THIRD_PARTY_NOTICES.txt)。
