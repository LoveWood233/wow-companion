# 2.30.1 设置提示验收

2026 年 12 月 13 日。正式服和无限服共享一条提示，分别显示在「游戏连接」与「连接诊断与采集设置 → 屏幕位置校准」。

> 非战斗时，先退出文字输入，再按住 Shift，用鼠标左键拖动游戏内的数据传输码。松开左键即可定位。

[启动已验证的桌面版](../../wow-companion/apps/stage-tamagotchi/dist-portable-2.30.1/win-unpacked/wow-companion.exe) · [Windows x64 离线安装包](../WoWCompanion-2.30.1-windows-x64-setup.exe) · [校验文件](../WoWCompanion-2.30.1-windows-x64-setup.exe.sha256)

- 保留两服已有的拖动操作，设置只显示说明。打包时包含配套的拖动代码。没有向游戏目录写入，也没有操作游戏或修改个人资料。
- 本次只新增英文和简体中文提示。桌面程序从单独的源码副本构建，没有引入并行开发的蓝贴页面。2.30.0 发行目录和安装包保留。
- 两个未通过校验的候选包已隔离在本机日志目录，启动器不指向它们。最终版本的 49,264 条依赖路径与 2.30.0 一致。

| 验证命令 | 结果 |
| --- | --- |
| `pnpm -C apps/stage-tamagotchi exec vitest run --config node_modules/.cache/acceptance-20261212/browser.config.mts --project browser --maxWorkers=1 src/renderer/pages/settings/wow-companion.browser.test.ts src/renderer/components/wow-connection-status.browser.test.ts` | 150 项通过，覆盖中英提示、两服切换、校准展开、390 像素宽深色界面 |
| `pnpm -F @wow-companion/i18n exec vitest run tests/catalog.test.ts -t 'in (en\|zh-Hans)$'` | 中英文 6 项通过，其他语言未选取 |
| `pnpm -F @wow-companion/i18n typecheck` 和 `pnpm typecheck --concurrency=1 --continue=always` | 均通过。工作区 60 项成功，59 项缓存 |
| `pnpm exec eslint` 检查改动的组件、测试、桌面版本和中英文文案 | 通过 |
| `pnpm run lint` | 最终复查通过，0 错误、671 条警告 |
| `pnpm -C apps/stage-tamagotchi run build` 及 `electron-builder --win` | 桌面构建、便携版及离线安装包通过。未配置签名证书，未执行安装 |
| `test-launcher.ps1`、`test-start-wow-companion.ps1`、`test-start-wow-companion-cmd.ps1` | 14、13、3 项模拟分别通过 |
| `node WOWAddons/tests/test-packaged-flow.cjs` | 两服的默认提示和校准提示均可见。20 个页面、聊天、重复启动与退出通过，无页面或控制台错误 |
| `node WOWAddons/tests/test-delivery.cjs` | 1,401 条更新哈希、106 条发行哈希、129 个插件与桥接文件、45,503 条内部哈希、1,026 个视频通过 |
| `python -B WOWAddons/tests/test-installer-payload.py 2.30.1 --sevenzip <7za.exe>` | 安装包 376 个文件和 1,026 个视频校验通过。安装包 SHA-256 与校验文件一致 |
