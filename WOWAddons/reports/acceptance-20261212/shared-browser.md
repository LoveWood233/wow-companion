# 共享组件浏览器验收 · 2026-12-12

以下各项按测试文件逐一核对。文件名省略 `.browser.test.ts`。S01–S07 属于 `packages/stage-pages`，其余属于 `packages/stage-ui`。包含角色卡和魔兽资料功能，以及直接关联的聊天、存储和音频功能。

| 编号 | 功能 | 测试文件 | 通过数 |
| --- | --- | --- | ---: |
| S01 | 听觉总览和按键说话 | `hearing/index` | 7 |
| S02 | 唤醒词选角与共用读音 | `wake-words` | 3 |
| S03 | 角色历史、恢复和背景 | `card-detail` | 4 |
| S04 | 视频宠物模式编辑人设 | `card-editor-runtime` | 2 |
| S05 | 角色列表、封面与状态 | `card-list-item` | 7 |
| S06 | 唤醒词冲突提醒 | `wake-word-conflict-alert` | 1 |
| S07 | 角色编辑离开确认与返回 | `use-wow-companion-card-editor-page` | 2 |
| S08 | 角色抽屉选择、管理 | `character-switcher-drawer` | 2 |
| S09 | 助手消息和贴图 | `assistant-item` | 4 |
| S10 | 聊天历史 | `history` | 42 |
| S11 | 天赋与装备卡、来源、点数和跳转 | `tool-call-wow-build-widget` | 6 |
| S12 | 任务卡、版本区分、进度与交付 | `tool-call-wow-quest-widget` | 6 |
| S13 | 资料卡、可信链接、缓存和折叠状态 | `tool-call-wow-reference-widget` | 16 |
| S14 | 正式服本地资料卡、字段和详情 | `tool-call-wow-retail-widget` | 13 |
| S15 | 首次使用和模型服务入口 | `step-welcome` | 4 |
| S16 | 模型表情控制 | `model-settings/live2d` | 1 |
| S17 | 清空模块数据及角色记忆 | `use-data-maintenance` | 6 |
| S18 | 显示模型存取 | `display-models.repo` | 2 |
| S19 | 动作编辑工作台 | `workbench` | 1 |
| S20 | 聊天媒体附件 | `chat-assets` | 5 |
| S21 | 模型文件存储 | `model-assets-opfs` | 4 |
| S22 | 统计开关与隐私 | `openpanel` | 2 |
| S23 | 聊天后台任务 | `chat-background-tasks` | 4 |
| S24 | 聊天贴图发送 | `chat-stickers` | 7 |
| S25 | 账号切换与会话生命周期 | `session-store-lifecycle` | 21 |
| S26 | 会话多窗口同步 | `session-store` | 14 |
| S27 | 上下文桥接与附件引用 | `context-bridge.contract` | 29 |
| S28 | 角色语音预览 | `speech-card-preview` | 3 |
| S29 | 语音与服务商同步 | `speech` | 20 |
| S30 | 贴图使用偏好及并发 | `stickers` | 25 |
| S31 | 角色卡默认设置继承 | `wow-companion-card-inheritance` | 3 |
| S32 | 角色卡多窗口同步、历史恢复与关闭清理 | `wow-companion-card-sync` | 15 |
| S33 | 角色卡模型控制同步与切换语言保留自定义内容 | `wow-companion-card` | 2 |
| S34 | 登录、会话令牌、离线处理与账户切换 | `auth` | 15 |
| S35 | 聊天历史布局 | `history-layout` | 3 |

**Chrome 实测 35 个文件、301 条通过。** 设置页 7 个文件 26 条，共享组件 28 个文件 275 条。S11 至 S14 的 41 条专门验证魔兽资料卡。S34 和 S35 是为排查登录与历史布局补测的文件。

## 发现与修复

