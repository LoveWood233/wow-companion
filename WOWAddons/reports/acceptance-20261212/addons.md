# 游戏插件和本机桥接验收 · 2026-12-12

33 项均通过下列离线或本机检查，游戏内实机验收另列。覆盖正式服 2.27.0、无限服 1.23.0、宏导入 1.0.0、本机桥接 2.27.0。下表按功能列出验收项。测试模块写作 `test_名称.py`，对应两服插件的 `tests/` 或 `WoWCompanionBridge/`。

| 编号 | 功能和检查点 | 测试模块或检查方式 | 结果 |
| --- | --- | --- | --- |
| P01 | 安装、检查模式、两服独立目录、更新备份、清单文件齐全 | 临时 AddOns 目录和 TOC | 通过 |
| P02 | 插件加载、命令、语言、网格显示和位置校准 | addon、localization、11 个语言代码下的命令冒烟 | 通过 |
| P03 | 登录、角色身份、切换、重载、离线和隐私字段 | addon、player_presence、login_progress | 通过 |
| P04 | 地图坐标、场景、区域重试和副本 | position、coordinates、instance | 通过 |
| P05 | 升级、战斗、累计脱战、死亡和复活 | addon、life_state、life_transport、cross_language | 通过 |
| P06 | 账号和角色金币基线、收支、重载和计数上界 | addon、bridge | 通过 |
| P07 | 角色档案、属性、专业技能和法术书 | character_archive、archive、character_profile、character_attributes、character_skill_lines | 通过 |
| P08 | 离线历史、角色隔离、容量和恢复 | offline_history | 通过 |
| P09 | 背包汇总、库存未知、重复采集 | inventory | 通过 |
| P10 | 背包和银行分类、部分可见、分页和传输 | item_storage、item_storage_pipeline | 通过 |
| P11 | 当前穿戴、装备获取和完整性 | equipment、loadout、equipment_loadout | 通过 |
| P12 | 属性比较、候选、点击确认和结果 | equipment_compare、confirm_equip、equipment_offer、equipment_swap、equipment_comparison | 通过 |
| P13 | 任务日志、目标、交付和不完整信息 | quests | 通过 |
| P14 | 天赋节点、未提交和受限状态 | talents | 通过 |
| P15 | 两服武器技能状态和数据传输 | weapon_skills | 分服通过 |
| P16 | 日历、跨年和去重 | calendar | 通过 |
| P17 | 队伍增益缺失和不可判断场景 | group_buffs | 通过 |
| P18 | 旅程日志、首次通关和重放 | journal、journal_completion | 通过 |
| P19 | 无限服探索区域提醒、重入和失效 | exploration_warning | 通过 |
| P20 | 网格亮度、心跳缓存、分片节奏与断点恢复 | telemetry_performance、transfer_pacing、bulk_resume | 通过 |
| P21 | AFK、营火状态刷新和接口不可用时清除 | player_presence、cross_language、pulse | 通过 |
| P22 | 战斗低血量、死亡和拾取变化去重 | cross_language、pulse | 通过 |
| P23 | 经验、声望、进度、锁定和定期更新 | character_archive、cross_language | 通过 |
| P24 | 已学配方、成就、已探索区域和部分数据保留 | character_archive | 通过 |
| M01 | 宏编辑、换行、语法和字节长度校验 | macro_import | 通过 |
| M02 | 宏新增、更新、同名冲突、容量和战斗限制 | macro_import | 通过 |
| M03 | 自动导入、焦点丢失、粘贴核验、取消与回执 | macro_import | 通过 |
| M04 | 只读宏回执观察脚本 | Watch-MacroImport.ps1 | 通过 |
| B01 | 双协议、像素解码、校验和、坏帧、缩放和校准 | geometry、connection、cross_language、profiles | 通过 |
| B02 | 新鲜度、暂停、断线、恢复、事件游标、演示隔离 | bridge、pulse、connection | 通过 |
| B03 | 本机 HTTP 状态、校准配置、演示页面、预览有效性和错误提示 | bridge、profiles、浏览器实测 | 通过 |
| B04 | 两服服务启动、托管父进程退出和释放端口 | managed_lifecycle、profiles | 通过 |
| B05 | 正式服只读资料库、独立查询进程和异常数据 | retail_query | 通过 |

