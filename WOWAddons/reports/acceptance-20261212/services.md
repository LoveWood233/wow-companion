# 启动、安装与配套服务验收

2026-12-12 以 2.29.7 启动器与随包材料为准。使用临时目录、合成资料和本机回环服务。情报服务另做了公开数据源的实时读取检查。

| 编号 | 功能与验收条件 | 结果 |
| --- | --- | --- |
| L01 | 两层 CMD 入口保留带空格的参数、退出码与独立日志，入口缺失时明确报错 | 通过。真实 CMD 转发，路径含空格和 &，成功、失败和入口缺失均符合预期。 |
| L02 | Windows PowerShell 5.1 正确解码、解析中文脚本 | 通过。Windows PowerShell 5.1 解析及 UTF-8 BOM 检查。 |
| L03 | 优先启动发行版，源码回退可按需构建，缺少依赖给出说明 | 通过。模拟 2.29.7 发行目录、源码构建、构建失败和依赖缺失。 |
| L04 | 默认目录、显式目录和环境变量选取正确，恢复工作目录与环境 | 通过。显式路径优先。空白路径回到默认值，两个相对路径按调用者目录解析。 |
| L05 | 开发模式、仅桥接模式透传参数，后者不创建桌面资料 | 通过。模拟开发模式、默认正式服桥接和指定无限服桥接。 |
| L06 | 二次启动、快速退出、加载失败和启动异常有正确结果与诊断 | 通过。模拟二次启动、进程创建失败、加载错误、可见错误窗和非零退出码。 |
| L07 | 旧资料与新资料共存时的启动行为 | 通过。移除旧目录检测与迁移阻断。测试禁止探测外部目录，确认独立资料文件未改动。 |
| I01 | 正式服安装器只检查模式、错误目录、首次安装、升级备份 | 通过。在临时目录实际复制、升级并核对备份。无效客户端、缺失 Lua 模块均被拒绝。 |
| I02 | 安装包哈希、版本、配套插件与桥接文件清单 | 2.29.7 最终发行目录、安装程序与内嵌内容只读校验通过。未执行系统安装。 |
| I03 | 发行说明与实际安装方式、插件种类一致 | 通过。启动器、说明和桌面版本均为 2.29.7。Chrome 核对 17 个页内链接、3 个插件目录，390 和 1440 像素宽度均无横向溢出。 |
| D01 | 中台初始化、健康检查、静态页面与数据库保护 | 通过。重复初始化保持密钥，未知数据库未被覆盖，静态文件与图标可访问。 |
| D02 | 安装注册、重复注册、身份冲突与重新连接 | 通过。真实 HTTP 请求和临时 SQLite，重复登记不重复计数。 |
| D03 | 用量检查点、重复上报、并发、回滚与无新增用量心跳 | 通过。8 个并发重复上报只接纳 1 次，冲突后保留原检查点。 |
| D04 | 日期边界、未知用量与分项 Token 统计 | 通过。验证 UTC 接收日、缺失用量、独立总量和统计周期。 |
| D05 | 登录、会话过期、退出与汇总数据隐私 | 通过。登录、注销、会话过期及聚合数据脱敏。 |
| D06 | 请求校验、限流、错误回包与超时处理 | 通过。无效格式、超量数据、限流、请求来源和模拟 socket 超时。 |
| D07 | 数据持久化、重启和备份 | 通过。重启后保留统计，备份拒绝覆盖，恢复数据库后核对累计值。 |
| D08 | 管理面板登录、十二种语言、窄屏、图表、刷新、CSV、退出与失效清理 | 通过。分别在本机 Chrome、Edge 完成同一套浏览器回归，控制台无意外错误。 |
| Q01 | 本地情报服务启动、状态、来源、职业与专精 | 通过。临时端口真实启动。健康检查、来源、13 个职业及专精可读。重复绑定提示换端口。 |
| Q02 | 资讯、职业及副本攻略筛选、攻略详情与日期 | 通过。模拟来源测试后，使用服务自身代码读取公开正式服资讯、副本、团队副本、职业分类与一篇详情。验证返回结构与缓存命中。 |
| Q03 | 缓存、过期回退、上游无响应和无效参数 | 通过。无效版本标签在发起网络请求前被拒绝。异常目录和来源失效按约定返回错误或标明旧缓存。 |

