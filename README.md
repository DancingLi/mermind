<p align="center">
  <img src="build/icon.png" width="96" height="96" alt="Mermind Logo" />
</p>

<h1 align="center">Mermind</h1>

<p align="center">
  <strong>跨平台可视化思维导图 & 流程图桌面端软件 · 100% 双向实时同步标准 Mermaid 代码</strong><br/>
  Cross-platform visual Mindmap & Flowchart studio powered by bidirectional Mermaid code.
</p>

<p align="center">
  <a href="https://github.com/DancingLi/mermind/releases"><img src="https://img.shields.io/github/v/release/DancingLi/mermind?style=flat-square&color=2563eb" alt="Release" /></a>
  <a href="https://github.com/DancingLi/mermind/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/DancingLi/mermind/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-10b981?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-64748b?style=flat-square" alt="Platforms" />
</p>

---

## 界面预览 / Screenshots

### 思维导图双向实时编辑（Mindmap Studio）
![Mermind Mindmap Studio](docs/screenshot-mindmap.png)

### 流程图可视化编辑与子图分组（Flowchart Studio）
![Mermind Flowchart Studio](docs/screenshot-flowchart.png)

### 极夜暗黑主题（Modern Dark Mode）
![Mermind Dark Mode](docs/screenshot-dark.png)

---

## 核心特性 / Features

- **代码 ⇄ 可视化双向实时驱动**：左侧内置 CodeMirror 6（Mermaid 语法高亮、行号、非阻塞容错提示），右侧提供流畅交互画布，任一侧修改即时同步，**源码始终保持 100% 标准 Mermaid 语法**，复制到 GitHub、Obsidian、Typora、Notion 均可直接渲染。
- **思维导图（`mindmap`）XMind 级键盘流**：
  - `Tab` 新增子节点并直接编辑、`Enter` 新增同级节点、`Shift + Tab` 节点升级、方向键快速穿梭、`Delete` 删除节点。
  - 支持拖拽节点更换父节点、点击折叠/展开分支、3 种布局模式切换（右向逻辑图 / 左右平衡导图 / 向下组织图）、7 种 Mermaid 原生节点形状。
- **流程图（`flowchart` / `graph`）交互建模**：
  - `Tab` 延伸下游节点、`Enter` 新增分支节点、拖拽手柄自由连线、编辑连线文字与 7 种连线样式（实线/虚线/粗线/双向箭头等）。
  - 支持 9 种流程图节点形状与 `subgraph` 分组容器、4 种流向切换（`TD`/`LR`/`BT`/`RL`）。
  - 默认自动分层布局；支持手动拖拽节点微调位置（仅对手动拖动节点写入标准 `%% @pos` 注释，不影响原生渲染），点击**「一键整理」**立即恢复自动布局并清理注释。
- **单节点自定义样式 + 多套精美主题**：内置简约浅色、极夜暗黑、商务海蓝、暖纸手账 4 套主题，并支持单节点/连线自定义填充色、边框色与文字色（自动写回标准 Mermaid `style` / `themeCSS` + `:::` 语法）。
- **全类型 Mermaid 兼容预览**：内置**「交互画布 / Mermaid 原生预览」**一键切换，贴入 `sequenceDiagram`、`classDiagram`、`stateDiagram`、`erDiagram`、`gantt` 等任意其他 Mermaid 代码均可实时预览并高清导出。
  - `xychart` 和 `xychart-beta` 按预览区大小显示。浅色画布默认使用对比度更高的柱线配色。图表代码中指定的主题和 `themeVariables.xyChart.plotColorPalette` 优先，原始代码保持不变。