## 执行结果

Python 3.13 和两服插件测试目录中已有的 Lupa 2.8 运行真实 Lua 5.1。游戏 API 和输入设备用测试数据模拟。为防止个别测试重写仓库的样本与历史日志，Python 三套测试在 `WOWAddons/logs/acceptance-20261212-addons/` 的隔离副本执行。已逐个比对 142 个 Lua、TOC、Python 和 HTML 文件，与当前工作区内容一致。

| 执行目录 | 命令 | 通过 | 跳过 | 失败 |
| --- | --- | ---: | ---: | ---: |
| WoWMapCompanion | `python -m unittest discover -s tests -v` | 298 | 7 | 0 |
| WoWForeverCompanion | `python -m unittest discover -s tests -v` | 324 | 1 | 0 |
| WoWCompanionBridge | `python -m unittest discover -v` | 395 | 0 | 0 |
| WOWAddons | `node --test tests/test-bridge-ui.cjs` | 2 | 0 | 0 |

Python 测试共 1,017 项通过。8 个跳过项均为另一版本专用的武器技能分支，已在相应版本通过。桥接的 395 项包括 26 项宏测试，涵盖真实 Lua 插件、两种协议回执与模拟的焦点和输入流程。两服容器链路各验证 5 个随身包、2 个银行容器和 1 个账号银行容器，经真实 Lua 渲染、像素解码、HTTP 分页读出。

其他命令从 `WOWAddons` 执行。临时脚本和日志仅留在本机 `logs/acceptance-20261212-addons/`。

- `pwsh -File tests/test-macro-install.ps1` 与 `powershell.exe -NoProfile -NonInteractive -File tests/test-macro-install.ps1` 均通过。在临时客户端目录验证首次安装、更新和备份，确认检查模式无写入，错服及缺失模块均被拦截。
- `python logs/acceptance-20261212-addons/slash-smoke.py` 在两服各 11 个语言代码下依次调用 14 次命令，核对输出及两种协议自检。共 308 次调用通过。
- 在隔离目录对两个游戏分别使用 `WoWCompanionBridge/start.ps1 -Game $game -Demo -Port $port`、`Watch-MacroImport.ps1 -Game $game -Port $port -DurationSeconds 1` 和 `WoWCompanionBridge/stop.ps1 -Game $game`。两服临时端口、回执观察和退出均通过。演示未制造宏保存回执。
- 使用 Chrome 与仓库 Playwright 操作两个临时服务页面。升级、换区、死亡、复活、进出战斗、保存负坐标、刷新、暂停、退出和恢复通过。在 390、800、1100 像素宽度未发现横向溢出。复测无页面异常或控制台错误。另用上表的浏览器测试验证合成网格显示和校准后旧图清除。

## 本轮修复

- 宏安装脚本原先允许把无限服插件写入正式服。现在无限服需要明确指定路径，并在写入前核对客户端目录及两套插件所需文件。两服安装说明已改为按清单复制全部模块。
- 宏观察脚本支持独立桥接的自定义端口，并核对游戏版本。
- 调整校准、暂停、重新定位和采集报错后，桥接会清除旧预览。页面根据 `frameAvailable` 判断有无截图，避免无图时反复请求。演示暂停仍标记数据来源，断线显示重试状态，未连接时说明排查办法。

## 尚未实机确认

用户另行登录无限服，1.22.0 与新版桥接的实测结果见[验收总表](README.md#无限服只读实机联调)。未修改本机游戏目录、角色存档、剪贴板或玩家宏。以下为随包版本仍需核实的项目。

1. 分别用正式服和无限服登录，确认插件加载无 Lua 错误，网格可读，角色、地图和金币与桌面一致。实际窗口缩放、HDR、遮挡和最小化恢复留待实测。
2. 触发真实任务、升级、战斗、组队、银行、拾取和副本场景，核对游戏接口是否开放，核对提醒时机和重载后的历史。
3. 由玩家在游戏中确认可换装备，并核对结果。使用测试角色检查真实输入法、焦点、宏保存回读、冲突和中途取消，避免覆盖玩家宏。
