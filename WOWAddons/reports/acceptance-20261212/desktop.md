# 桌面程序功能与测试清单

范围为 Electron 应用 `wow-companion/apps/stage-tamagotchi` 的 239 个 Vitest 文件。每个文件按主功能计入一行，数字按测试用例统计。

**桌面自动化汇总**　41 组，3,046 项通过，1 项跳过。Node 通过 2,270 项，Chromium 通过 776 项。重复回归按同一测试文件的最新结果合并。未调用外部 AIHubMix 付费模型。

## 测试边界

- Node 用例含真实 Windows 临时目录、独立更新程序、系统 Python、内置 Python、HTTP 桥接、本地数据中台和 SQLite。正式服的离线更新使用模拟导出文件。没有修改游戏目录。
- 浏览器用例使用 Playwright 和本机 Chrome。它们涵盖界面点击、窄屏、真实 IndexedDB、Web Audio 播放管线和本机 WebM 解码。Electron 接口与远程服务按用例模拟。
- 本表的自动化测试未接入实际游戏登录、战网启动、在线模型、云端账号、真实麦克风或扬声器。额外的无限服只读联调见[验收总表](README.md)。D36 的外部 AIHubMix 用例需要密钥，本次未调用。
- 表内的「—」表示该组没有对应环境的测试文件。D18 的连接设置页也覆盖装备、角色及历史界面。D22 的数字只统计装备专用文件。

## 启动和维护

| 编号 | 功能与检查项 | 文件数 | Node 通过 | Chromium 通过 | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| D01 | 启动、单实例、窗口生命周期与本地存储 | 8 | 16 | 23 | 通过 |
| D02 | 游戏程序选择、路径校验、默认目标与启动 | 3 | 40 | 11 | 通过 |
| D03 | 向导、首次启动、协议和自检 | 7 | 13 | 20 | 通过 |
| D04 | 安装文件与运行环境检查 | 3 | 14 | 4 | 通过 |
| D05 | 本地与自动更新、更新清单和回滚 | 7 | 65 | 3 | 通过 |
| D06 | 配置与记录备份、验证、恢复 | 3 | 14 | 10 | 通过 |
| D07 | 统计授权、上报、去重与关闭 | 4 | 38 | 13 | 通过 |
| D08 | 登录、回调和语言选择 | 5 | 23 | 4 | 通过 |
| D09 | 开发工具、远程调试和诊断记录 | 5 | 11 | 3 | 通过 |

## 桌宠、交互和语音

| 编号 | 功能与检查项 | 文件数 | Node 通过 | Chromium 通过 | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| D10 | 职业识别、素材库、导入与缩放 | 4 | 11 | 11 | 通过 |
| D11 | 动作、职业交班、待机、透明区域与交互 | 5 | 22 | 40 | 通过 |
| D12 | 工具栏、通知、悬停、鼠标与菜单 | 6 | 18 | 48 | 通过 |
| D13 | 语音开关、字幕、麦克风、语音输入和按键说话 | 15 | 75 | 49 | 通过 |
| D14 | 聊天窗口、草稿、弹幕和点击穿透 | 10 | 27 | 82 | 通过 |
| D15 | 显示器、窗口定位、全屏、背景和环境光 | 14 | 80 | 20 | 通过 |
| D16 | 桌面叠层、坐标与刷新 | 5 | 45 | — | 通过 |
| D17 | 本地模型与语音模型资源存储 | 2 | 8 | — | 通过 |

## 魔兽联动和记录

| 编号 | 功能与检查项 | 文件数 | Node 通过 | Chromium 通过 | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| D18 | 正式服与无限服连接、演示、桥接启停和异常处理 | 7 | 54 | 148 | 通过 |
| D19 | 角色资料、登录进度和离线档案 | 5 | 72 | — | 通过 |
| D20 | 金币账本与升级记录 | 2 | 47 | — | 通过 |
| D21 | 背包、银行和物品查找 | 3 | 41 | 12 | 通过 |
| D22 | 装备提示、比较、换装确认与历史 | 6 | 123 | — | 通过 |
| D23 | 当前配装、天赋、熟练度和配装建议 | 12 | 102 | 23 | 通过 |
| D24 | 任务、升级路线与任务提醒 | 7 | 73 | 16 | 通过 |
| D25 | 专业、备料与采购估价 | 2 | 6 | 16 | 通过 |
| D26 | 游戏内插件推荐、安装和设置 | 5 | 116 | 7 | 通过 |
| D27 | 宏导入、聊天触发与回执 | 3 | 9 | 6 | 通过 |
| D28 | 日历、组队增益与副本状态 | 3 | 52 | — | 通过 |
| D29 | 游戏截图请求、窗口识别和风景 | 6 | 211 | 4 | 通过 |
| D30 | 资料源、缓存、离线更新和正式服查询 | 7 | 42 | 25 | 通过 |
| D31 | 事件偏好、普通闲聊、提醒节奏和预算 | 9 | 222 | 126 | 通过 |
| D32 | 地图故事、抵达和区域策略 | 4 | 78 | — | 通过 |
| D33 | 称呼、陪伴记忆、容量与提醒 | 7 | 212 | 21 | 通过 |
| D34 | 日记记录、回顾和对话 | 5 | 21 | 8 | 通过 |

