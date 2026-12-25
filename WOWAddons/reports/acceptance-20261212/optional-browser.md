# 可选浏览器扩展验收 · 2026-12-12

此扩展属于单独安装的可选插件。测试使用插件构建产物和静态配置，不安装到用户浏览器，不接入外部账号。

| 编号 | 功能 | 检查项 | 结果 |
| --- | --- | --- | --- |
| B01 | 弹窗错误提示与清除按钮 | 按钮颜色、样式与点击处理类型 | 改用支持的红色次级样式，类型通过 |
| B02 | 后台连接标识 | 身份结构符合当前服务器 SDK | 使用 extension 字段传递扩展名和版本，类型通过 |
| B03 | Chrome 扩展 | 构建、清单与页面、后台、内容脚本资源 | MV3 构建通过，清单及弹窗引用的 10 个资源均存在且非空 |
| B04 | Firefox 扩展 | 构建、清单与页面、后台、内容脚本资源 | MV2 构建通过，清单及弹窗引用的 10 个资源均存在且非空 |
| B05 | 页面、视频、字幕和通知设置 | 入口存在与采集开关，标注实机限制 | 两份产物均含 5 个开关、上下文事件、通知事件和扩展标识共 8 项，限静态检查 |
| B06 | 严格类型检查 | 保留 WXT 的严格索引检查，执行 vue-tsc | 通过，strict 和 noUncheckedIndexedAccess 均为 true |

原始检查有 8 条 TypeScript 错误。插件中 2 处已修正，另 6 条源自共享表单和 UnoCSS 规则的索引类型，已由主程序维护方修复。没有通过关闭类型检查绕过错误。

在桌面源码根目录执行以下命令，退出码均为 0。构建和类型检查日志位于工作区 `logs/acceptance-20261212/web-extension-*.log`。pnpm 仍提示桌面应用的 node_modules 与锁文件不同步。

```powershell
$env:pnpm_config_verify_deps_before_run='warn'
pnpm -F @wow-companion/wow-companion-plugin-web-extension build:firefox
pnpm -F @wow-companion/wow-companion-plugin-web-extension build
pnpm -F @wow-companion/wow-companion-plugin-web-extension compile
```

验证对象为扩展 0.12.0-beta.5。构建后的内容脚本匹配 HTTP 与 HTTPS 网页。页面、视频、字幕与通知默认开启，视觉采集默认关闭。未在用户浏览器安装，未连接实际网页、账号或 WebSocket。真实站点字幕识别、视觉采集和消息投递尚未实测。
