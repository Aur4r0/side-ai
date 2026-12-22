# Side AI

<p align="center">
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

> **把 Gemini、ChatGPT、Claude、DeepSeek 四大 AI 全部装进一个浏览器侧边栏。**
> 直接复用你自己的网页登录态——零 API Key、零中转服务器、零构建依赖，解压即用。

![Side AI 侧边栏预览](docs/screenshot.png)

*Side AI 停靠在网页右侧：42px 极简底部栏、一键网页上下文工具（`Page` / `Select` / `Shot` / `Full`），以及自动跟随 AI 页面的明暗主题。*

---

## 为什么用 Side AI？

看长文、读文档、查报错时，总要在当前网页和好几个 AI 标签页之间来回切、手动复制粘贴、再截图上传？

Side AI 直接把 **Gemini**、**ChatGPT**、**Claude**、**DeepSeek** 钉在当前网页旁边——切换 AI 或新建对话秒开纯净页面，需要引用当前网页时再一键把 Markdown、划选文本、可见截图或整页长图挂进输入框，绝不替你偷偷抓取或发送。

## 核心亮点

- **四大 AI，一键丝滑切换**：在 [Gemini](https://gemini.google.com)、[ChatGPT](https://chatgpt.com)、[Claude](https://claude.ai)、[DeepSeek](https://chat.deepseek.com) 之间秒切，不用离开正在浏览的网页；支持方向键（`←` / `→` / `Home` / `End`）循环切换。
- **按需抓取上下文，零打扰**：切换 AI 或点击 **`+`** 只开干净对话，不自动抓网页也不乱传文件；需要时点击底部四个一键工具即可：
  - **Page（智能正文 Markdown）** — 自动识别网页主内容区并过滤导航栏、侧边栏、页脚、推荐阅读和弹窗，输出带标题、代码块、列表、引用的规范 `.md` 附件（针对博客、GitHub、X、Linux.do 论坛及一般网页优化，正文过短时自动回退全页提取）。
  - **Select（划选文本）** — 把你在网页里高亮选中的片段（自动跳过密码框）用 Markdown 代码块包好直接插入输入框。
  - **Shot（当前屏截图）** — 截取当前可见视口 `.png` 并挂进输入框。
  - **Full（整页长截图）** — 自动从头滚到底逐屏拼接完整长图 `.png` 并挂进输入框（支持普通页面滚动与内部滚动容器）。
- **拖拽侧边栏，页面自动流式缩放**：左右拖动浏览器侧边栏分隔条时，AI 对话页面自动平滑调整缩放比例——即使拖到很窄的侧边栏，排版依然舒展不拥挤，底部栏也保持极简零冗余。
- **底部栏主题自动融合**：实时感知当前 AI 页面实际渲染的深色/浅色主题并同步底部栏配色，哪怕你的系统和 AI 网页开了相反的明暗模式，看起来也浑然一体。
- **智能后台休眠省内存**：最多同时保留 2 个活跃 AI 页面常驻内存，其余后台页面自动休眠释放内存；切回时自动按内存里的会话链接秒恢复原对话。
- **会话与未发草稿记忆**：在内存（`chrome.storage.session`）中记住当前 AI、会话链接（按标签页优先 + 同窗口最近会话兜底）以及输入框未发送草稿——用 `⌘B` / `Ctrl+B` 收起再打开侧边栏或切换网页标签，都能无缝回到刚才的对话与草稿；关闭标签/窗口自动清理，绝不落盘。
- **随时一键弹出完整标签页**：点右下角 **Open in tab** 即可在新标签页里继续当前对话。

## 1 分钟安装（加载已解压扩展）

Side AI 是纯原生 HTML/CSS/JS，零构建、零 npm 依赖：

1. **获取扩展文件**：
   - **直接下载 Release（推荐）：** 前往 [GitHub Releases](https://github.com/Aur4r0/side-ai/releases/latest) 下载 `side-ai-v1.5.0.zip` 并解压。
   - **或者克隆源码：**
     ```sh
     git clone https://github.com/Aur4r0/side-ai.git
     ```
2. 打开浏览器的扩展管理页：
   - Chrome / Chromium / Arc：`chrome://extensions`
   - Brave：`brave://extensions`
   - Edge：`edge://extensions`
3. 打开右上角 **开发者模式（Developer mode）**。
4. 点击 **加载已解压的扩展程序（Load unpacked）**，选中解压后的 `side-ai` 文件夹。
5. 在普通标签页里提前登录你要用的账号：[gemini.google.com](https://gemini.google.com)、[chatgpt.com](https://chatgpt.com)、[claude.ai](https://claude.ai)、[chat.deepseek.com](https://chat.deepseek.com)。
6. 在任意网页按 **`⌘B`**（macOS）或 **`Ctrl+B`**（Windows / Linux）即可唤出 Side AI！

> **快捷键冲突？** 如果 `⌘B` / `Ctrl+B` 已被浏览器书签栏占用，可以在 `chrome://extensions/shortcuts`（Edge / Brave 同理）里自由改键。

## 隐私与安全

- **零遥测、零第三方后端**：全部逻辑运行在本地浏览器里，没有任何统计、埋点或中转服务。
- **绝不自动抓取或发送**：只有当你主动点击 **Page / Select / Shot / Full** 时，扩展才会提取当前网页内容并挂到你自己已登录的 AI 输入框里，按不按发送完全由你决定。
- **最小权限的扩展级嵌入规则**：为了让四个 AI 能在侧边栏内嵌，`background.js` 仅对 `resourceTypes: ["sub_frame"]` 安装了四条动态 `declarativeNetRequest` 规则：
  - `gemini.google.com`：仅移除 `X-Frame-Options`（`initiatorDomains: [chrome.runtime.id]`，保留原 CSP）。
  - `chatgpt.com`：移除 `X-Frame-Options`，并将 `Content-Security-Policy` 替换为 `frame-ancestors chrome-extension://<本扩展ID>`（`initiatorDomains: [chrome.runtime.id]`）。
  - `claude.ai`：移除 `X-Frame-Options`，并将 `Content-Security-Policy` 替换为 `frame-ancestors 'self' chrome-extension://<本扩展ID>`（`initiatorDomains: [chrome.runtime.id, "claude.ai"]`，解决 Claude 在 iframe 内自刷新被拦问题，同时彻底禁止任何第三方网站嵌入）。
  - `chat.deepseek.com`：将 `Content-Security-Policy`（`frame-ancestors 'none'`）替换为 `frame-ancestors chrome-extension://<本扩展ID>`（`initiatorDomains: [chrome.runtime.id]`）。
  - 普通标签页、各类登录/OAuth 域名以及其他任何网站均完全不受影响。
- **会话链接仅存内存**：每个标签页的对话 URL 只放在 `chrome.storage.session` 内存中（绝不落盘），标签页关闭即销毁；`localStorage` 仅记住上次选中的 AI 名称（`gemini` / `chatgpt` / `claude` / `deepseek`）。

## 浏览器兼容性

支持所有基于 Chromium 114+ 且提供 Manifest V3 与 `chrome.sidePanel` API 的浏览器：

| 浏览器 | 支持情况 |
| :--- | :--- |
| Google Chrome | 支持 |
| Brave | 支持 |
| Microsoft Edge | 支持 |
| Arc / Chromium | 支持 |
| Firefox / Safari | 暂不支持（依赖 Chromium `sidePanel` 与 `declarativeNetRequest`） |

> **关于受限页面**：浏览器禁止扩展向内置页面（`chrome://`、`edge://`、`brave://`、`about:`）、扩展商店以及未开启权限的 `file://` 页面注入脚本。遇到这些页面时，Side AI 会自动跳过上下文提取。

## 致谢与许可

基于 [Wake-C/side-ai](https://github.com/Wake-C/side-ai) 二次开发，新增 Claude 与 DeepSeek 支持、侧边栏流式缩放、底部栏主题自动同步等功能。

[MIT License](LICENSE)
