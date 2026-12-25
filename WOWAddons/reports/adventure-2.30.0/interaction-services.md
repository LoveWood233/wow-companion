# 2.30.0 聊天、情绪反馈与配套服务验收

验收使用合成游戏状态和独立测试会话。浏览器测试保留实际的聊天、角色卡、偏好及会话存储逻辑，模拟游戏进程通信、模型和语音服务。没有读取实际玩家档案、启动游戏或请求付费模型。

## 聊天和主动陪伴

| 编号 | 功能和判断条件 | 结果 |
| --- | --- | --- |
| E01 | 玩家分享成功时庆祝，表达疲惫或遭遇挫折时安慰，轻松聊天时允许自我调侃 | 通过。实测手动聊天及主动模型请求携带语气提示，保留当前角色人设。普通资料问答优先回答问题。 |
| E02 | 接住上一句，避免每轮从问候开始 | 通过。最近一句的语气只在同一聊天、角色卡、游戏分支、账号、角色和登录期间沿用。15 分钟后失效。消息删除、清空、会话切换和时钟回拨有测试。 |
| E03 | 保护隐私 | 通过。主动提示只接收语气方向，不附加之前的聊天原文、语音转录或私人话题。记录在当前窗口内存，最多 32 个用户回合。不新增永久情绪档案。 |
| E04 | 依据游戏状态调整反馈 | 通过。只有明确通关的副本记录可触发通关庆祝。有阵亡记录时优先安慰，避免数次数或调侃失误。营火和地区话题可轻松一点，暂离与低调模式保持克制。 |
| E05 | 避免重复或追问 | 通过。检查最近 30 分钟内的聊天，最多回看 32 条，对比最近 5 句回复。忽略大小写、全半角、空格和标点。玩家未回应时，拦截疑问句及常见催答语。被拦截结果不发气泡、不合成语音、不确认日志回执、不扣战斗进度。 |
| E06 | 连续两次主动闲聊未获回应 | 通过。暂停继续生成普通闲聊及风景互动，玩家开口或旧消息过期后按原频率恢复。独立游戏警告、功能提醒和手动问答保持可用。 |
| E07 | 保留安静、静音、战斗、冷却和时效约束 | 通过。临时安静期间仍能手动问答，恢复后等待新的间隔。战斗或换角色时丢弃迟到结果。已有低生命值警告继续按原规则处理。 |
| E08 | 无模型也能变化表达 | 通过。升级、阵亡、复活分别新增一条轮换文案。实际显示或播报后轮换，静默与低调气泡保持原规则，不额外调用模型。12 个语种共 36 条均已检查非空及插值字段，另用浏览器验证升级提醒连续三次切换。 |

在 `wow-companion/apps/stage-tamagotchi/` 执行以下检查。

| 检查 | 结果 |
| --- | --- |
| `pnpm exec vitest run --project node wow-companion-dialogue.test.ts wow-companion-chatter-context.test.ts wow-companion-chatter-policy.test.ts wow-companion-idle.test.ts wow-companion-policy.test.ts wow-companion-rhythm.test.ts wow-companion-quest-interaction.test.ts` | 7 个文件，250 项通过 |
| `pnpm exec vitest run --config node_modules/.cache/acceptance-20261212/browser.config.mts --project browser --maxWorkers=1 wow-companion-chatter.browser.test.ts` | 本机无头 Chrome，57 项通过 |
| `pnpm run typecheck` | 通过 |
| `pnpm exec eslint src/renderer/stores/wow-companion-dialogue.ts src/renderer/stores/wow-companion-dialogue.test.ts src/renderer/stores/wow-companion.ts src/renderer/stores/wow-companion-chatter.browser.test.ts src/renderer/pages/settings/wow-companion.browser.test.ts` | 最终 5 个文件通过 |
| `pnpm -F @wow-companion/i18n build` 和 `pnpm -F @wow-companion/i18n typecheck` | 通过 |
| `pnpm -F @wow-companion/i18n test` | 64 项通过，20 项既有全量目录一致性检查失败。其他语种仍缺少旧版部分文案，包括桌宠动画缺失提示和插件推荐。未放宽断言。 |

语气提示引导已配置的聊天模型。自然度仍受模型能力、人设及语言影响。重复和追问拦截适用于主动生成的普通闲聊与风景互动，不能判定所有同义改写或无标点问句。

