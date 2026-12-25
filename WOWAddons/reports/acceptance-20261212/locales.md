# 语言与英文回退验收 · 2026-12-12

**英文和简体中文的 5,641 个键齐全。其余 10 种语言各缺 1,265 个键。** 这 10 种语言缺少的键完全相同。逐条调用桌面端的翻译函数，开发和生产模式每轮均有 12,650 次回退，全部显示与英文相同的内容，未出现裸键、空白、抛错或英文缺失警告。用户选择这些语言仍会看到部分英文。

[逐条查看缺译项与实际回退语言](locales-missing.csv)。每行对应一个键，每列对应一种语言，`en` 表示显示英文。

| 编号 | 检查范围 | 结果 |
| --- | --- | --- |
| L01 | 编译产物 12 种语言的键集合、占位符与空文本 | 每种语言已提供的键中，占位符差异 0，额外键 0。共同空文本见下文 |
| L02 | 逐条比较缺失项与英文渲染结果 | 每轮 12,650 / 12,650 相同，覆盖每个缺译键 |
| L03 | 检查裸键、异常与缺失告警，并故意请求全部语言都不存在的测试键 | 两轮均捕获 12 / 12 个负向对照，返回测试键并各报告一次英文缺失 |
| L04 | 区分目录完整性与运行时可用性 | 10 种语言各有两项完整性检查失败。缺译时英文回退可用 |

### 每种语言的结果

| 语言 | 直接提供 | 英文回退 | 回退失败 |
| --- | ---: | ---: | ---: |
| 英文 en | 5,641 | 0 | 0 |
| 简体中文 zh-Hans | 5,641 | 0 | 0 |
| 繁体中文 zh-Hant | 4,376 | 1,265 | 0 |
| 西班牙语 es | 4,376 | 1,265 | 0 |
| 法语 fr | 4,376 | 1,265 | 0 |
| 意大利语 it | 4,376 | 1,265 | 0 |
| 韩语 ko | 4,376 | 1,265 | 0 |
| 日语 ja | 4,376 | 1,265 | 0 |
| 葡萄牙语 pt | 4,376 | 1,265 | 0 |
| 俄语 ru | 4,376 | 1,265 | 0 |
| 泰语 th | 4,376 | 1,265 | 0 |
| 越南语 vi | 4,376 | 1,265 | 0 |

### 需要翻译的内容

| 模块 | 每种缺译语言的缺失数 |
| --- | ---: |
| `wow-companion` 连接、诊断和陪伴 | 302 |
| `wow-builds` 配装 | 211 |
| `wow-professions` 专业 | 158 |
| `wow-quests` 任务 | 156 |
| `wow-data` 数据 | 106 |
| `wow-retail-query` 正式服检索 | 83 |
| `wow-reference` 资料 | 80 |
| `wow-retail` 正式服 | 72 |
| `wow-build-reference` 配装资料 | 50 |
| `wow-quest-reference` 任务资料 | 37 |
| `wow-addons` 插件 | 9 |
| `dsh-pet` 桌宠 | 1 |

`catalog.test.ts` 的两类失败分别对应全目录测试和核心模块测试。后者涉及 311 个键，包括 `wow-companion` 302 个与 `wow-addons` 9 个。这 311 个键已包含在 1,265 个之内。

### 其他观察

- 每种语言都为 `settings.pages.account.danger.deleteAccount.modal.confirmEmail.placeholder` 明确写入空字符串。设置页实际使用 `deletionConfirmation` 提示确认内容。本次只读检查未触发删除或修改账号。
- 开发模式下，4 个已提供的键出现 47 条含 HTML 的提示，涉及动作标签、Ollama 帮助、场景裁剪以及 Azure 域名前缀。生产模式复测为 0 条。两轮均未抛出翻译异常。
- 这次检查覆盖翻译键、占位符和实际回退结果。没有人工校对 12 种语言的语义和每个页面的排版，也没有补写译文或修改生产代码。

### 复查方式

在桌面仓库的 `packages/stage-ui` 目录使用 Node 加载已构建的 `@wow-companion/i18n/locales`。按照 `apps/stage-tamagotchi/src/renderer/modules/i18n.ts`，使用 `createI18n({ legacy: false, locale: 'en', messages, ...createFallbackOptions(warn) })`。将英文目录展开为 5,641 个完整键，对每种语言依次设置 `i18n.global.locale.value`，给命名占位符填入固定示例值并调用 `i18n.global.t`。缺译时逐条比较英文结果，记录警告和异常。最后请求虚构键校验告警有效性。

本机复测脚本与两轮原始结果保留在工作区 `logs/shared-locales.mjs`、`logs/shared-locales-results.json` 和 `logs/shared-locales-production.json`。复测使用 `Get-Content -Raw ../../../logs/shared-locales.mjs | node --input-type=module`，再设 `NODE_ENV=production` 复跑。