## 扩展和其他服务

| 编号 | 功能与检查项 | 文件数 | Node 通过 | Chromium 通过 | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| D35 | 桌面插件、托管会话和工具注册 | 8 | 93 | — | 通过 |
| D36 | 小组件、嵌入通信和生成接口 | 11 | 56 | — | 1 项跳过 |
| D37 | MCP 配置、连接与证据 | 5 | 28 | 9 | 通过 |
| D38 | 本地 HTTP、静态资源与通道配置 | 8 | 31 | — | 通过 |
| D39 | 电脑操作接口和截图读取限制 | 1 | 4 | — | 通过 |
| D40 | 家庭助手配置与请求 | 3 | 33 | 12 | 通过 |
| D41 | 内置工具、天气和参数校验 | 4 | 24 | 2 | 通过 |

## 问题和回归检查

- **D30**。测试单独复制了过期的桥接文件列表，导致正式服查询报 `ModuleNotFoundError`。改为复用交付清单后，10 项真实 Python 查询集成测试通过。
- **D35、D38**。Windows 普通账户创建文件符号链接时返回 `EPERM`。现在使用真实目录联接检查嵌套链接和越界资源，保留其他系统的文件符号链接检查。
- **D06**。旧用例把全部历史记录都计入便携备份。[备份设计](../../../wow-companion/docs/ai/adr/wow-companion-backup.md)要求便携备份只导出索引内会话，回滚保留所有会话。新增无索引记录并实测删除、回滚、逐项核对内容和发送队列。生产逻辑未变。
- **D14**。补全测试路由并启用真实 Vue 过渡。原来的模拟容器改变了聊天区域高度。长列表动态测量时，浏览器仍会报告 `ResizeObserver loop completed with undelivered notifications`。最后一次全量测试记录 8 次，其中互动区 7 次、聊天视口 1 次。没有屏蔽该提示。虚拟列表库 Virtua 的随包说明列有此行为。滚动、回复过渡、末条可见性和输入框位置断言通过。
- **D03**。新增 400 × 500 窗口回归。欢迎页和选择服务来源页都能单击「暂时跳过」。用例检查桌面关闭请求只发一次、请求前已保存跳过状态，且没有写成完成配置。
- **D12**。从工作区根目录执行 Vitest 会找不到应用目录中的图标资源。切换到 `apps/stage-tamagotchi` 执行后，四个停靠位置和中英文的菜单图标均有 SVG 样式。实际 Electron 窗口也已核对。
- **D18**。桌面设置页在自定义服务刚移除时，仍会按旧清单读取该服务，产生两条未处理的 `Provider definition ... not found` 异常。新增并发用例先复现故障。改为收到失效通知时停止旧清单的后续检查，正常配置仍按原规则校验。修复后共享模块 19 项和设置页 136 项通过，异常未再出现。共享模块用例不计入桌面总数。
- **D01、D14**。浏览器启动测试在卸载模拟窗口时，未完成的通信会记录 `Renderer test finished` 和 `Pinia sync runtime was disposed`。断线用例也会主动制造连接中断。这些日志与测试操作相符。

## 复测方法与结果

在仓库内的 `wow-companion/` 桌面源码目录运行。下面设置仅影响当前终端。本次离线工具目录位于本机 `I:/GameTools/CASCExplorer`。

```powershell
$env:pnpm_config_verify_deps_before_run='warn'
$env:AIHUBMIX_API_KEY=''
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONUTF8='1'
$env:WOW_COMPANION_BRIDGE_DIR=(Resolve-Path ../WOWAddons/WoWCompanionBridge).Path
$env:WOW_DATAHUB_SOURCE=(Resolve-Path ../WOWAddons/WoWCompanionDataHub).Path
$env:WOW_COMPANION_WOW_RUNTIME_TEST_PYTHON=(Get-Command python).Source
$env:WOW_COMPANION_WOW_RUNTIME_TEST_EMBEDDED=(Resolve-Path apps/stage-tamagotchi/resources/wow-companion-python/python.exe).Path
$env:WOW_COMPANION_WOW_RUNTIME_TEST_BRIDGE=$env:WOW_COMPANION_BRIDGE_DIR
$env:WOW_COMPANION_WOW_RETAIL_TEST_BRIDGE_DIR=$env:WOW_COMPANION_BRIDGE_DIR
$env:WOW_COMPANION_WOW_UPDATE_TEST_TOOLS_DIR='I:/GameTools/CASCExplorer'
$env:WOW_COMPANION_COMPUTER_USE_LIVE='1'
```

