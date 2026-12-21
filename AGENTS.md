# AGENTS.md

## Overview
Side AI is a zero-build Chromium Manifest V3 extension (vanilla HTML/CSS/JS, no bundler or npm dependencies).

## Structure
- `manifest.json` — MV3 manifest, permissions, shortcut (`_execute_action`), and content script registration.
- `background.js` — Service worker: sets `openPanelOnActionClick`, cleans up per-tab `chrome.storage.session` keys for every provider in `PROVIDER_IDS` on tab close, and installs extension-scoped `declarativeNetRequest` rules from `rules.json`.
- `rules.json` — Target origins and `headers` lists (`x-frame-options` / `content-security-policy`) for the dynamic framing rules.
- `sidepanel.html` / `sidepanel.js` — Side panel UI (42px bottom dock), data-driven provider registry (`PROVIDER_DEFS`, supporting embedded iframes and `external: true` tab-fallback providers like Grok), keyboard-cycling switcher, per-tab session continuity, and page/selection/screenshot capture.
- `provider-bridge.js` — Content script injected into embedded provider subframes (`gemini.google.com`, `chatgpt.com`, `claude.ai`) owned by this extension to insert text, attach files, and track SPA route changes. Per-provider DOM selectors and home-route predicates are centralized in `PROVIDER_CONFIGS`.

## Conventions & Invariants
- Keep the extension zero-build and dependency-free.
- Keep `declarativeNetRequest` rules strictly scoped to `initiatorDomains: [chrome.runtime.id]` and `resourceTypes: ["sub_frame"]`. Never weaken framing headers globally or on auth domains.
- Keep embedded provider definitions in sync across `manifest.json` (`frame-src` and `content_scripts.matches`), `rules.json`, `background.js` (`PROVIDER_IDS`), `provider-bridge.js` (`PROVIDER_CONFIGS`), `sidepanel.html` (`frame-*` / `tab-*`), and `sidepanel.js` (`PROVIDER_DEFS`). Degraded external-tab providers (`external: true`, e.g. Grok) must not have `frame-src`, `content_scripts`, or `rules.json` entries.
- Store conversation URLs only in `chrome.storage.session` (memory-only, cleaned on tab close); never persist conversation URLs to disk.
- Do not add telemetry, remote scripts, or third-party backends.
- Verify JS syntax (`node --check`) and JSON validity after edits; test provider DOM selectors live in a browser before changing them.
