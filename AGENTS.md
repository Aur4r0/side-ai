# AGENTS.md

## Overview
Side AI is a zero-build Chromium Manifest V3 extension (vanilla HTML/CSS/JS, no bundler or npm dependencies).

## Structure
- `manifest.json` — MV3 manifest, permissions, shortcut (`_execute_action`), and content script registration.
- `background.js` — Service worker: sets `openPanelOnActionClick`, cleans up per-tab `chrome.storage.session` keys on tab close, and installs extension-scoped `declarativeNetRequest` rules from `rules.json`.
- `rules.json` — Target origins and headers for the dynamic framing rules.
- `sidepanel.html` / `sidepanel.js` — Side panel UI (42px bottom dock), provider switching, per-tab session continuity, and page/selection/screenshot capture.
- `provider-bridge.js` — Content script injected into `gemini.google.com` and `chatgpt.com` subframes owned by this extension to insert text, attach files, and track SPA route changes.

## Conventions & Invariants
- Keep the extension zero-build and dependency-free.
- Keep `declarativeNetRequest` rules strictly scoped to `initiatorDomains: [chrome.runtime.id]` and `resourceTypes: ["sub_frame"]`. Never weaken framing headers globally or on auth domains.
- Store conversation URLs only in `chrome.storage.session` (memory-only, cleaned on tab close); never persist conversation URLs to disk.
- Do not add telemetry, remote scripts, or third-party backends.
- Verify JS syntax (`node --check`) and JSON validity after edits; test provider DOM selectors live in a browser before changing them.
