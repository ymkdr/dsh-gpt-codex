# dsh-gpt-codex

DeepSeek Harness（DSH）插件：让原有 `s-api` 中转里的 **gpt-6.3-astra** 自动获得更接近 Codex 的行为；同一会话里切换到 DeepSeek / Grok 时自动恢复它们的原适配。无需新建会话、无需切换 Agent 预设。

> `0.2.0` 已在 DSH `0.4.0-rc.1` 上验证激活和运行时兼容位写入，同时保留 `0.3.0-rc.5` 的兼容范围。实测目标为 `s-api/gpt-6.3-astra`。它不是 OpenAI 官方 Codex，而是 DSH 侧的提示词 + 协议兼容层。

## 它做什么

1. **按当前模型自动注入提示词**：读取每一步的 `AssembleContext.modelSelection`。选中 `s-api` 下的 `gpt-*`（或 `openai` / `openai-codex`）时附加 Codex 风格执行契约；选中 `deepseek-account` 或 `s-grok` 时撤回。
2. **运行时补全 6.3 的协议兼容位**：对 `s-api/gpt-6.3-astra` 已经构建好的 pi-ai model 对象补充字段：`supportsMidConvoSystemMessages`、`supportsAdditionalTools`、`supportsToolSearch`、`supportsMidConvoEffort`。

> 不要把 `compat.supportsMidConvoSystemMessages` 写进 `openai-responses` 模型的配置文件：DSH 0.3.0-rc.5 的协议兼容校验会认为该字段只属于 `anthropic-messages`，导致报错 `llm-pi-ai: ... sets compat "supportsMidConvoSystemMessages", but its api is "openai-responses", which does not take it`，并使 `gpt-6.3-astra` 从模型列表消失。本插件在运行时补它，不走配置校验。
3. 每次匹配的 `llm/stream` 调用前以及配置重载后都会重新补上；只写内存，不写回你的 `cordis.patch.yml`，不新增 provider，也不改其它模型。

## 前置配置

需要已经有名为 `s-api` 的自定义 provider、模型 ID 为 `gpt-6.3-astra`。如果你配置里的 provider id 不同，改 `index.js` 开头的 `COUPLED_PROVIDER`（以及提示词匹配的 provider 列表）。

建议在 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 的 `llm-pi-ai → providers → s-api → models` 里，为这个模型保留：

```yaml
- id: gpt-6.3-astra
  name: gpt-6.3-astra
  contextWindow: 1050000
  maxTokens: 128000
  reasoningEfforts:
    low: low
    medium: medium
    high: high
    xhigh: xhigh
  input: [text, image]
```

`contextWindow` / `maxTokens` 是 1,050,000 / 128,000：上下文与单次输出上限不是同一回事；输出限制来自模型公开规格。若之前按旧版 README 把 `compat.supportsMidConvoSystemMessages: true` 写进了模型，请删掉；否则 DSH 会在重新加载时拒绝该模型。四个深兼容位全部由插件在运行时补。

## 通过个人插件索引安装和更新（推荐）

1. 在 DSH 的 **Plugins** 中启用 **Custom plugin indexes**。
2. 打开 **Discover → Add index source**，填入 `https://ymkdr.github.io/dsh-plugin-index/index.json`。
3. 在 Discover 中安装本插件。以后发布新版本时，Discover 会出现 **Update available / Update**；点击并确认即可。DSH 不会在后台静默升级。

之前直接按 GitHub 地址安装的副本不会被识别为可更新，请先在 **Plugins → Installed** 里 Remove，再从 Discover 安装一次。下面的 GitHub 直接安装方式仍然可用，但以后仍要手动卸载重装。

## 安装

在 DSH 的「插件 → 添加插件」中填 GitHub 地址，或：

```sh
dsh plugin --profile desktop add github:ymkdr/dsh-gpt-codex
```

（`desktop` 换成你自己的 profile 名。）安装后刷新页面，新会话或已有会话都可以直接用。

## 使用

- 在同一个会话的模型选择器里选 `gpt-6.3-astra`：下一步请求自动带 GPT 风格契约与深度兼容位。
- 切回 DeepSeek / Grok：下一步请求契约自动撤回，原适配生效。
- 无需新会话、无需切换 Agent 预设。

## 安全边界与已知限制

- **这是未公开 DSH 内部字段的运行时补丁**：通过 `ctx.llm.adapters` 找到现有 `PiAiAdapter`，修改其 pi-ai model 对象并清掉快照；DSH 升级后字段名/结构可能变化。升级 DSH 后先看 `%TEMP%\dsh-gpt-codex-runtime.log`。
- 硬编码目标为 `s-api / gpt-6.3-astra`；其它 `gpt-*` 仅拿到提示词契约，没有深度兼容补丁。
- 未启用 `supportsOpenAIGrammarTools`（含全部字段的直连探针曾超时，保守跳过）。
- 不修改 profile 配置；若修改失败会写日志并继续原请求路径。
- 当前在 DSH 0.4.0-rc.1 上验证了插件激活与运行时兼容位写入，此前也用于 0.3.0-rc.5；实际模型响应效果仍取决于中转站对额外字段的支持。

## License

MIT