## 2.29.7 交付检查

**修复聊天角色卡保存和服务器名为空的问题并重新构建后，最终发行目录和安装包均通过只读复测。** 本次核验的安装程序为 [WoWCompanion-2.29.7-windows-x64-setup.exe](../../WoWCompanion-2.29.7-windows-x64-setup.exe)，大小 1,132,995,803 字节。脚本与 PowerShell 独立计算的 SHA-256 均与[随附摘要](../../WoWCompanion-2.29.7-windows-x64-setup.exe.sha256)一致。

```text
721c97822f1a145f36d61ef2402c003bd198e15c77e4b7aa6b8b0da1e4c7431f
```

| 最终产物 | 核验结果 |
| --- | --- |
| 发行目录 | 更新清单 1,401 个文件和发行清单 106 个文件均逐项通过。文件集合、大小和 SHA-256 一致。 |
| 插件、桥接与配套文件 | 插件的手动安装副本、内置副本与桥接合计 129 个文件匹配源码，其中含 12 个桥接文件。随包 Python、启动脚本、两份说明和离线传送门库均与来源一致。 |
| 应用归档 | 45,461 个文件通过内部 SHA-256 校验，检查 50,718 个归档路径。应用输出和资源匹配本次构建。根入口与包内版本一致，未检出旧资料迁移逻辑及所查个人资料路径，统计地址为空。 |
| 职业动画 | 9 个职业各 114 段，共 1,026 段。清单、源文件哈希、VP9、Alpha 标记、尺寸与时长全部通过。 |
| 安装器内部 | `7za t` 退出 0。主归档的 376 个文件逐一通过，含 `app.asar` 与更新清单。另存的 1,026 段 WebM 内容和重复次数也全部匹配。 |

表内项目覆盖范围重叠，不累加。程序归档仍含依赖名称、许可证、历史来源及打包器生成的依赖路径注释，旧资料检测已独立核对。

### 被拦截的前两次打包

首次打包的外层清单通过，但应用归档内的内容已错位，不能交付。核对了更新清单 1,401 个文件、发行清单 106 个文件、直接部署和内置的插件与桥接共 129 个文件，以及 9 个职业共 1,026 段动画。几组检查有重叠。

检查 `app.asar` 内部时，发现两个源码文件实际比打包头记录长 2 字节和 1 字节。它们分别为 `stage-pages/src/pages/v2/index.vue` 和 `stage-ui/src/libs/providers/providers/provider-definitions.test.ts`。后续条目累计错位 3 字节，导致主进程与应用元数据无法正确读取。该目录已隔离。交付检查增加逐文件内部 SHA-256 校验，能直接指出第一个失败的归档条目。

第二轮构建中，`stage-ui/src/stores/modules` 目录下 4 个浏览器测试在打包期间被改写，实际内容总长比打包头记录少 1,013 字节。脚本在 `speech.browser.test.ts` 检出内部校验错误，第二轮也不计为通过。制作发行目录时须等工作区写入完成，再采集要打包的文件。

### 复测发行目录和安装包

使用仓库根目录的以下命令复测。脚本只读取本地文件，复用当前桌面工作区依赖和版本号，需要 Node 24、Python 3、打包缓存中的 7za 与 PATH 中的 ffprobe。下列三项在最终产物上均退出 0。

```powershell
node WOWAddons/tests/test-delivery.cjs --installer
Get-FileHash -Algorithm SHA256 WOWAddons/WoWCompanion-2.29.7-windows-x64-setup.exe
$zip = Get-ChildItem -LiteralPath "$env:LOCALAPPDATA/electron-builder/Cache" -Recurse -File -Filter 7za.exe | Select-Object -First 1
python -B WOWAddons/tests/test-installer-payload.py 2.29.7 --sevenzip $zip.FullName
```

