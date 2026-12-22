// Single source of truth for embedded AI provider metadata.
// Keep manifest.json (frame-src, content_scripts), rules.json, and
// provider-bridge.js (PROVIDER_CONFIGS) in sync when adding/removing providers.
export const PROVIDER_DEFS = [
  {
    name: "gemini",
    label: "Gemini",
    homeUrl: "https://gemini.google.com/app",
    origin: "https://gemini.google.com",
    conversationPath: /^\/(?:u\/\d+\/)?(app|gem)\/[\w-]+(?:\/[\w-]+)*\/?$/,
    iconSvg: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5C13.1 8.1 15.9 10.9 21.5 12C15.9 13.1 13.1 15.9 12 21.5C10.9 15.9 8.1 13.1 2.5 12C8.1 10.9 10.9 8.1 12 2.5Z"/></svg>`,
  },
  {
    name: "chatgpt",
    label: "ChatGPT",
    homeUrl: "https://chatgpt.com/",
    origin: "https://chatgpt.com",
    conversationPath: /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/,
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path id="knot" d="M8 14.31V7.55a5.5 5.5 0 0 1 10.77-1.57"/><use href="#knot" transform="rotate(60 12 12)"/><use href="#knot" transform="rotate(120 12 12)"/><use href="#knot" transform="rotate(180 12 12)"/><use href="#knot" transform="rotate(240 12 12)"/><use href="#knot" transform="rotate(300 12 12)"/></svg>`,
  },
  {
    name: "claude",
    label: "Claude",
    homeUrl: "https://claude.ai/new",
    origin: "https://claude.ai",
    conversationPath: /^\/(?:chat|project)\/[\w-]+(?:\/[\w-]+)*\/?$/,
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/><line x1="18.4" y1="5.6" x2="5.6" y2="18.4"/></svg>`,
  },
  {
    name: "deepseek",
    label: "DeepSeek",
    homeUrl: "https://chat.deepseek.com/",
    origin: "https://chat.deepseek.com",
    conversationPath: /^\/a\/chat\/s\/[\w-]+\/?$/,
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 14.5c2-4.5 5.5-7 10-7 3.8 0 6.5 2 7 5-.2 3.5-3.2 6-7.5 6-3.2 0-5.8-1.4-7-3.5"/><path d="M3.5 14.5c-.5-2-.2-3.8 1-5 1.2 1.2 1.5 2.5 1.5 4"/><circle cx="15.5" cy="11.5" r="1" fill="currentColor" stroke="none"/></svg>`,
  },
];

export const PROVIDER_IDS = PROVIDER_DEFS.map(def => def.name);
