# Side AI

<p align="center">
  <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a>
</p>

> **Gemini, ChatGPT, Claude, and DeepSeek — living side-by-side in a single Chromium side panel.**
> Use your own logged-in web sessions. Zero API keys. Zero backend servers. Zero build step.

![Side AI side-by-side preview](docs/screenshot.png)

*Side AI docked beside a webpage with its compact 42px bottom bar, one-click page context tools (`Page`, `Select`, `Shot`, `Full`), and automatic theme matching.*

---

## Why Side AI?

Tired of alt-tabbing between a doc you're reading and four different AI tabs, copy-pasting walls of text, and taking manual screenshots?

Side AI pins **Gemini**, **ChatGPT**, **Claude**, and **DeepSeek** right next to the page you're browsing—giving you clean, instant chats and one-click tools to attach the active webpage (Markdown, selection, screenshot, or full-page capture) whenever you want, without ever pressing Send behind your back.

## Highlights

- **4 AI Providers, 1 Sleek Dock**: Instantly switch between [Gemini](https://gemini.google.com), [ChatGPT](https://chatgpt.com), [Claude](https://claude.ai), and [DeepSeek](https://chat.deepseek.com) without leaving your current tab. Supports `ArrowLeft` / `ArrowRight` / `Home` / `End` keyboard cycling.
- **On-Demand Context Actions (No Unwanted Uploads)**: Switching AIs or clicking **`+`** opens a clean chat immediately—nothing is captured or uploaded until you click one of the dock tools:
  - **Page** — Extracts the active page's main content as clean structured Markdown (headings, fenced code blocks, lists, blockquotes) while stripping navbars, sidebars, footers, and popups—tailored for blogs, GitHub, X, Discourse forums (e.g. Linux.do), and general webpages, with automatic full-page fallback.
  - **Select** — Grabs your highlighted text (excluding password fields) and inserts it wrapped in a Markdown code fence.
  - **Shot** — Captures the visible viewport as a `.png` attachment.
  - **Full** — Scrolls top-to-bottom and stitches a full-page `.png` screenshot (supports both window scroll and inner scroll containers).
- **Fluid Panel Scaling**: Drag the browser's side-panel divider left or right—the embedded AI page smoothly scales to stay spacious and readable even in narrow sidebars, with zero extra clutter in the dock.
- **Auto-Matched Dark & Light Theme**: Detects the active AI page's real rendered theme (dark or light) and automatically syncs the bottom dock to blend right in—even if your OS and AI web app use opposite themes.
- **Smart Memory Management**: Keeps at most 2 active AI frames in memory at once and hibernates idle background providers—automatically restoring your exact conversation URL from session memory the moment you switch back.
- **Session & Draft Continuity**: Remembers your active provider, conversation URL (per tab with per-window fallback), and unsent composer draft in memory (`chrome.storage.session`) so closing and reopening the side panel (`⌘B` / `Ctrl+B`) or switching tabs picks up right where you left off—automatically wiped when tabs/windows close.
- **Pop Out Anytime**: Click **Open in tab** to jump straight into the active conversation in a full browser tab.

## Quick Install (Load Unpacked)

Side AI is 100% vanilla HTML/CSS/JS—no bundler, no `npm install`, no build step.

1. **Get the extension**:
   - **Download a release (recommended):** Grab `side-ai-v1.5.0.zip` from [GitHub Releases](https://github.com/Aur4r0/side-ai/releases/latest) and unzip it.
   - **Or clone from source:**
     ```sh
     git clone https://github.com/Aur4r0/side-ai.git
     ```
2. Open your Chromium extensions page:
   - Chrome / Chromium / Arc: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped `side-ai` folder.
5. Sign in to [gemini.google.com](https://gemini.google.com), [chatgpt.com](https://chatgpt.com), [claude.ai](https://claude.ai), and/or [chat.deepseek.com](https://chat.deepseek.com) in a normal browser tab if you aren't already signed in.
6. Press **`⌘B`** (macOS) or **`Ctrl+B`** (Windows / Linux) on any webpage to open Side AI!

> **Shortcut conflict?** If your browser already binds `⌘B` / `Ctrl+B` (e.g., bookmarks bar), reassign it at `chrome://extensions/shortcuts` (`edge://extensions/shortcuts` / `brave://extensions/shortcuts`).

## Privacy & Security

- **Zero telemetry, zero servers**: Everything runs 100% locally in your browser. No analytics, no tracking, no third-party proxy.
- **You stay in control of what's sent**: Side AI only extracts and attaches page Markdown/selection/screenshots when you explicitly click **Page**, **Select**, **Shot**, or **Full**. Nothing is ever captured or submitted automatically.
- **Minimal, extension-scoped framing rules**: To embed the four providers inside the side panel, `background.js` installs dynamic `declarativeNetRequest` rules scoped strictly to `resourceTypes: ["sub_frame"]`:
  - `gemini.google.com`: removes `X-Frame-Options` (`initiatorDomains: [chrome.runtime.id]`; preserves Gemini's CSP).
  - `chatgpt.com`: removes `X-Frame-Options` and replaces `Content-Security-Policy` with `frame-ancestors chrome-extension://<this-extension-id>` (`initiatorDomains: [chrome.runtime.id]`).
  - `claude.ai`: removes `X-Frame-Options` and replaces `Content-Security-Policy` with `frame-ancestors 'self' chrome-extension://<this-extension-id>` (`initiatorDomains: [chrome.runtime.id, "claude.ai"]` so Claude's in-frame self-reloads survive without allowing any third-party site to frame it).
  - `chat.deepseek.com`: replaces `Content-Security-Policy` (`frame-ancestors 'none'`) with `frame-ancestors chrome-extension://<this-extension-id>` (`initiatorDomains: [chrome.runtime.id]`).
  - Normal top-level tabs, login/OAuth domains, and all other websites are completely untouched.
- **Memory-only conversation URLs**: Per-tab conversation URLs live strictly in `chrome.storage.session` (never written to disk) and are deleted on tab close. Only your last-selected provider name (`gemini`, `chatgpt`, `claude`, or `deepseek`) is stored in `localStorage`.

## Browser Compatibility

Requires a Chromium-based browser with Manifest V3 and `chrome.sidePanel` (Chromium 114+):

| Browser | Status |
| :--- | :--- |
| Google Chrome | Supported |
| Brave | Supported |
| Microsoft Edge | Supported |
| Arc / Chromium | Supported |
| Firefox / Safari | Not supported (requires Chromium `sidePanel` & `declarativeNetRequest`) |

> **Note on restricted pages**: Browsers block extensions from scripting internal pages (`chrome://`, `edge://`, `brave://`, `about:`), extension web stores, and `file://` URLs (unless "Allow access to file URLs" is enabled). Side AI gracefully skips auto-attach on those pages.

## Credits & License

Forked from [Wake-C/side-ai](https://github.com/Wake-C/side-ai) and extended with Claude, DeepSeek, fluid panel scaling, and automatic theme syncing.

[MIT License](LICENSE)