设置页原有调度测试给普通闲聊和风景互动返回同一问句，触发了新增防重复逻辑。现将两个情形分开测试。两个不同话题同时到期时，保留先风景后普通闲聊的独立调度断言。若后一条重复上一问，则阻止再次播报及写入会话。这两项随桌面全套浏览器回归核对，不计入上表 57 项。

## 启动、安装和配套服务

| 编号 | 程序与覆盖范围 | 结果 |
| --- | --- | --- |
| S01 | Windows PowerShell 5.1 读取中文启动器、解析语法，模拟发行版优先、开发模式、仅桥接、错误目录及启动异常 | 编码通过。两组模拟分别通过 14 项和 13 项。模拟目录为 2.30.0。 |
| S02 | 两层 CMD 入口的路径、特殊字符、参数、退出码和日志 | 3 项通过 |
| S03 | 正式服插件及两服宏插件的安装、检查、更新、备份和错误拒绝 | 两套临时安装测试通过。未操作游戏目录。 |
| S04 | 数据中台认证、存储、HTTP、隐私和统计 | Python 23 项通过，管理面板脚本语法通过。 |
| S05 | 管理面板登录、汇总、切换语言、CSV、窗口宽度和会话过期 | Chrome、Edge 分别通过一套真实本地面板测试。 |
| S06 | 情报接口参数、目录解析、缓存、错误处理、HTTP 状态和端口冲突 | Python 15 项通过。仅用测试数据和本机回环服务。 |

在 `WOWAddons` 下运行。各场景有重叠，不能相加当作独立功能总数。

```powershell
foreach ($test in 'test-launcher-encoding','test-launcher','test-start-wow-companion','test-start-wow-companion-cmd','test-retail-install','test-macro-install') {
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests/$test.ps1"
}
Set-Location WoWCompanionDataHub
python -B -m unittest discover -s tests
node --check web/dashboard.js
$env:DASHBOARD_PLAYWRIGHT_MODULES = (Resolve-Path ../../wow-companion/node_modules).Path
foreach ($channel in 'chrome','msedge') {
  $env:DASHBOARD_BROWSER_CHANNEL = $channel
  node --test tests/dashboard.browser.test.mjs
}
Set-Location ../WoWIntelAPI
python -B -m unittest
```

此处启动器与插件安装检查使用临时目录。它们不验证最终 Windows 安装程序或正在运行的游戏客户端。

## 共享界面、基础包与模型服务

在 `wow-companion/packages/` 下各包的目录内运行 Node 测试。共享界面和模型服务使用 `pnpm exec vitest run --no-cache --maxWorkers=1 --project node`。基础包只有一个测试项目，命令省略 `--project node`。

| 组件 | 检查范围 | 结果 |
| --- | --- | --- |
| `stage-ui` | 共享聊天、角色及模块逻辑全量 Node 测试 | 170 个文件，1,359 项通过 |
| `stage-shared` | 游戏知识、任务和装备资料、存储、界面与系统辅助函数 | 26 个文件，338 项通过 |
| `provider-inference` | 模型适配、请求和响应处理，使用自动化测试数据 | 19 个文件，188 项通过 |
| `stage-pages` | 设置、语音、角色卡编辑和历史 | Chrome 7 个文件，26 项通过 |
| `stage-ui` | 角色卡、聊天历史、多窗口、语音、资料卡、登录和引导 | Chrome 29 个文件，278 项通过 |

浏览器共 36 个文件、304 项通过，其中包含上轮 301 项和本次额外检查的 `onboarding.browser.test.ts` 3 项。沿用[上轮选择规则](../acceptance-20261212/shared-browser.md)，临时配置继承两个包的 Vitest 配置，指定本机 Chrome 和模拟音视频设备，使用 `--maxWorkers=1`，设置页另加 `--no-file-parallelism`。缓存、截图和失败日志均放在独立的 `node_modules/.cache/adventure-*` 临时目录，不修改共享参考截图。

首轮读取语言包时恰逢重建，两个设置页面测试文件和一个 Node 文件导入中断。重建完成后，设置页全部通过，`consciousness.test.ts` 单文件 15 项复测通过。共享界面首轮另有一个语音目录跨窗口调用超时，重跑完整 29 个浏览器文件后通过。未调整超时时间或弱化断言。浏览器仍能看到长列表布局的 ResizeObserver 提示、模拟语音目录故障、跨窗口关闭和离线请求的日志。未实测真实云账号、麦克风或付费服务。
