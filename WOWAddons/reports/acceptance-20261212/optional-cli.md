# 可选开发插件验收

2026-12-12 在 Windows、Node.js 24.14.0 下离线检查。Claude Code 命令行是单独的开发工具，未随 Windows 桌面程序交付。下面的转发验证用模拟通道，未连接真实服务、调用模型或发布软件。

| 编号 | 功能与验收条件 | 结果 |
| --- | --- | --- |
| C01 | 命令入口和构建 | 已修复。原来把命令注册为 `tsdown`，指向不存在的 `dist/run.js`。现在注册 `wow-companion-plugin-claude-code-cli`，实际执行 `dist/run.mjs`。 |
| C02 | 钩子类型和输入校验 | 已修复。原依赖未导出 `HookInput`。现在按实际使用字段校验未知输入，拒绝空输入、非法 JSON、缺失事件名、缺失提示和非文本提示。格式错误不会回显输入内容。 |
| C03 | 转发和连接回收 | 通过模拟。只转发 `UserPromptSubmit`，中文、表情和首尾空白原样保留。其他事件不连接。连接等待上限为 5 秒，关闭自动重连，成功、连接失败、发送失败均关闭客户端。 |
| C04 | 命令帮助、错误码和静默模式 | 通过。无参数、帮助、版本、子命令帮助都可用。未知命令和选项返回非零值。修复原先参数读取错误和启动日志泄漏，静默模式不输出错误文本且保留失败码。移除仅在帮助中出现、没有实现的构建器参数。 |
| C05 | 实际模型和通道联调 | 未执行。未安装全局命令，直接从 `package.json` 读取命令路径，以 Node.js 启动构建产物。 |

## 复查记录

移除 5 项未使用依赖并更新锁文件后，在 `wow-companion/` 工作区复测。类型检查、构建、改动文件的 ESLint 和 `git diff --check` 退出码均为 0。Vitest 通过 12 项，另用子进程检查构建产物 14 项，均通过。原先的未使用依赖报错和错误命令入口已消失。

复测使用现有依赖目录，未重新安装。pnpm 提示本机依赖目录中的 `allowBuilds` 设置与工作区不同。publint 提示私有插件没有单独声明许可证字段，两条提示均未阻止构建。未验证全新安装环境。

```powershell
$env:pnpm_config_offline = 'true'
$env:pnpm_config_verify_deps_before_run = 'warn'
$env:NODE_DISABLE_COMPILE_CACHE = '1'
$package = '@wow-companion/wow-companion-plugin-claude-code'
pnpm -F $package typecheck
pnpm -F $package build
pnpm -F $package exec vitest run src/hook.test.ts --no-cache
Set-Location plugins/wow-companion-plugin-claude-code
../../node_modules/.bin/eslint.cmd src/cli.ts src/hook.ts src/hook.test.ts tsdown.config.ts vitest.config.ts package.json tsconfig.json
```

子进程检查覆盖无参数、帮助、版本、子命令帮助、未知命令、空输入、非法 JSON、静默参数、静默日志级别、缺失提示、忽略其他事件、调试输出、调试加静默、未知选项。逐项断言退出码、输出内容与 4 秒内结束。有效用户提示仅在模拟 SDK 中发送。

## 已移除的占位项

- B 站直播插件的原入口只输出 `WIP`。移除前类型检查和构建退出码为 0，未实现连接直播间或接收及转发弹幕。
- 国际象棋插件只有包清单。本地全部 Git 引用的文件历史中，`5deac10c` 引入清单，`44651185` 将其改名迁移。两个目录树中均只有 `package.json`，没有可运行的游戏代码。

按用户决定移除两项后，核对两个插件入口及包清单均已不存在。工作区配置、根包清单和锁文件未再匹配这两个插件名。两项均不计入可用功能数量。