1. `pnpm exec vitest run --config apps/stage-tamagotchi/vitest.config.ts --project node --maxWorkers=1`。最终 172 个文件，2,270 项通过，1 项跳过。
2. `pnpm exec vitest run --config apps/stage-tamagotchi/vitest.config.ts --project node --maxWorkers=1 wow-retail-database-service.test.ts plugins/host/directory-import.test.ts static-assets/paths.test.ts`。修正测试环境后 31 项通过。
3. `pnpm exec vitest run --config apps/stage-tamagotchi/node_modules/.cache/acceptance-20261212/browser.config.mts --project browser --maxWorkers=2`。本机缺少 Playwright 指定版本的浏览器，临时配置复用应用浏览器项目，设置 `launchOptions.channel = 'chrome'`。它只将显式截图重定向至独立缓存，未替换测试断言。测试前将 `DESKTOP_TEST_SCREENS`、`VITE_CHATTER_CAPTURE_DIR`、`VITE_LAUNCHER_CAPTURE_DIR` 设为同一绝对截图目录。首轮修正后 66 个文件，773 项通过。
4. `pnpm exec eslint apps/stage-tamagotchi/src/main/services/wow-companion/http-server/static-assets/paths.test.ts apps/stage-tamagotchi/src/main/services/wow-companion/plugins/host/directory-import.test.ts apps/stage-tamagotchi/src/main/services/wow-companion/wow-retail-database-service.test.ts apps/stage-tamagotchi/src/renderer/utils/wow-browser-backup.browser.test.ts apps/stage-tamagotchi/src/renderer/components/InteractiveArea.browser.test.ts`。0 项错误，2 条既有测试注释长度警告。
5. `pnpm exec vitest run --config apps/stage-tamagotchi/vitest.config.ts --project node --maxWorkers=1 use-onboarding-authentication.test.ts windows/widgets/lifecycle.test.ts windows/desktop-overlay/rpc/index.electron.test.ts app/single-instance.test.ts services/electron/app.test.ts`。启动相关 16 项回归通过。
6. `pnpm -C apps/stage-tamagotchi exec vitest run --config node_modules/.cache/acceptance-20261212/browser.config.mts --project browser --maxWorkers=2 onboarding.browser.test.ts app.browser.test.ts chat-window-style-menu.browser.test.ts use-wow-guide-startup.browser.test.ts wow-guide.browser.test.ts wow-setup-checks.browser.test.ts`。31 项回归通过，含两个新测试。另单独运行 `controls-island-overflow.browser.test.ts`，44 项通过。
7. `pnpm exec eslint apps/stage-tamagotchi/src/renderer/pages/onboarding.browser.test.ts` 通过。
8. `pnpm -C packages/stage-ui exec vitest run --config vitest.config.ts --project node --maxWorkers=1 src/stores/providers/provider.test.ts`。先用 `-t 'custom instance disappears'` 复现，再运行全部 19 项，均通过。`pnpm exec eslint packages/stage-ui/src/stores/providers/provider.ts packages/stage-ui/src/stores/providers/provider.test.ts`。0 项错误，5 条既有注释长度警告。
9. `pnpm -C apps/stage-tamagotchi exec vitest run --config node_modules/.cache/acceptance-20261212/browser.config.mts --project browser --maxWorkers=2`。从应用目录复测时，首次 775 项断言通过但出现 2 条未处理错误，命令返回失败。修复 D18 后重跑 67 个文件，775 项通过，命令返回成功。另在实机联调后追加一项无限服缺少服务器名称的回归，用同一命令加筛选参数 `wow-companion.browser.test.ts -t 'complete character name'` 验证通过。修复后再跑整个 `wow-companion.browser.test.ts`，137 项全部通过，未重复计入总数。累计 776 项。

全量测试附加 `--reporter=default --reporter=json` 和 `--outputFile.json`。本机明细在仓库根目录 `logs/acceptance-20261212/`。最终结果来自 `desktop-node.json` 和 `desktop-ui-final.json`。前几轮结果保留在 `desktop-browser.json`、`desktop-startup.json` 和 `desktop-ui.json`。缓存配置和运行日志不提交。常规工作区在配好 Playwright 后可直接使用 `apps/stage-tamagotchi/vitest.config.ts`，默认会将部分界面截图写回源码目录。

<details>
<summary>本机 Chrome 复测设置</summary>

从桌面源码目录运行下列命令，在应用缓存中保存临时配置，避免改写仓库已有截图。

