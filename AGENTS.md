# AGENTS.md

## Overview
Side AI is a zero-build Chromium Manifest V3 extension (vanilla HTML/CSS/JS, no bundler or npm dependencies).

## Structure
- `manifest.json` — MV3 manifest, permissions, shortcut (`_execute_action`), ES-module service worker, and content script registration.
- `providers.js` — Single source of truth for provider metadata (`PROVIDER_DEFS`, `PROVIDER_IDS`: labels, home URLs, origins, conversation regexes, and dock icons), shared by `background.js` and `sidepanel.js`.
- `capture.js` — Standalone page-context capture module (Markdown extraction, selection reading, visible and stitched full-page PNG screenshots).
- `background.js` — ES-module service worker: sets `openPanelOnActionClick`, cleans up per-tab `chrome.storage.session` keys for `PROVIDER_IDS` on tab close, and installs extension-scoped `declarativeNetRequest` rules from `rules.json`.
- `rules.json` — Target origins and `headers` lists (`x-frame-options` / `content-security-policy`, plus optional `allowSelfInitiator`) for the dynamic framing rules.
- `sidepanel.html` / `sidepanel.js` — Side panel UI (42px bottom dock), dynamic provider mounting from `providers.js`, LRU iframe hibernation (`MAX_LIVE_FRAMES = 2`), fluid `ResizeObserver` iframe scaling, automatic dark/light theme sync, load-failure recovery bar, keyboard-cycling switcher, and per-tab session continuity.
- `provider-bridge.js` — Content script injected into `gemini.google.com`, `chatgpt.com`, `claude.ai`, and `chat.deepseek.com` subframes owned by this extension to insert text, attach files (`MutationObserver`-confirmed), detect rendered theme, and track SPA route changes. Per-provider DOM selectors and home-route predicates are centralized in `PROVIDER_CONFIGS`.

## Conventions & Invariants
- Keep the extension zero-build and dependency-free (native ES modules only).
- Keep `declarativeNetRequest` rules strictly scoped to `resourceTypes: ["sub_frame"]` and `initiatorDomains: [chrome.runtime.id]` (with `"claude.ai"` additionally allowed only on the `claude.ai` rule so in-frame self-reloads do not get blocked, while still restricting `frame-ancestors` to `'self'` and this extension origin). Never weaken framing headers globally or on auth domains.
- Keep provider definitions in sync across `manifest.json` (`frame-src` and `content_scripts.matches`), `rules.json`, `providers.js`, and `provider-bridge.js` (`PROVIDER_CONFIGS`).
- Store conversation URLs only in `chrome.storage.session` (memory-only, cleaned on tab close); never persist conversation URLs to disk.
- Do not add telemetry, remote scripts, or third-party backends.
- Verify JS syntax (`node --check`) and JSON validity after edits; test provider DOM selectors live in a browser before changing them.