- 离线登录后，后台刷新余额失败会产生未处理的 Promise 拒绝。增加捕获与可诊断的提示，保留正常登录状态。先用离线回归复现，再通过 S34 验证。
- 角色卡变化后有 1.5 秒的同步等待。关闭窗口后旧定时器仍可能访问已销毁的 Pinia，复现为 `Pinia destroyed`。已改为每次编辑或销毁时清理定时器，校验异步回调所属的作用域。S32 增加了定时器回归，修复后未再出现该报错。并发测试有一次超时，随后独立复测和整组复测均通过。
- S33 实际加载中英文翻译，验证新卡初始英文名为 WoW Companion。切换至简体中文后，模板显示“魔兽陪伴精灵”，已保存卡保留原名和描述。自定义名字与描述在切回英文后也保留，卡 ID 仍为 `default`。会话按卡 ID 索引，金币记录另按账号与角色 GUID 索引。未读取用户资料。
- 旧测试对产品名的断言已更新。历史视图引入页面样式，角色编辑与历史接口改用本地测试响应。语音与角色卡测试允许本机浏览器实际读取内置模型压缩包和 WASM，避免将模拟接口的 JSON 误当资源。

## 仍可见的提示与边界

- 长聊天列表采用动态高度虚拟滚动。Chrome 在 S10 的部分布局变化时报告 `ResizeObserver loop completed with undelivered notifications`。该行为在已安装的 `virtua/README.md` 中有说明。对照真实 Vue 过渡后提示仍在，未屏蔽错误。消息绘制、滚动、锚点、附件和历史布局断言均通过。
- 语音多窗口测试关闭模拟窗口时，部分选择请求尚未返回，有 RPC 已释放的日志。语音服务异常、离线与拒绝同步等故障场景也有预期日志。Vitest 未报告未处理拒绝。该结果不覆盖真实麦克风、付费语音或云端账号。
- 使用本机 Chrome 无头执行，保留项目的模拟音视频设备。未覆盖 Electron 原生窗口和游戏实机，本项也未改参考截图。
- 补跑 `auth.test.ts` 5 条与 `wow-companion-card.test.ts` 46 条共 51 条 Node 测试，均通过，未计入浏览器总数。两个共享包的 typecheck 均通过。11 个相关文件的 ESLint 为 0 错误，13 条原有长注释提醒。pnpm 还提示桌面应用的 node_modules 与锁文件不同步，本次未重装。

## 运行环境与复查

在桌面源码根目录运行下列 PowerShell 命令。临时配置从项目 Vitest 配置加载，使用 Chrome 通道并将验收截图写入独立目录。本机日志可查 `../logs/shared-pages-browser-complete.log`、`../logs/shared-ui-browser-complete.log`、`../logs/shared-ui-node-verified.log`。

```powershell
$raw = rg -ilP '(?<!@)wow-|wowcompanion|warcraft|魔兽|wuxianwow' -g '*.browser.test.ts' packages/stage-ui packages/stage-pages
$paths = @(($raw + (rg --files packages/stage-ui packages/stage-pages -g '*.browser.test.ts' | Where-Object { $_ -match 'wow-' })) | ForEach-Object { $_.Replace('\','/') } | Sort-Object -Unique)
$ui=@($paths|Where-Object { $_ -match 'packages/stage-ui/' })
$pages=@($paths|Where-Object { $_ -match 'packages/stage-pages/' })
$ui+=@('packages/stage-ui/src/stores/auth.browser.test.ts','packages/stage-ui/src/components/scenarios/chat/components/history-layout.browser.test.ts')
$pages+=@('packages/stage-pages/src/pages/settings/modules/hearing/index.browser.test.ts')
$pages=@($pages|Sort-Object -Unique)
$ui=@($ui|Sort-Object -Unique)
Write-Output "Actual files $($ui.Count) and $($pages.Count)"
$env:pnpm_config_verify_deps_before_run='warn'
$env:NO_COLOR='1'
pnpm exec vitest run --config ../logs/shared-pages-chrome.config.mts --no-file-parallelism --maxWorkers=1 --reporter=verbose @pages
pnpm exec vitest run --config ../logs/shared-ui-chrome.config.mts --project=browser --maxWorkers=1 --reporter=verbose @ui
pnpm exec vitest run --config ../logs/shared-ui-chrome.config.mts --project=node --maxWorkers=1 packages/stage-ui/src/stores/auth.test.ts packages/stage-ui/src/stores/modules/wow-companion-card.test.ts
pnpm -F @wow-companion/stage-pages typecheck
pnpm -F @wow-companion/stage-ui typecheck
```