```powershell
$cache = 'apps/stage-tamagotchi/node_modules/.cache/acceptance-20261212'
$screens = (New-Item -Path "$cache/screens" -ItemType Directory -Force).FullName.Replace('\', '/')
$env:DESKTOP_TEST_SCREENS = $screens
$env:VITE_CHATTER_CAPTURE_DIR = $screens
$env:VITE_LAUNCHER_CAPTURE_DIR = $screens
Set-Content -LiteralPath "$cache/browser.config.mts" -Encoding utf8 -Value @'
import { playwright } from '@vitest/browser-playwright'
import config from '../../../vitest.config.ts'

config.plugins.push({
  name: 'isolate-explicit-screenshot-paths',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('.browser.test.ts') || !code.includes('screenshot('))
      return
    return code.replace(/(\.screenshot\(\{ path: )(['"`])(?!(?:\$\{|[A-Za-z]:|\/))/g, (_, prefix, quote) => prefix + quote + process.env.DESKTOP_TEST_SCREENS + '/')
  },
})
const browser = config.test.projects.find(p => p.test.name === 'browser')
browser.test.browser.provider = playwright({ launchOptions: { channel: 'chrome' } })
config.test = { ...browser.test, env: config.test.env }
config.plugins.push(...browser.plugins)
export default config
'@
```

然后执行第 9 项命令。

</details>

<details>
<summary>展开查看各组对应的 239 个测试文件和通过数</summary>

路径相对于 `wow-companion/apps/stage-tamagotchi/`。带 `.browser.test.ts` 后缀的是 Chromium 用例，其余由 Node 执行。

| 编号 | 测试文件 | 通过 | 跳过 |
| --- | --- | ---: | ---: |
| D01 | `src/main/app/ozone.test.ts` | 6 | — |
| D01 | `src/main/app/single-instance.test.ts` | 2 | — |
| D01 | `src/main/libs/bootkit/lifecycle.test.ts` | 2 | — |
| D01 | `src/main/libs/electron/persistence.test.ts` | 2 | — |
| D01 | `src/main/services/electron/app.test.ts` | 2 | — |
| D01 | `src/renderer/app.browser.test.ts` | 6 | — |
| D01 | `src/renderer/local-routes.browser.test.ts` | 17 | — |
| D01 | `src/renderer/stores/stage-window-lifecycle.test.ts` | 2 | — |
| D02 | `src/main/services/wow-companion/wow-launcher-runtime.test.ts` | 14 | — |
| D02 | `src/main/services/wow-companion/wow-launcher-windows.test.ts` | 26 | — |
| D02 | `src/renderer/pages/settings/wow-launcher.browser.test.ts` | 11 | — |
| D03 | `src/main/services/wow-companion/wow-setup-files.test.ts` | 7 | — |
| D03 | `src/renderer/components/wow-agreements.browser.test.ts` | 1 | — |
| D03 | `src/renderer/components/wow-guide.browser.test.ts` | 6 | — |
| D03 | `src/renderer/components/wow-setup-checks.browser.test.ts` | 7 | — |
| D03 | `src/renderer/composables/use-onboarding-authentication.test.ts` | 6 | — |
| D03 | `src/renderer/composables/use-wow-guide-startup.browser.test.ts` | 4 | — |
| D03 | `src/renderer/pages/onboarding.browser.test.ts` | 2 | — |
| D04 | `scripts/companion-release/files.test.ts` | 6 | — |
| D04 | `src/main/services/wow-companion/wow-delivery.test.ts` | 8 | — |
| D04 | `src/renderer/components/wow-delivery-checks.browser.test.ts` | 4 | — |
| D05 | `scripts/companion-update-helper.test.ts` | 13 | — |
| D05 | `scripts/regenerate-windows-latest.test.ts` | 2 | — |
| D05 | `scripts/update-test/generate-manifest.test.ts` | 6 | — |
| D05 | `src/main/services/electron/auto-updater.test.ts` | 31 | — |
| D05 | `src/main/services/wow-companion/wow-local-update-files.test.ts` | 5 | — |
| D05 | `src/main/services/wow-companion/wow-local-update-ready.test.ts` | 8 | — |
| D05 | `src/renderer/components/wow-local-update.browser.test.ts` | 3 | — |
| D06 | `src/main/services/wow-companion/wow-backup-repository.test.ts` | 14 | — |
| D06 | `src/renderer/pages/settings/wow-backup.browser.test.ts` | 4 | — |
| D06 | `src/renderer/utils/wow-browser-backup.browser.test.ts` | 6 | — |
| D07 | `src/main/services/wow-companion/wow-statistics-service.integration.test.ts` | 1 | — |
| D07 | `src/main/services/wow-companion/wow-statistics-service.test.ts` | 9 | — |
| D07 | `src/renderer/components/wow-statistics.browser.test.ts` | 13 | — |
| D07 | `src/shared/wow-statistics.test.ts` | 28 | — |
| D08 | `src/main/services/wow-companion/auth.test.ts` | 8 | — |
| D08 | `src/main/services/wow-companion/http-server/http/auth/index.test.ts` | 3 | — |
| D08 | `src/renderer/bridges/electron-auth-callback.browser.test.ts` | 4 | — |
| D08 | `src/renderer/components/stage-islands/controls-island/controls-island-auth-button.test.ts` | 4 | — |
| D08 | `src/renderer/composables/use-language.test.ts` | 8 | — |
| D09 | `scripts/lib/remote-debug.test.ts` | 2 | — |
| D09 | `src/main/libs/electron/devtools.test.ts` | 4 | — |
| D09 | `src/main/services/wow-companion/io-trace-recording/index.test.ts` | 2 | — |
| D09 | `src/renderer/components/devtools/resource-events.browser.test.ts` | 3 | — |
| D09 | `src/renderer/stores/stage-three-runtime-diagnostics.test.ts` | 3 | — |
| D10 | `src/main/services/wow-companion/dsh-pet-class-assets.test.ts` | 6 | — |
| D10 | `src/main/services/wow-companion/dsh-pet-library.test.ts` | 5 | — |
| D10 | `src/renderer/components/dsh-pet-settings.browser.test.ts` | 4 | — |
| D10 | `src/renderer/composables/use-wow-class-pet.browser.test.ts` | 7 | — |
| D11 | `src/renderer/components/dsh-pet-stage.browser.test.ts` | 36 | — |
| D11 | `src/renderer/composables/use-stage-painted-mask.browser.test.ts` | 3 | — |
| D11 | `src/renderer/composables/use-wow-pet-activity.test.ts` | 3 | — |
| D11 | `src/renderer/utils/dsh-pet-alpha.browser.test.ts` | 1 | — |
| D11 | `src/renderer/utils/dsh-pet-animation.test.ts` | 19 | — |
| D12 | `src/main/libs/electron/application-menu.test.ts` | 1 | — |
| D12 | `src/renderer/components/stage-islands/controls-island/controls-island-notifications.browser.test.ts` | 3 | — |
| D12 | `src/renderer/components/stage-islands/controls-island/controls-island-overflow.browser.test.ts` | 44 | — |
| D12 | `src/renderer/components/stage-islands/controls-island/controls-island-root.test.ts` | 10 | — |
| D12 | `src/renderer/electron-mouse.browser.test.ts` | 1 | — |
| D12 | `src/renderer/utils/fade-on-hover.test.ts` | 7 | — |
| D13 | `src/main/services/electron/global-shortcut-uiohook.test.ts` | 18 | — |
| D13 | `src/main/services/electron/global-shortcut.test.ts` | 18 | — |
| D13 | `src/main/services/electron/media-permissions.test.ts` | 23 | — |
| D13 | `src/renderer/components/inlay/voice-inlay.browser.test.ts` | 12 | — |
| D13 | `src/renderer/components/settings/push-to-talk-shortcut.browser.test.ts` | 6 | — |
| D13 | `src/renderer/components/stage-islands/controls-island/controls-island-microphone.browser.test.ts` | 5 | — |
| D13 | `src/renderer/components/stage-islands/controls-island/controls-island-speech-mute.test.ts` | 3 | — |
| D13 | `src/renderer/components/stage-islands/speech-caption-bubble.browser.test.ts` | 11 | — |
| D13 | `src/renderer/components/wow-journal-entry-voice.browser.test.ts` | 3 | — |
| D13 | `src/renderer/composables/use-dsh-pet-speech.browser.test.ts` | 7 | — |
| D13 | `src/renderer/composables/use-hearing-input-channel.test.ts` | 4 | — |
| D13 | `src/renderer/composables/use-push-to-talk-shortcut.browser.test.ts` | 5 | — |
| D13 | `src/renderer/composables/useCaptionItems.test.ts` | 3 | — |
| D13 | `src/renderer/utils/voice-input-lifecycle.test.ts` | 2 | — |
| D13 | `src/renderer/utils/voice-input-suppression.test.ts` | 4 | — |
| D14 | `src/main/windows/chat/floating-placement.test.ts` | 15 | — |
| D14 | `src/main/windows/chat/mode-switch.test.ts` | 12 | — |
| D14 | `src/renderer/components/chat-viewport-layout.browser.test.ts` | 3 | — |
| D14 | `src/renderer/components/chat-window/chat-danmaku-feed-menu.browser.test.ts` | 2 | — |
| D14 | `src/renderer/components/chat-window/chat-window-style-menu.browser.test.ts` | 6 | — |
| D14 | `src/renderer/composables/use-chat-draft-handover.browser.test.ts` | 3 | — |
| D14 | `src/renderer/composables/use-chat-feed-expiry.browser.test.ts` | 15 | — |
| D14 | `src/renderer/composables/use-chat-floating-click-through.browser.test.ts` | 10 | — |
| D14 | `src/renderer/pages/chat.browser.test.ts` | 1 | — |
| D14 | `src/renderer/components/InteractiveArea.browser.test.ts` | 42 | — |
| D15 | `src/main/libs/electron/location.test.ts` | 5 | — |
| D15 | `src/main/libs/electron/window-manager/reusable.test.ts` | 2 | — |
| D15 | `src/main/services/electron/screen.test.ts` | 2 | — |
| D15 | `src/main/services/electron/window-backdrop.test.ts` | 7 | — |
| D15 | `src/main/windows/inlay/bounds.test.ts` | 4 | — |
| D15 | `src/main/windows/shared/animator.test.ts` | 3 | — |
| D15 | `src/main/windows/shared/app-icon.test.ts` | 5 | — |
| D15 | `src/main/windows/shared/display.test.ts` | 21 | — |
| D15 | `src/main/windows/shared/fullscreen.test.ts` | 3 | — |
| D15 | `src/main/windows/shared/window.test.ts` | 9 | — |
| D15 | `src/renderer/composables/use-screen-ambient-light.browser.test.ts` | 6 | — |
| D15 | `src/renderer/composables/use-window-backdrop.browser.test.ts` | 14 | — |
| D15 | `src/renderer/stores/fullscreen.test.ts` | 13 | — |
| D15 | `src/renderer/window-context.test.ts` | 6 | — |
| D16 | `src/main/windows/desktop-overlay/rpc/index.electron.test.ts` | 2 | — |
| D16 | `src/main/windows/desktop-overlay/window-contract.test.ts` | 4 | — |
| D16 | `src/renderer/pages/desktop-overlay-coordinates.test.ts` | 15 | — |
| D16 | `src/renderer/pages/desktop-overlay-polling.test.ts` | 20 | — |
| D16 | `src/shared/desktop-overlay-live-window-smoke.test.ts` | 4 | — |
| D17 | `src/main/services/electron/model-asset-storage.test.ts` | 6 | — |
| D17 | `src/main/services/electron/sherpaw-model-assets.test.ts` | 2 | — |
| D18 | `src/main/services/wow-companion/wow-companion-client.test.ts` | 13 | — |
| D18 | `src/main/services/wow-companion/wow-companion-runtime.test.ts` | 37 | — |
| D18 | `src/renderer/components/wow-connection-status.browser.test.ts` | 8 | — |
| D18 | `src/renderer/components/wow-tools.browser.test.ts` | 3 | — |
| D18 | `src/renderer/pages/settings/wow-companion.browser.test.ts` | 137 | — |
| D18 | `src/shared/wow-companion-errors.test.ts` | 2 | — |
| D18 | `src/shared/wow-companion-http.test.ts` | 2 | — |
| D19 | `src/main/services/wow-companion/wow-companion-archive.test.ts` | 6 | — |
| D19 | `src/main/services/wow-companion/wow-companion-profiles.test.ts` | 16 | — |
| D19 | `src/main/services/wow-companion/wow-companion-saved-history.test.ts` | 4 | — |
| D19 | `src/renderer/stores/wow-companion-snapshot-request.test.ts` | 23 | — |
| D19 | `src/shared/wow-companion-login-progress.test.ts` | 23 | — |
| D20 | `src/main/services/wow-companion/wow-companion-gold.test.ts` | 19 | — |
| D20 | `src/main/services/wow-companion/wow-companion-level-history.test.ts` | 28 | — |
| D21 | `src/main/services/wow-companion/wow-companion-item-storage.test.ts` | 23 | — |
| D21 | `src/renderer/components/wow-companion-item-storage.browser.test.ts` | 12 | — |
| D21 | `src/shared/wow-companion-inventory.test.ts` | 18 | — |
| D22 | `src/main/services/wow-companion/wow-companion-equipment-comparisons.test.ts` | 7 | — |
| D22 | `src/main/services/wow-companion/wow-companion-equipment-history.test.ts` | 22 | — |
| D22 | `src/renderer/stores/wow-companion-equipment-prompt.test.ts` | 71 | — |
| D22 | `src/renderer/stores/wow-companion-equipment.test.ts` | 12 | — |
| D22 | `src/shared/wow-companion-equipment-comparisons.test.ts` | 6 | — |
| D22 | `src/shared/wow-companion-equipment-offer.test.ts` | 5 | — |
| D23 | `src/main/services/wow-companion/wow-companion-loadouts.test.ts` | 13 | — |
| D23 | `src/renderer/components/wow-builds.browser.test.ts` | 16 | — |
| D23 | `src/renderer/stores/tools/builtin/wow-build-assistant.browser.test.ts` | 3 | — |
| D23 | `src/renderer/stores/tools/builtin/wow-build-assistant.test.ts` | 6 | — |
| D23 | `src/renderer/stores/wow-companion-loadout-context.test.ts` | 16 | — |
| D23 | `src/renderer/stores/wow-companion-talent-context.browser.test.ts` | 4 | — |
| D23 | `src/renderer/stores/wow-companion-talent-context.test.ts` | 9 | — |
| D23 | `src/renderer/stores/wow-companion-weapon-skills-context.test.ts` | 7 | — |
| D23 | `src/renderer/utils/wow-build-client.test.ts` | 8 | — |
| D23 | `src/shared/wow-companion-loadout.test.ts` | 7 | — |
| D23 | `src/shared/wow-companion-talents.test.ts` | 19 | — |
| D23 | `src/shared/wow-companion-weapon-skills.test.ts` | 17 | — |
| D24 | `src/renderer/components/wow-quests.browser.test.ts` | 14 | — |
| D24 | `src/renderer/stores/tools/builtin/wow-quest-assistant.browser.test.ts` | 2 | — |
| D24 | `src/renderer/stores/tools/builtin/wow-quest-assistant.test.ts` | 6 | — |
| D24 | `src/renderer/stores/wow-companion-quest-interaction.test.ts` | 10 | — |
| D24 | `src/renderer/stores/wow-companion-quest-policy.test.ts` | 25 | — |
| D24 | `src/renderer/utils/wow-quest-client.test.ts` | 7 | — |
| D24 | `src/shared/wow-companion-quests.test.ts` | 25 | — |
| D25 | `src/renderer/components/wow-professions.browser.test.ts` | 16 | — |
| D25 | `src/renderer/utils/wow-profession-source.test.ts` | 6 | — |
| D26 | `src/main/services/wow-companion/wow-addons-catalog.test.ts` | 40 | — |
| D26 | `src/main/services/wow-companion/wow-addons-install.test.ts` | 56 | — |
| D26 | `src/main/services/wow-companion/wow-addons-settings.test.ts` | 6 | — |
| D26 | `src/main/services/wow-companion/wow-addons.test.ts` | 14 | — |
| D26 | `src/renderer/pages/settings/wow-addons.browser.test.ts` | 7 | — |
| D27 | `src/renderer/stores/tools/builtin/wow-macro-import-chat.browser.test.ts` | 1 | — |
| D27 | `src/renderer/stores/tools/builtin/wow-macro-import.browser.test.ts` | 5 | — |
| D27 | `src/shared/wow-macro-import.test.ts` | 9 | — |
| D28 | `src/renderer/stores/wow-companion-calendar.test.ts` | 3 | — |
| D28 | `src/renderer/stores/wow-companion-group-buffs.test.ts` | 16 | — |
| D28 | `src/shared/wow-companion-instance.test.ts` | 33 | — |
| D29 | `src/main/services/wow-companion/wow-screen-assist-runtime.test.ts` | 13 | — |
| D29 | `src/main/services/wow-companion/wow-screen-assist-windows.test.ts` | 4 | — |
| D29 | `src/renderer/pages/settings/wow-screen-assist.browser.test.ts` | 4 | — |
| D29 | `src/renderer/stores/wow-scenery-controller.test.ts` | 16 | — |
| D29 | `src/renderer/stores/wow-screen-assist-controller.test.ts` | 11 | — |
| D29 | `src/renderer/stores/wow-screen-assist-policy.test.ts` | 167 | — |
| D30 | `src/main/services/wow-companion/wow-data-cache.test.ts` | 8 | — |
| D30 | `src/main/services/wow-companion/wow-data-update-service.test.ts` | 11 | — |
| D30 | `src/main/services/wow-companion/wow-data-update-setup.test.ts` | 5 | — |
| D30 | `src/main/services/wow-companion/wow-retail-database-service.test.ts` | 11 | — |
| D30 | `src/renderer/components/wow-data-settings.browser.test.ts` | 11 | — |
| D30 | `src/renderer/components/wow-retail-database.browser.test.ts` | 14 | — |
| D30 | `src/renderer/stores/tools/builtin/wow-retail-database.test.ts` | 7 | — |
| D31 | `src/renderer/components/wow-event-preferences.browser.test.ts` | 3 | — |
| D31 | `src/renderer/pages/settings/wow-chatter.browser.test.ts` | 15 | — |
| D31 | `src/renderer/stores/wow-chatter-settings.browser.test.ts` | 56 | — |
| D31 | `src/renderer/stores/wow-companion-chatter-context.test.ts` | 76 | — |
| D31 | `src/renderer/stores/wow-companion-chatter-policy.test.ts` | 19 | — |
| D31 | `src/renderer/stores/wow-companion-chatter.browser.test.ts` | 52 | — |
| D31 | `src/renderer/stores/wow-companion-idle.test.ts` | 62 | — |
| D31 | `src/renderer/stores/wow-companion-policy.test.ts` | 61 | — |
| D31 | `src/renderer/stores/wow-companion-rhythm.test.ts` | 4 | — |
| D32 | `src/renderer/stores/wow-companion-forever-arrival.test.ts` | 4 | — |
| D32 | `src/renderer/stores/wow-companion-forever-story-request.test.ts` | 27 | — |
| D32 | `src/renderer/stores/wow-companion-location-lore.test.ts` | 7 | — |
| D32 | `src/renderer/stores/wow-companion-location-policy.test.ts` | 40 | — |
| D33 | `src/main/services/wow-companion/wow-companion-memory.test.ts` | 58 | — |
| D33 | `src/renderer/components/wow-companion-memories.browser.test.ts` | 10 | — |
| D33 | `src/renderer/stores/wow-companion-memory-conversation.test.ts` | 35 | — |
| D33 | `src/renderer/stores/wow-companion-memory-notices.test.ts` | 26 | — |
| D33 | `src/renderer/stores/wow-companion-player-address.test.ts` | 20 | — |
| D33 | `src/renderer/stores/wow-player-address-request.test.ts` | 73 | — |
| D33 | `src/renderer/stores/wow-player-address-settings.browser.test.ts` | 11 | — |
| D34 | `src/renderer/pages/settings/wow-journal.browser.test.ts` | 8 | — |
| D34 | `src/renderer/stores/tools/builtin/image-journal.test.ts` | 2 | — |
| D34 | `src/renderer/stores/wow-journal-dialogue.test.ts` | 6 | — |
| D34 | `src/renderer/utils/wow-journal-chat.test.ts` | 3 | — |
| D34 | `src/shared/wow-companion-journal.test.ts` | 10 | — |
| D35 | `src/main/services/wow-companion/plugins/features/static-assets/index.test.ts` | 7 | — |
| D35 | `src/main/services/wow-companion/plugins/host/directory-import.test.ts` | 15 | — |
| D35 | `src/main/services/wow-companion/plugins/host/managed-sessions.test.ts` | 1 | — |
| D35 | `src/main/services/wow-companion/plugins/index.test.ts` | 64 | — |
| D35 | `src/main/services/wow-companion/plugins/kits/index.test.ts` | 1 | — |
| D35 | `src/main/services/wow-companion/plugins/kits/widget/asset-url.test.ts` | 1 | — |
| D35 | `src/renderer/stores/tools/plugins.test.ts` | 2 | — |
| D35 | `src/shared/eventa/plugin/domains.test.ts` | 2 | — |
| D36 | `src/main/services/wow-companion/widgets/index.test.ts` | 2 | — |
| D36 | `src/main/services/wow-companion/widgets/providers/nanobanana.test.ts` | 1 | — |
| D36 | `src/main/services/wow-companion/widgets/validation.test.ts` | 9 | — |
| D36 | `src/main/windows/widgets/index.test.ts` | 10 | — |
| D36 | `src/main/windows/widgets/lifecycle.test.ts` | 4 | — |
| D36 | `src/renderer/stores/tools/builtin/widgets.test.ts` | 16 | 1 |
| D36 | `src/renderer/widgets/extension-ui/components/iframe-request.test.ts` | 6 | — |
| D36 | `src/renderer/widgets/extension-ui/composables/use-bridge-spark.test.ts` | 4 | — |
| D36 | `src/renderer/widgets/extension-ui/composables/use-iframe-message-port.test.ts` | 1 | — |
| D36 | `src/renderer/widgets/extension-ui/shared/eventa-runtime.test.ts` | 2 | — |
| D36 | `src/shared/eventa/widgets-gamelet-request.test.ts` | 1 | — |
| D37 | `src/main/services/wow-companion/mcp-servers/index.test.ts` | 10 | — |
| D37 | `src/renderer/components/wow-mcp-check.browser.test.ts` | 9 | — |
| D37 | `src/renderer/pages/settings/modules/mcp-config.test.ts` | 11 | — |
| D37 | `src/renderer/stores/tools/mcp.test.ts` | 1 | — |
| D37 | `src/renderer/utils/wow-mcp-evidence.test.ts` | 6 | — |
| D38 | `src/main/services/wow-companion/channel-server/config.test.ts` | 2 | — |
| D38 | `src/main/services/wow-companion/http-server/index.test.ts` | 1 | — |
| D38 | `src/main/services/wow-companion/http-server/server-manager/index.test.ts` | 2 | — |
| D38 | `src/main/services/wow-companion/http-server/static-assets/index.test.ts` | 7 | — |
| D38 | `src/main/services/wow-companion/http-server/static-assets/paths.test.ts` | 5 | — |
| D38 | `src/main/services/wow-companion/http-server/static-assets/route.test.ts` | 4 | — |
| D38 | `src/main/services/wow-companion/http-server/static-assets/session-store.test.ts` | 8 | — |
| D38 | `src/renderer/stores/settings/server-channel.test.ts` | 2 | — |
| D39 | `src/main/services/wow-companion/computer-use/runtime.test.ts` | 4 | — |
| D40 | `src/main/services/wow-companion/home-assistant/request.test.ts` | 33 | — |
| D40 | `src/renderer/pages/settings/modules/home-assistant.browser.test.ts` | 10 | — |
| D40 | `src/renderer/stores/tools/home-assistant.browser.test.ts` | 2 | — |
| D41 | `src/renderer/stores/tools/built-in.test.ts` | 1 | — |
| D41 | `src/renderer/stores/tools/builtin/weather.test.ts` | 20 | — |
| D41 | `src/renderer/stores/tools/selection.browser.test.ts` | 2 | — |
| D41 | `src/renderer/stores/tools/testing/strict-tool-schema.test.ts` | 3 | — |

</details>
