# copilot-zh

GitHub Copilot 桌面版（Windows）的非官方简体中文运行时汉化。

不修改官方安装目录、不替换 `github.exe`、不破坏官方签名。通过 WebView2 DevTools Protocol 在运行时注入翻译脚本，并提供 NSIS 安装包把「官方最新版 + 汉化运行时 + 快捷方式」串起来。

当前适配上游 **GitHub Copilot 1.8.0**（2026-12-16）。词典包含 1165 条精确文本、30 条整句正则、184 条 aria 与 24 条 placeholder 规则。

> 非官方项目，与 GitHub, Inc. 无关。官方桌面端是闭源软件；本仓库只包含汉化运行时，不包含、也不再分发官方程序本体。

上游官方仓库（发布页、changelog 和文档，不含桌面端源码）：<https://github.com/github/app>

## 特性

- 运行时 DOM 翻译：精确文本、正则、placeholder/aria/title 属性；
- `MutationObserver` 在 React 绘制前同步应用，页面切换不先闪英文；
- 覆盖主界面、设置、仓库/文件夹设置、右键菜单、命令面板、右侧标签栏、空状态，以及 1.6–1.8 新增的入门清单、减少动态效果、Browser Use、MCP Apps、Connector 详情、Library 分组和年度回顾等文案；
- 跳过代码块、终端、编辑器、聊天正文、Markdown 和输入框里的用户内容；
- 持久 CDP 连接，页面刷新/SPA 切换后继续生效；
- 安装器多源下载官方最新版，低于 3 MB/s 自动换源，并校验 GitHub 签名。

## 安装

从 [Releases](../../releases) 下载 `copilot-zh-setup-*.exe`。

安装器会：

1. 下载官方 GitHub Copilot 最新版（官方源 → `gh-proxy.org` → `ghproxy.xyz`，带 3 MB/s 速度阈值和签名校验）；
2. 静默安装官方程序；
3. 部署汉化运行时和内置 Node 到 `%LOCALAPPDATA%\Programs\CopilotZh`；
4. 创建开始菜单快捷方式 `Copilot`；
5. 启动中文界面。

从 0.3.1 起安装到 `%LOCALAPPDATA%\Programs\CopilotZh`；安装时会自动清理旧版的 `%LOCALAPPDATA%\CopilotZh` 运行时。

安装前请先从系统托盘完全退出 Copilot。安装器检测到 `github.exe` 正在运行会中止，不会强制关闭你的进程。

卸载：Windows「设置 → 应用」里的 `GitHub Copilot 中文版`，或安装目录下的 `uninstall.exe`。卸载只移除汉化运行时，不卸载官方 Copilot。

## 本地开发

要求：Windows + Node.js 24（直接运行 TypeScript，无需构建）。发布安装包里的启动器使用 Rust GNU 工具链（`stable-x86_64-pc-windows-gnu`）编译。

```powershell
node src/launcher.ts
# 或
npm start
```

启动器会找到 `%LOCALAPPDATA%\Programs\GitHub Copilot\github.exe`，选一个回环随机端口，启动 Copilot 并等待 `http://tauri.localhost` 页面，然后注入翻译脚本。

再次启动前请先从托盘退出已有的 Copilot。

## 构建安装包

要求：Node.js 24、NSIS 3.13（`makensis.exe`）、Rust GNU 工具链（`stable-x86_64-pc-windows-gnu`）、PowerShell 7（构建脚本含中文，Windows PowerShell 5.1 可能按 ANSI 读取而报错）。

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/build-release.ps1
```

产物在 `dist/release/`：

- `copilot-zh-setup-<version>.exe`：NSIS 安装包，上传到 GitHub Release；
- `copilot-zh-setup-<version>.exe.sha256`：安装包 SHA-256 sidecar。

源码压缩包不需要单独上传；GitHub Release 会自动附带当前 tag 的 source zip/tar.gz。

## 目录

```text
src/
  launcher.ts          启动官方应用、设置调试端口、等待 CDP
  injector.ts          CDP 注入、心跳、审计
  cdp.ts               极简 CDP 客户端
  page/translator.ts   注入到页面的翻译脚本
dict/
  zh-CN.json           词典、正则、属性与跳过规则
installer/
  setup.nsi            NSIS 安装器
  download-official.ps1 多源下载与签名校验
  config.json          官方源和镜像列表
launcher/
  src/main.rs          Rust 隐藏启动器（无控制台，启动内置 Node）
scripts/
  build-release.ps1    构建 Rust 启动器与 NSIS 安装包
```

## 词典

`dict/zh-CN.json` 主要字段：

```json
{
  "texts": { "Settings": "设置" },
  "patterns": [{ "pattern": "^(\\d+)% used$", "replacement": "$1% 已使用" }],
  "attrs": { "placeholder": { "Search...": "搜索…" } },
  "skipSelectors": ["pre", "code", "textarea"]
}
```

只做精确匹配和整句正则，不做子串替换。品牌名、命令、路径、模型 ID、主题名、插件名和 AI 生成内容保留原文。

## 隐私

- 汉化脚本只在本机运行，调试端口只绑定 `127.0.0.1`；
- 不读取、不上传 Copilot 的会话、prompt、工作区内容或任何模型凭据；
- 仓库和安装包不包含本机路径、用户名、会话名、API Key 或模型端点；
- 安装器只下载官方安装包，下载后校验 `GitHub, Inc.` 签名。

## 已知限制

- 官方桌面端闭源且没有 i18n 框架，界面文案硬编码在压缩后的 JS chunk 中；新版本可能新增文案，需要补词典；
- 极少数懒加载菜单/动态空状态可能仍有英文；
- 托盘右键菜单由 Tauri/Windows 原生绘制，不在 WebView DOM 中，运行时注入无法翻译；
- 不做子串替换，避免误翻译代码和用户内容。

## License

[MITNC-1.0](LICENSE)（MIT + NO CLAUDE License 1.0，`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）。

本项目采用 MITNC-1.0：对普通个人与组织保留 MIT 式使用、修改和分发权利，但排除 Anthropic（含其关联方、代表及为其利益运行的模型与系统）使用本项目内容。该许可证属于 source-available 许可证，不属于 OSI 定义的开源许可证；GitHub 会将其显示为 Other。
