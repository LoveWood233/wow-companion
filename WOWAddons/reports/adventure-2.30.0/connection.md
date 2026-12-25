# 连接恢复与周重置验收

| 编号 | 功能 | 验证目标 | 结果 |
| --- | --- | --- | --- |
| C01 | 晚启动 | 两服登录稳定后，桥接从短心跳等到真实当前资料 | 通过。模拟游戏登录 25 秒后才读帧，等级从 29 变为 32，收到 32 级和当前金币、登录标识、脱战次数、原背包记录。 |
| C02 | 传输公平 | 同时保留战斗、位置、低血量和分片机会 | 通过。每 12 个心跳仅占一个状态位。每 2 秒发送登录标识与脱战次数。原分片与控制位继续运转。 |
| C03 | 数据新鲜度 | 跨角色、旧帧、重复帧和冻结画面不能冒充新资料 | 通过。背包、进度、日历空闲补发保留修订号与原始采集时间，失配角色与已取消的背包不再补发。 |
| C04 | 窗口诊断 | 区分游戏未开、最小化、外部窗口遮挡与无效数据 | 通过模拟窗口测试，包括零尺寸最小化、游戏子窗口、边角被挡、读取中途被挡、未识别与校验失败。 |
| C05 | 静默恢复 | 重新验证递增心跳，禁止伪造连接、死亡等事件 | 通过。原窗口、角色、会话验证三个递增心跳后恢复，空档重新建立基线。冻结心跳不能恢复连接。 |
| C06 | 周重置 | 公共 API 可用时透传周重置时间和服务器偏移，保留旧档兼容 | 通过。覆盖跨日、负偏移、接口抛错、缺值和非法输入。 |
| C07 | 桌面界面 | 12 种语言的诊断、协议解析、恢复状态 | 通过。12 份 YAML 各 5 个键全部可解析且非空，Chrome 定向验证同步提示及遮挡和校验失败后的恢复。 |
| C08 | 回归 | 真实 Lua 模拟、桥接全量、桌面定向、版本一致性 | 通过。正式服与桥接为 2.28.0，无限服含 Camelot 入口为 1.24.0。 |

## 验证记录

2026-12-12 在仓库内建立隔离副本，排除个人配置、校准文件与运行缓存。使用 Lupa 执行两服 Lua，模拟游戏公开接口，经真实帧编码、像素解码和 Python 状态机验证。没有启动游戏、部署客户端插件或修改玩家宏。

| 范围 | 命令及目录 | 结果 |
| --- | --- | --- |
| 正式服 | WoWMapCompanion 中运行 `python -B -m unittest discover -s tests -v` | 301 通过，7 项仅适用无限服 |
| 无限服 | WoWForeverCompanion 中运行 `python -B -m unittest discover -s tests -v` | 327 通过，1 项仅适用正式服 |
| 桥接 | WoWCompanionBridge 中运行 `python -B -m unittest discover -s . -v` | 402 通过 |
| 两服桥接网页 | WOWAddons 中运行 `node --test tests/test-bridge-ui.cjs` | 2 通过 |
| 桌面状态与策略 | 桌面仓库下运行 `pnpm exec vitest run --config apps/stage-tamagotchi/vitest.config.ts --project=node --maxWorkers=1` 并指定连接、日历、策略测试 | 3 个文件，69 通过 |
| 连接面板与设置 | `pnpm exec vitest run --config ../logs/adventure-2.30.0/diagnostics-chrome.config.mts --project=browser --maxWorkers=1` 定向执行 wow-connection-status 和 wow-companion 设置页 | 15 通过，133 项因关键词筛选未运行。临时配置将截图重定向，未改快照基线。 |
| 静态检查 | `pnpm exec eslint` 检查连接与日历相关 6 个文件，`git diff --check` 检查变更范围 | 通过 |

原始日志位于 `WOWAddons/logs/adventure-2.30.0-connection/` 和仓库根目录的 `logs/adventure-2.30.0/connection-*.log`。

## 接口与限制

- [客户端日期 API 声明](https://raw.githubusercontent.com/Gethe/wow-ui-source/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/DateAndTimeDocumentation.lua)列出了 `C_DateAndTime.GetSecondsUntilWeeklyReset`。插件按当前客户端实际可读性使用该接口，加上 `GetServerTime()` 得到 `calendar.nextWeeklyResetAt`，单位为 Unix 秒。以服务器日历与 UTC 的同一时刻计算 `calendar.serverUtcOffsetMinutes`，东区为正。两项均可独立缺失，不假定国服固定重置日。
- 12 个心跳对应正常运行时约 12 秒。捕获间断可能错过本轮。背包、日历和进度沿用原六分钟采集节奏，最近一次记录在有空余分片机会时轮转，耗时受包大小和高优先级传输影响。新字段和补发功能需加载新版插件。
- Windows 仅在游戏客户区与采集范围的交集内检查九个位置。细小、透明或忽略命中测试的浮层可能只触发读码失败。模拟测试无法替代真实客户端的窗口遮挡、缩放和游戏 API 可用性验收。