第一条同时检查发行目录、最终安装 EXE 和同名 `.sha256` 文件。动画检查覆盖源文件哈希、VP9 视频流、Alpha 标记、尺寸与时长，不判断逐帧视觉质量。个人资料检查覆盖已知配置和数据库路径、旧目录探测逻辑与默认统计地址，不代表通用密钥审计。

安装包另用 `7za t` 检查内嵌归档，再用 `7za x -so` 逐个计算主归档文件哈希，核对已验证的更新清单。该安装格式把 WebM 存在主归档后，因此 7za 会提示尾部有额外数据。脚本在内存中解码尾部数据块，核对每段视频的 SHA-256 和重复数量。该步骤验证视频内容集合，不验证 NSIS 实际写入的文件名。全程未执行安装程序，未改动注册表和已有用户资料。

旧版 2.29.6 的安装程序 SHA-256 与随附摘要一致，解包目录的发行清单 106 项和应用内部 46,213 个文件校验通过。旧版还用于试验只读检查方法，验证了主归档的 377 项和尾部 1,026 段视频。

## 复测命令

在 `WOWAddons` 下分别执行以下脚本。启动器模拟使用临时源码和模拟子进程。CMD 检查调用两个实际入口及测试脚本。各套场景有重复，不能相加视为独立功能数。

| 命令 | 结果 |
| --- | --- |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/test-launcher-encoding.ps1` | 中文正确解码、语法通过 |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/test-launcher.ps1` | 14 个模拟场景通过 |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/test-start-wow-companion.ps1` | 13 个模拟场景通过 |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/test-start-wow-companion-cmd.ps1` | 3 个 CMD 场景通过 |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/test-retail-install.ps1` | 安装、升级与异常拒绝通过 |

在 `WOWAddons/WoWCompanionDataHub` 下运行，Python 23 项通过。两种浏览器各运行一次完整面板测试，均通过。另在临时目录运行 `python setup.py` 和 `python backup.py saved.sqlite`，验证重复初始化、目标文件保护和备份恢复。

```powershell
python -m py_compile server.py store.py setup.py backup.py
python -m unittest discover -s tests -v
node --check web/dashboard.js
$env:DASHBOARD_PLAYWRIGHT_MODULES = (Resolve-Path ../../wow-companion/node_modules).Path
$env:DASHBOARD_BROWSER_CHANNEL = 'chrome'
node --test tests/dashboard.browser.test.mjs
$env:DASHBOARD_BROWSER_CHANNEL = 'msedge'
node --test tests/dashboard.browser.test.mjs
```

在 `WOWAddons/WoWIntelAPI` 下运行 `python -m unittest -v`，15 项通过。另以 `python server.py --port 0` 启动临时实例，核对主页、健康检查、查询与错误回包。使用 `start.ps1 -Port` 指定同一端口时退出码为 2，提示如何选择空闲端口。测试结束后关闭临时实例。在线采样使用 `IntelService.dispatch`，仅检查正式服公开页面的读取与解析，不判断攻略内容是否适用于某一服务器。

## 问题与限制

- 已修复路径含 `&` 时日志索引被截断、相对路径解析错误、正式服安装器错误目录和缺失模块未拦截的问题。
- 已修复管理面板缺少图标产生 404、情报服务同端口多实例冲突、无效参数先联网、异常目录行引发内部错误的问题。
- 已修正发行说明版本、安装步骤、桌宠形象与插件目录。情报接口是独立 Python 服务，游戏内只安装对应版本的陪伴插件与按需选用的宏插件。
- 本机未发现 Docker，未验证容器部署和外部 HTTPS 反向代理。未改动本机游戏安装、实际个人资料或运行中的服务。旧版 2.20 增量源码归档脚本不属于当前交付流程。
