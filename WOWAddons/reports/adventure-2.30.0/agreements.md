# ⑦ 约定自动追踪验收

版本 2.30.0，2026 年 12 月 12 日。桌面应用定向回归 8 个文件共 **131 项通过**，包括 Node 113 项、Chromium 18 项。文件与其他模块的测试范围有重合，合计时按文件去重。

| 编号 | 功能 | 实测内容 | 结果 |
| --- | --- | --- | --- |
| A01 | 角色和名额 | 每个游戏版本、账号、角色最多同时保留三个约定。重复请求不增占名额，完成或取消可释放名额。另一个账号即使有相同角色 ID 也看不到原来的进度和草稿。 | 通过 |
| A02 | 到达地图 | 保留旧约定及曾经离开目的地的证据。首次就在目的地时不算到达，离开后再返回才自动完成。手动确认不会生成亲历到访记录。 | 通过 |
| A03 | 角色等级 | 新鲜的角色进度可更新登录资料中的旧等级。过期的角色资料不能由短心跳续期。 | 通过 |
| A04 | 角色金币 | 以角色持有的整金为单位，129,999 铜只算 12 金。余额所属时段不符时不采用该余额。 | 通过 |
| A05 | 背包物品 | 按物品 ID 统计随身背包。完整快照中未列出的物品显示为零，部分数据、传输失败、其他角色的库存不能触发完成。 | 通过 |
| A06 | 交付任务 | 仅采信立约后该角色本次游戏会话的明确交付事件。可交任务、旧交付、归属未知的账号完成标记都不会算作完成。 | 通过 |
| A07 | 专业等级 | 按专业名称或 ID 匹配。要求唯一、有效的技能等级记录，重名、异常上限和其他会话的记录不触发。 | 通过 |
| A08 | 无可靠数据 | 断线、暂停、演示、过期、倒序数据不会自动完成。无可靠证据时可亲自确认，已有可靠进度时拒绝抢先完成。 | 通过 |
| A09 | 编辑与历史 | 修改目标类型不会沿用其他类型的 ID 或数量。版本过期的操作被拒绝。重启、备份及跨周统计保留历史，临时进度不写进存档。 | 通过 |
| A10 | 今日冒险和手记 | 中文界面从「今日冒险」创建等级约定，在「手记」读到同一进度并切换账号。中英文合计覆盖七种完成方式、375 像素窄窗、编辑、取消编辑和手动确认。 | 通过 |
| A11 | 聊天工具 | 验证工具参数结构、当前玩家原话、物品 ID 和数量，拒绝编造的数字，保留三个名额已满的反馈。 | 通过 |
| A12 | 翻译 | 12 种语言的 `wow-agreements.yaml` 均注册，34 个文本键和占位符一致。英语、简体中文经过界面自动化。 | 通过 |

## 采信范围

- 游戏心跳和最近连接时间均限定在 5 秒以内。桥接提供连接诊断时，还要求完成三个递增心跳的验证。物品、专业、任务及独立进度包各自按原始观测时间检查，超过 180 秒失效，最多允许 5 秒时差。
- 任务交付事件可单独证明本角色已交付任务。账号完成列表截断不会抹掉独立交付证据。缺少交付证据时不会从列表缺项反推完成。
- 仅使用合成游戏数据、临时存档与本地 Chrome。浏览器测试模拟 Electron 通信，主进程测试使用真实仓储和磁盘。未修改游戏文件或玩家资料，未调用付费模型。实际游戏中的数据传输时机及其他十种语言的逐页排版仍需实机确认。

## 命令与日志

从仓库内的 `wow-companion/` 桌面源码目录执行。测试使用 `pnpm_config_verify_deps_before_run=warn`。本机明细位于仓库根目录 `logs/adventure-2.30.0/`，运行配置与日志不提交。

```powershell
pnpm exec vitest run --config apps/stage-tamagotchi/vitest.config.ts --project node --maxWorkers=1 wow-companion-memory.test.ts wow-companion-memory-conversation.test.ts wow-agreements.test.ts wow-adventure.test.ts
pnpm exec vitest run --config ../logs/journey-chrome-serial.config.mts --project browser --maxWorkers=1 --browser.screenshotFailures=false wow-agreements.browser.test.ts wow-journal.browser.test.ts wow-adventure.browser.test.ts wow-agreements-pages.browser.test.ts
pnpm -C packages/i18n typecheck
pnpm exec eslint apps/stage-tamagotchi/src/shared/wow-agreements.ts apps/stage-tamagotchi/src/shared/eventa/wow-agreements.ts apps/stage-tamagotchi/src/main/services/wow-companion/wow-agreements.ts apps/stage-tamagotchi/src/main/services/wow-companion/wow-agreements.test.ts apps/stage-tamagotchi/src/main/services/wow-companion/wow-companion-memory.ts apps/stage-tamagotchi/src/main/services/wow-companion/wow-companion-memory.test.ts apps/stage-tamagotchi/src/renderer/components/wow-agreements.vue apps/stage-tamagotchi/src/renderer/components/wow-agreements.browser.test.ts apps/stage-tamagotchi/src/renderer/utils/wow-agreements.ts apps/stage-tamagotchi/src/renderer/stores/wow-agreement-tool.ts apps/stage-tamagotchi/src/renderer/stores/wow-companion-memory-conversation.test.ts "packages/i18n/src/locales/*/wow-agreements.yaml" apps/stage-tamagotchi/src/renderer/pages/settings/wow-agreements-pages.browser.test.ts
```

- 上述四项命令分别通过。明细文件为 `agreements-node-pages.log`、`agreements-browser-final.log`、`agreements-i18n-type.log`、`agreements-lint-final.log`。临时浏览器配置沿用应用 Vitest 配置，指定 Chrome 和串行执行。
- 首轮聊天工具测试发现转换参数结构时无法处理 `trim`。改用可转换的非空白校验并在界面去掉首尾空白后，回归通过。
- 单独检查约定翻译的一致性并验证语言入口，结果见 `agreements-translations.log`。运行 `pnpm -C packages/i18n exec vitest run --config vitest.config.ts --maxWorkers=1 tests/catalog.test.ts` 时整库 36 项中 16 项通过，20 项因十种语言已有的 `dsh-pet.missing` 或 `wow-addons.recommendations` 缺项失败，详见 `agreements-i18n.log`。本项工作仅编辑约定文案。