- **完整显示节点文字**：工具栏「完整文字」开关（偏好自动记住）。关闭时过长文字以省略号收起保持画面紧凑；打开后思维导图、流程图、关系网络图、组织架构图、时序图与甘特图中的长文字自动换行、节点随之变大，甘特图任务条放不下的名称显示在条尾。
- **`Cmd/Ctrl + F` 关键词搜索**：画布左上角弹出搜索条，实时显示「当前 / 总数」，`Enter` / `Shift + Enter` 在匹配节点间跳转并自动选中、居中（折叠分支中的匹配会自动展开），`Esc` 关闭；光标在代码栏内时则打开源码查找替换面板。
- **关系网络图新节点默认椭圆**：`Tab`、`Enter`、工具栏、双击画布或拖线新建的节点默认为椭圆 `([ ])`，可在节点属性面板中改为圆形、圆角或矩形。
- **多标签文件管理 & 丰富导出**：
  - 原生读写 `.mmd` / `.mermaid` 文件（支持拖放打开、最近文件、多标签与本地草稿自动恢复），支持从 `.md` 文档提取 Mermaid 代码块导入。
  - 导出 **SVG 矢量图、高分 PNG（1x/2x/3x）、横版 A4 PDF、Markdown 大纲**，以及一键复制纯 Mermaid 或 Markdown 代码块。
- **中英双语 & 双平台桌面端**：默认简体中文，一键切换 English；提供 macOS（Apple Silicon & Intel）与 Windows 原生安装包。
- **DSH 会话与回复回填**。每张图可跟随、固定或新建会话。支持发送整图、选中分支、分支及祖先、上次发送后的变更，或请 DSH 扩展分支。可在德语历史面板预览回复、选择回填内容，并一步撤销。

---

## 快捷键一览 / Keyboard Shortcuts

