# AGENTS.md｜《黑色肉鸽》

## 项目

一句话：使用 TypeScript、原生 HTML5 Canvas 2D 和 Vite 开发的单机微信横屏小游戏，无服务器、无内购和广告。

开始任务前，阅读本任务涉及的文档和现有文件。项目定稿如下：

| 文件 | 用途 |
|---|---|
| `docs/1-立项文档.md` | 项目目标、范围和成功标准 |
| `docs/2-开发说明.md` | 技术栈、设计、阶段安排和验收底线 |
| `docs/3-执行计划.md` | EP01–EP12 路线、任务范围、依赖与验收方式 |
| `docs/4-进度.md` | 当前阶段、任务清单和完成状态 |
| `docs/5-项目结构.md` | 已存在且有长期作用的文件和目录 |
| `docs/6-数值配置规格.md` | 游戏数值与配置表的唯一真相源 |
| `docs/7-微信真机验收清单.md` | EP11 微信开发者工具与真机验收步骤 |
| `docs/v1.1/1-立项文档.md` 至 `5-数值与配置增补.md` | V1.1（EP13–EP18）的问题清单、技术方案、执行计划、视觉规范和新增配置；V1.1 新增数值以 `5-数值与配置增补.md` 为准，V1.0 数值仍以 `docs/6-数值配置规格.md` 为准 |

## 技术栈、目录与命令

- 技术栈以 `docs/2-开发说明.md` 为准：TypeScript、原生 HTML5 Canvas 2D、Vite、微信小游戏开发者工具。系统默认字体，不依赖服务端或服务端数据库。游戏配置计划使用 JSON，本地进度使用单 Key 结构化 JSON 存档。
- 数值与配置表以 `docs/6-数值配置规格.md` 为唯一真相源。业务代码不得硬编码该文档中的数值或新增魔法数字；应从配置读取。若需要的数值或规则未在该文档定义，先停下并向用户确认。
- 当前已建立 `docs/`、`src/`、`src/config/`、`src/platform/`、`src/platform/storage/`、`src/platform/audio/`、`src/shell/`、`src/game/`、`src/core/engine/`、`src/core/stats/`、`src/core/skills/`、`src/core/weapons/`、`src/core/progression/`、`src/core/battle/`、`src/core/meta/`、`src/renderer/world/`、`src/renderer/ui/`、`src/renderer/meta/`、`src/renderer/compliance/`、`tests/core/`、`tests/core/engine/`、`tests/core/skills/`、`tests/core/progression/`、`tests/core/battle/`、`tests/core/meta/`、`tests/renderer/world/`、`tests/renderer/ui/`、`tests/renderer/meta/`、`tests/platform/`、`tests/game/`、`tests/simulation/`、`src/renderer/theme/`、`docs/v1.1/`、`scripts/` 和 `wx/`。
- 已验证命令：安装使用 `npm install`；本地开发使用 `npm run dev`，或在 Windows 上双击根目录 `本地试玩.bat`（自动查找 node 并打开 http://127.0.0.1:5173/；地址后加 `?safe=notch` 可模拟刘海屏安全区）；严格类型检查使用 `npm run typecheck`；测试使用 `npm test`；300 局平衡模拟使用 `npm run sim`（约 1–5 分钟，不在 `npm test` 中）；浏览器生产构建使用 `npm run build`；微信小游戏构建使用 `npm run build:wx` 或直接运行 `node scripts/build-wx.mjs`。
- 当前主机的默认 PATH 没有 `npm` 命令。本轮使用临时启动器调用 npm CLI 12.2.3 完成上述验证；在普通终端运行前，须先确保 npm CLI 可用。
- 后端与服务端数据库均不需要。不得因此自行添加服务端、网络请求或数据库。

## 单窗口闭环执行规则

- 全程由当前单一窗口完成，不拆分多窗口或多模型任务。
- 同一轮只聚焦 `docs/4-进度.md` 中的一个最小任务，不跨阶段，不提前开展后续阶段工作。进度文档尚无可执行任务时，先补齐事实清单，再开始单个任务。
- 每个任务严格按以下四步收口：① 列出改动计划；② 编码实现；③ 运行测试，并按 `docs/2-开发说明.md` 的验收底线逐项自审；④ 更新 `docs/4-进度.md` 与 `docs/5-项目结构.md`。文档初始化任务按其范围执行，不借机初始化业务工程或依赖。
- `docs/1-立项文档.md`、`docs/2-开发说明.md`、`docs/3-执行计划.md` 和 `docs/6-数值配置规格.md` 是用户提供的项目基准文档。任何这些文档未定义的新机制、数值变动或依赖引入，必须先停下向用户确认。数值配置以 `docs/6-数值配置规格.md` 为唯一真相源。没有确认，不实施相关改动。
- 不擅自修改定稿内容，不跨任务顺手重构，不覆盖或删除任务范围之外的文件。
- 新机制、方案和实现不得突破 `docs/1-立项文档.md` 的产品范围、`docs/2-开发说明.md` 的设计约定及 `docs/3-执行计划.md` 的任务范围。技术实现细节可自行决定并验证，影响项目基准文档的决定须先确认。

## 验收底线

适用任务须依据 `docs/2-开发说明.md` 验收。项目整体底线包括：微信主包严格小于 4 MB、无外部网络请求且断网可完整通关；Core 数值边界单测全部通过；主流手机完成 8 分钟流程后流畅且不闪退；界面避开微信胶囊区域；切到后台自动暂停；适龄提示、健康忠告和隐私指引完整展示。尚未建立工程时，不得声称这些验收已通过。

## 验证与记录

- 只报告实际运行过的命令和观察到的结果。无法运行的项目标明“未验证”，命令未建立时标“待建立”。
- 每项任务完成后，按四步闭环更新进度和项目结构，只记录已发生的事实。项目结构只列实际存在且有长期作用的文件与目录。
- 每个 EP 完成且停在确认点前，须生成单份合并文本审阅包 `review-packs/EPxx-review.md`。按相对路径分节，嵌入本轮改动或新增的全部核心源码、测试和文档正文；超大生成文件可省略。`review-packs/` 已加入 Git 忽略规则，审阅包不得进入仓库或微信构建包。
- 如果某项验收不适用于当前文档任务，说明不适用；不为满足清单而虚构测试、文件或命令。
