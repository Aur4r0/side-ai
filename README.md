# Side AI

Gemini, ChatGPT, Claude, and DeepSeek in a single Chromium side panel—using your own web sessions, with zero API keys and zero third-party backend.

![Side AI side-by-side preview](docs/screenshot.png)

*Side AI beside a webpage, showing the 42px bottom dock (provider switcher, `Page`, `Select`, `Shot`, `Full`, `+`, and Open in tab) and attached page context. The assistant pane uses a sanitized preview UI.*

## Features

- **42px bottom dock**: Compact toolbar that stays out of the way and adapts to narrow panel widths, with automatic light and dark themes.
- **`Gemini | ChatGPT | Claude | DeepSeek` switcher**: Switch between [gemini.google.com](https://gemini.google.com), [chatgpt.com](https://chatgpt.com), [claude.ai](https://claude.ai), and [chat.deepseek.com](https://chat.deepseek.com) without leaving your current tab (supports `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard cycling).
- **Auto-attach on fresh chats**: Opening a new chat automatically attaches the active webpage as Markdown and a visible-tab PNG screenshot to the composer.
- **Manual context actions**:
  - **Page** — Extract the active page's full content as a `.md` file and attach it.
  - **Select** — Insert highlighted text from the active page (including inputs and iframes, excluding password fields) wrapped in a Markdown code fence.
  - **Shot** — Capture the visible tab as a `.png` file and attach it.
  - **Full** — Capture a full-page (top-to-bottom) stitched `.png` screenshot and attach it (supports both normal page scroll and inner scroll containers).
- **`+` New chat & Open in tab**: Start a fresh chat (with fresh page context) or pop the active conversation out into a full browser tab.
- **Per-tab continuity**: Remembers your active provider and conversation URL per tab in session memory (`chrome.storage.session`), cleared automatically when the tab closes.

## Install (Load Unpacked)

Side AI is a zero-build Manifest V3 extension.

1. Get the extension using either method:
   - **Download a release (recommended):** Grab the latest `side-ai-v*.zip` from [GitHub Releases](https://github.com/Wake-C/side-ai/releases/latest) and unzip it.
   - **Clone from source:**
     ```sh
     git clone https://github.com/Wake-C/side-ai.git
     ```
2. Open your browser's extensions page:
   - Chrome / Chromium / Arc: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `side-ai` folder.
5. Sign in to [gemini.google.com](https://gemini.google.com), [chatgpt.com](https://chatgpt.com), [claude.ai](https://claude.ai), and/or [chat.deepseek.com](https://chat.deepseek.com) in a normal browser tab if you are not already signed in.

### Keyboard Shortcut

The default toggle shortcut is **`⌘B`** (macOS) or **`Ctrl+B`** (Windows / Linux).

If your browser already uses `⌘B` / `Ctrl+B` (for example, to toggle the bookmarks bar), customize or reassign the shortcut at `chrome://extensions/shortcuts` (or `edge://extensions/shortcuts` / `brave://extensions/shortcuts`).

## Privacy & Security

- **Zero telemetry and zero third-party servers**: Side AI has no analytics, no tracking, and no intermediary backend. Everything runs locally in your browser.
- **What gets sent, and where**: When you open a fresh chat (or click **Page**, **Select**, **Shot**, or **Full**), Side AI extracts the active tab's text/selection and/or screenshot and attaches it directly to your own logged-in Gemini, ChatGPT, Claude, or DeepSeek web session. No message is sent automatically—files are attached to the composer before you press Send.
- **Extension-scoped framing rules**: To embed Gemini, ChatGPT, Claude, and DeepSeek inside the side panel, `background.js` installs four dynamic `declarativeNetRequest` rules scoped strictly to `initiatorDomains: [chrome.runtime.id]` and `resourceTypes: ["sub_frame"]`:
  - `gemini.google.com`: removes `X-Frame-Options` (preserves Gemini's `Content-Security-Policy`).
  - `chatgpt.com`: removes `X-Frame-Options` and replaces `Content-Security-Policy` with `frame-ancestors chrome-extension://<this-extension-id>`.
  - `claude.ai`: removes `X-Frame-Options` and replaces `Content-Security-Policy` with `frame-ancestors 'self' chrome-extension://<this-extension-id>`, scoped to `initiatorDomains: [chrome.runtime.id, "claude.ai"]` so Claude's in-frame self-reloads continue working without allowing third-party sites to frame it.
  - `chat.deepseek.com`: replaces `Content-Security-Policy` (`frame-ancestors 'none'`) with `frame-ancestors chrome-extension://<this-extension-id>`.
  Normal tabs, login domains, and other websites are unaffected.
- **In-memory tab state only**: Per-tab conversation URLs are stored in `chrome.storage.session` (never written to disk) and deleted when the tab closes. Only your last-selected provider name (`gemini`, `chatgpt`, `claude`, or `deepseek`) is saved in `localStorage`.

## Browser Compatibility

Side AI requires a Chromium-based browser with Manifest V3 and the `chrome.sidePanel` API (Chromium 114+):

- **Google Chrome** — Supported
- **Brave** — Supported
- **Microsoft Edge** — Supported
- **Arc / Chromium** — Supported (shortcut or side panel behavior may follow browser-specific sidebar settings)
- **Firefox / Safari** — Not supported (requires Chromium `chrome.sidePanel` and `declarativeNetRequest` APIs)

> **Note on restricted pages**: Browsers block extensions from scripting internal pages (`chrome://`, `edge://`, `brave://`, `about:`), extension stores, and `file://` URLs (unless "Allow access to file URLs" is enabled in extension settings). Side AI skips auto-attach on restricted pages and prompts you to switch to a web page on manual actions.

## License

[MIT](LICENSE)