| 快捷键 | 功能 |
| --- | --- |
| `Tab` | 思维导图：新增子节点 ｜ 流程图：延伸下游节点 |
| `Enter` | 思维导图：新增同级节点 ｜ 流程图：新增分支节点 |
| `Shift + Tab` | 思维导图：当前节点升级 |
| `双击节点` / `F2` | 原地编辑节点文字 |
| `Delete` / `Backspace` | 删除选中节点或连线 |
| `↑` `↓` `←` `→` | 思维导图节点间方向导航 |
| `Cmd/Ctrl + Z` / `Shift + Z` | 撤销 / 重做（代码与画布统一历史） |
| `Cmd/Ctrl + F` | 搜索画布节点（`Enter` 下一个 · `Shift + Enter` 上一个 · `Esc` 关闭）；在代码栏内则搜索源码 |
| `Cmd/Ctrl + \` | 展开 / 收起左侧 Mermaid 代码面板 |
| `Cmd/Ctrl + Shift + P` | 切换交互画布 / Mermaid 原生预览 |
| `Cmd/Ctrl + S` / `Shift + S` | 保存 / 另存为 `.mmd` 文件 |
| `Cmd/Ctrl + O` / `Shift + O` | 打开 `.mmd` 文件 / 从 Markdown 导入 |
| `Cmd/Ctrl + E` | 打开导出弹窗（SVG / PNG / PDF / Markdown） |
| `Cmd/Ctrl + 0` | 画布居中自适应缩放 |
| `Cmd/Ctrl + Shift + Enter` | 将整图和附件发到本图指定的 DSH 会话 |
| `Cmd/Ctrl + V`（剪贴板为图片时） | 添加为发送附件 |
| `Cmd/Ctrl + /` | 查看快捷键指南 |

---

## 下载与安装 / Installation

前往 [GitHub Releases](https://github.com/DancingLi/mermind/releases) 下载对应平台的安装包：

- **macOS (Apple Silicon M1/M2/M3/M4)**：`Mermind-<version>-mac-arm64.dmg`
- **macOS (Intel)**：`Mermind-<version>-mac-x64.dmg`
- **Windows (64-bit 安装版)**：`Mermind-<version>-win-x64-Setup.exe`
- **Windows (64-bit 免安装便携版)**：`Mermind-<version>-win-x64-Portable.exe`

Windows 安装版在启动后检查 GitHub 正式发布，自动下载并在退出时安装。便携版和 macOS 版可检查并下载新版，仍需手动替换或安装。跨电脑使用时，各设备先安装一次。

## DSH

Mermind 0.2.0 需要在同一台电脑上启用 [Mermind 桥接 0.4.0 或更高版本](https://github.com/DancingLi/dsh-mermind-bridge)。在 DSH 的「插件 → 添加插件」中使用以下地址。已有本地目录版的用户请先记下输出设置，在插件管理器移除旧版，再用此地址安装并启用。

```text
git+https://github.com/DancingLi/dsh-mermind-bridge.git#ec45cd2f1b4a7c6f631d575dd9f0dbe5915490e6
```

该地址固定到本次已测试的提交。桥接会定期检查正式版本，由支持 Git 更新的 DSH 宿主升级。本地目录和分支名安装不会自动跟随。原始令牌、绑定和历史只在本机保存，其他设备需要独立配置。

1. **选会话**。在 DSH 打开普通会话，点击 Mermind 工具栏的 **DSH ▾**。**DSH folgen** 跟随当前会话，**Aktuelle Sitzung anheften** 将其固定到这张图，**Neue Sitzung** 在 DSH 当前工作区创建并绑定新会话。
2. **选范围**。在 **Inhalt** 选择整图、选中分支、分支连同祖先、相对上次成功投递的源码变更或请求扩展分支。发送前核对 **Empfänger** 和 **Vorschau**。纸飞机和快捷键直接发送整图。选图、粘贴或拖入的图片会随消息一起发送。
3. **查进度**。点击底部 **DSH** 打开 **Sendeverlauf**。可查看实际接收会话、发送内容、回复和保存状态，并打开会话或输出文件。回执不确定时用 **Empfang prüfen**，原请求重试会复用标识。**Nur Speichern wiederholen** 只补写文件。明确取消或生成失败后可发起新请求。
4. **回填**。在可解析的思维导图中点击 **In Mindmap übernehmen**，可补充子节点、新建分支或插入为一个文本节点。勾选要保留的内容，展开 **Quelltext vergleichen** 核对源码，点击 **Auswahl übernehmen**。发送后改过导图时需重新确认目标。`Ctrl/Cmd + Z` 一步撤销。其他类型的图表仍可发送、查看和复制回复。

发送状态和历史界面固定为德语。文件名、会话名、原文和回复保留原语言。历史按文件路径或草稿标识存储在本机 IndexedDB，保留最近 30 条及未完成或待确认的记录，含源码快照和回复。令牌和图片数据不会写入历史。重启后需重新附加图片才能再次发送包含图片的内容。

### 首次打开安全提示说明（开源未签名构建）

由于本项目为开源发布，当前构建未接入付费 Apple Developer / Windows EV 代码签名证书，首次启动可能会出现系统安全提示：

- **macOS**：将 `Mermind.app` 拖入「应用程序」后，若提示“无法验证开发者”或“已损坏”，请在终端运行一次以下命令解除隔离属性后即可正常打开：
  ```bash
  xattr -cr /Applications/Mermind.app
  ```
- **Windows**：若 Microsoft Defender SmartScreen 弹出蓝色提示框，点击 **「更多信息 (More info)」** → **「仍要运行 (Run anyway)」** 即可完成安装。

---

## 本地开发与构建 / Development

需要 Node.js 20+：

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/DancingLi/mermind.git
cd mermind
npm install

# 2. 启动桌面端开发模式（Vite 热更新 + Electron）
npm run dev

# 3. 运行单元测试与类型检查
npm run typecheck
npm test

# 4. 构建后在 Electron 中检查 XY 图，DSH 发送、德语历史与回填，以及工具栏布局
npm run build
npm run test:xychart
npm run test:dsh
npm run test:toolbar

# 5. 打包生产安装包
npm run dist:mac    # macOS arm64 & x64 .dmg
npm run dist:win    # Windows x64 NSIS Setup & Portable .exe
```

---

## 开源协议 / License

本项目基于 [MIT License](LICENSE) 开源。
