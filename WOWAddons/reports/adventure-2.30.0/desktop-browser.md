# 桌面浏览器回归明细

Windows 本地无头 Chrome 共运行 69 个文件，794 项通过。使用 Vitest 和 Playwright 测试桌面渲染层，涉及 Electron、模型、游戏和外部服务的接口按场景模拟。实机和桌面打包版的测试另列于[回归总表](README.md)。

首次运行遇到截图目录、依赖重建和浏览器连接中断，随后串行运行过慢，有四个场景超时。完整重跑使用两个工作进程、独立截图目录和 45 秒的测试与钩子时限，保留每个测试的交互及断言。随后恢复默认超时时间，单独复跑这 4 个文件，65 项全部通过。复测结果不重复计入总数。

| 复测场景 | 完整重跑耗时 | 默认时限再次验证 |
| --- | --- | --- |
| 角色创建表单交互 | 6443 ms | 6162 ms |
| 保留本机凭据，不启动云端会话 | 302 ms | 414 ms |
| 插件按版本、分类与分页搜索及模拟安装 | 2893 ms | 2931 ms |
| 手记私有批注、授权与修改后撤销权限 | 291 ms | 293 ms |

## 测试文件

| 模块 | 测试文件 | 通过 |
| --- | --- | ---: |
| 桌面启动 | [app.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/app.browser.test.ts) | 6 |
| 桌面与窗口 | [bridges/electron-auth-callback.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/bridges/electron-auth-callback.browser.test.ts) | 4 |
| 组件 | [components/InteractiveArea.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/InteractiveArea.browser.test.ts) | 42 |
| 组件 | [components/chat-viewport-layout.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/chat-viewport-layout.browser.test.ts) | 3 |
| 组件 | [components/chat-window/chat-danmaku-feed-menu.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/chat-window/chat-danmaku-feed-menu.browser.test.ts) | 2 |
| 组件 | [components/chat-window/chat-window-style-menu.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/chat-window/chat-window-style-menu.browser.test.ts) | 6 |
| 组件 | [components/devtools/resource-events.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/devtools/resource-events.browser.test.ts) | 3 |
| 组件 | [components/dsh-pet-settings.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/dsh-pet-settings.browser.test.ts) | 4 |
| 组件 | [components/dsh-pet-stage.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/dsh-pet-stage.browser.test.ts) | 36 |
| 组件 | [components/inlay/voice-inlay.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/inlay/voice-inlay.browser.test.ts) | 12 |
| 组件 | [components/settings/push-to-talk-shortcut.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/settings/push-to-talk-shortcut.browser.test.ts) | 6 |
| 组件 | [components/stage-islands/controls-island/controls-island-microphone.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/stage-islands/controls-island/controls-island-microphone.browser.test.ts) | 5 |
| 组件 | [components/stage-islands/controls-island/controls-island-notifications.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/stage-islands/controls-island/controls-island-notifications.browser.test.ts) | 3 |
| 组件 | [components/stage-islands/controls-island/controls-island-overflow.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/stage-islands/controls-island/controls-island-overflow.browser.test.ts) | 44 |
| 组件 | [components/stage-islands/speech-caption-bubble.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/stage-islands/speech-caption-bubble.browser.test.ts) | 11 |
| 组件 | [components/wow-agreements.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-agreements.browser.test.ts) | 6 |
| 组件 | [components/wow-builds.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-builds.browser.test.ts) | 16 |
| 组件 | [components/wow-companion-item-storage.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-companion-item-storage.browser.test.ts) | 12 |
| 组件 | [components/wow-companion-memories.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-companion-memories.browser.test.ts) | 10 |
| 组件 | [components/wow-connection-status.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-connection-status.browser.test.ts) | 11 |
| 组件 | [components/wow-data-settings.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-data-settings.browser.test.ts) | 11 |
| 组件 | [components/wow-delivery-checks.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-delivery-checks.browser.test.ts) | 4 |
| 组件 | [components/wow-event-preferences.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-event-preferences.browser.test.ts) | 3 |
| 组件 | [components/wow-guide.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-guide.browser.test.ts) | 6 |
| 组件 | [components/wow-journal-entry-voice.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-journal-entry-voice.browser.test.ts) | 3 |
| 组件 | [components/wow-local-update.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-local-update.browser.test.ts) | 3 |
| 组件 | [components/wow-mcp-check.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-mcp-check.browser.test.ts) | 9 |
| 组件 | [components/wow-professions.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-professions.browser.test.ts) | 16 |
| 组件 | [components/wow-quests.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-quests.browser.test.ts) | 14 |
| 组件 | [components/wow-retail-database.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-retail-database.browser.test.ts) | 14 |
| 组件 | [components/wow-setup-checks.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-setup-checks.browser.test.ts) | 7 |
| 组件 | [components/wow-statistics.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-statistics.browser.test.ts) | 13 |
| 组件 | [components/wow-tools.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/components/wow-tools.browser.test.ts) | 3 |
| 交互逻辑 | [composables/use-chat-draft-handover.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-chat-draft-handover.browser.test.ts) | 3 |
| 交互逻辑 | [composables/use-chat-feed-expiry.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-chat-feed-expiry.browser.test.ts) | 15 |
| 交互逻辑 | [composables/use-chat-floating-click-through.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-chat-floating-click-through.browser.test.ts) | 10 |
| 交互逻辑 | [composables/use-dsh-pet-speech.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-dsh-pet-speech.browser.test.ts) | 7 |
| 交互逻辑 | [composables/use-push-to-talk-shortcut.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-push-to-talk-shortcut.browser.test.ts) | 5 |
| 交互逻辑 | [composables/use-screen-ambient-light.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-screen-ambient-light.browser.test.ts) | 6 |
| 交互逻辑 | [composables/use-stage-painted-mask.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-stage-painted-mask.browser.test.ts) | 3 |
| 交互逻辑 | [composables/use-window-backdrop.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-window-backdrop.browser.test.ts) | 14 |
| 交互逻辑 | [composables/use-wow-class-pet.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-wow-class-pet.browser.test.ts) | 7 |
| 交互逻辑 | [composables/use-wow-guide-startup.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/composables/use-wow-guide-startup.browser.test.ts) | 4 |
| 桌面与窗口 | [electron-mouse.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/electron-mouse.browser.test.ts) | 1 |
| 桌面与窗口 | [local-routes.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/local-routes.browser.test.ts) | 17 |
| 页面 | [pages/chat.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/chat.browser.test.ts) | 1 |
| 页面 | [pages/onboarding.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/onboarding.browser.test.ts) | 2 |
| 页面 | [pages/settings/modules/home-assistant.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/modules/home-assistant.browser.test.ts) | 10 |
| 页面 | [pages/settings/wow-addons.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-addons.browser.test.ts) | 7 |
| 页面 | [pages/settings/wow-adventure.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-adventure.browser.test.ts) | 3 |
| 页面 | [pages/settings/wow-agreements-pages.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-agreements-pages.browser.test.ts) | 1 |
| 页面 | [pages/settings/wow-backup.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-backup.browser.test.ts) | 4 |
| 页面 | [pages/settings/wow-chatter.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-chatter.browser.test.ts) | 15 |
| 页面 | [pages/settings/wow-companion.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-companion.browser.test.ts) | 138 |
| 页面 | [pages/settings/wow-journal.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-journal.browser.test.ts) | 8 |
| 页面 | [pages/settings/wow-launcher.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-launcher.browser.test.ts) | 11 |
| 页面 | [pages/settings/wow-screen-assist.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/pages/settings/wow-screen-assist.browser.test.ts) | 4 |
| 状态与工具 | [stores/tools/builtin/wow-build-assistant.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/builtin/wow-build-assistant.browser.test.ts) | 3 |
| 状态与工具 | [stores/tools/builtin/wow-macro-import-chat.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/builtin/wow-macro-import-chat.browser.test.ts) | 1 |
| 状态与工具 | [stores/tools/builtin/wow-macro-import.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/builtin/wow-macro-import.browser.test.ts) | 5 |
| 状态与工具 | [stores/tools/builtin/wow-quest-assistant.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/builtin/wow-quest-assistant.browser.test.ts) | 2 |
| 状态与工具 | [stores/tools/home-assistant.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/home-assistant.browser.test.ts) | 2 |
| 状态与工具 | [stores/tools/selection.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/tools/selection.browser.test.ts) | 2 |
| 状态与工具 | [stores/wow-chatter-settings.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/wow-chatter-settings.browser.test.ts) | 56 |
| 状态与工具 | [stores/wow-companion-chatter.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/wow-companion-chatter.browser.test.ts) | 57 |
| 状态与工具 | [stores/wow-companion-talent-context.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/wow-companion-talent-context.browser.test.ts) | 4 |
| 状态与工具 | [stores/wow-player-address-settings.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/stores/wow-player-address-settings.browser.test.ts) | 11 |
| 桌面与窗口 | [utils/dsh-pet-alpha.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/utils/dsh-pet-alpha.browser.test.ts) | 1 |
| 桌面与窗口 | [utils/wow-browser-backup.browser.test.ts](../../../wow-companion/apps/stage-tamagotchi/src/renderer/utils/wow-browser-backup.browser.test.ts) | 6 |
