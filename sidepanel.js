import { PROVIDER_DEFS, PROVIDER_IDS } from "./providers.js";
import {
  getActiveTab,
  checkTab,
  pageFile,
  screenshotFile,
  fullScreenshotFile,
  selectionText,
} from "./capture.js";

const STORAGE_KEY = "side_ai_active_provider";
const MAX_LIVE_FRAMES = 2;
const FRAME_TARGET_WIDTH = 520;
const FRAME_MIN_SCALE = 0.78;

const stageEl = document.getElementById("stage");
const switcherEl = document.getElementById("switcher");
const skeletonEl = document.getElementById("skeleton");
const recoveryEl = document.getElementById("recovery");
const recoveryMsgEl = document.getElementById("recovery-msg");
const btnRecoveryRetry = document.getElementById("btn-recovery-retry");
const btnRecoveryOpen = document.getElementById("btn-recovery-open");
const toastEl = document.getElementById("toast");
const btnPage = document.getElementById("btn-page");
const btnSelection = document.getElementById("btn-selection");
const btnScreenshot = document.getElementById("btn-screenshot");
const btnFullScreenshot = document.getElementById("btn-full-screenshot");
const btnNew = document.getElementById("btn-new");
const btnOpen = document.getElementById("btn-open");

const pending = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeProvider;
let toastTimer;
let activation = 0;

function createFrameElement(def) {
  const frame = document.createElement("iframe");
  frame.id = `frame-${def.name}`;
  frame.className = "provider-frame";
  frame.dataset.provider = def.name;
  frame.dataset.src = def.homeUrl;
  frame.title = def.label;
  frame.allow = "clipboard-read; clipboard-write; microphone";
  return frame;
}

function createTabElement(def, index) {
  const tab = document.createElement("button");
  tab.id = `tab-${def.name}`;
  tab.className = "seg-btn";
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", String(index === 0));
  tab.setAttribute("aria-label", def.label);
  tab.setAttribute("aria-controls", `frame-${def.name}`);
  tab.dataset.provider = def.name;
  tab.title = `Switch to ${def.label}`;
  tab.innerHTML = `${def.iconSvg}<span class="seg-lbl">${def.label}</span>`;
  return tab;
}

const PROVIDERS = Object.fromEntries(PROVIDER_DEFS.map((def, index) => {
  const frame = createFrameElement(def);
  const tab = createTabElement(def, index);
  stageEl.appendChild(frame);
  switcherEl.appendChild(tab);
  return [def.name, {
    ...def,
    frame,
    tab,
    lastUsedAt: 0,
    unready: false,
  }];
}));

function conversationUrl(cfg, value) {
  if (typeof value !== "string" || !value.startsWith(`${cfg.origin}/`)) return null;
  const path = new URL(value).pathname;
  return cfg.conversationPath.test(path) ? cfg.origin + path : null;
}

function showToast(message, error = false) {
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.classList.toggle("is-error", error);
  toastEl.classList.add("is-visible");
  toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), error ? 3200 : 2200);
}

function render() {
  const cfg = PROVIDERS[activeProvider];
  if (!cfg) return;
  if (cfg.theme) document.documentElement.dataset.theme = cfg.theme;
  else delete document.documentElement.dataset.theme;
  skeletonEl.classList.toggle("is-hidden", !cfg.loading);
  recoveryMsgEl.textContent = `${cfg.label} didn't respond`;
  recoveryEl.classList.toggle("is-visible", !cfg.loading && !!cfg.unready);
  for (const button of [btnPage, btnSelection, btnScreenshot, btnFullScreenshot]) {
    button.disabled = !!cfg.busy;
    button.classList.toggle("is-busy", cfg.busy === button);
  }
}

function cancelPending(frame) {
  for (const request of pending.values()) {
    if (request.frame === frame) request.finish({ error: "Chat changed — try again" });
  }
}

function reveal(cfg, allowUnready = false) {
  clearTimeout(cfg.timer);
  clearTimeout(cfg.unreadyTimer);
  cfg.loading = false;
  if (cfg.ready) cfg.unready = false;
  else if (allowUnready) cfg.unready = true;
  render();
}

// Keep at most MAX_LIVE_FRAMES SPAs mounted simultaneously to cap memory usage.
// Hibernated providers restore their conversation URL from chrome.storage.session.
function hibernateIdleFrames() {
  const live = Object.values(PROVIDERS)
    .filter(p => p.frame.hasAttribute("src"))
    .sort((a, b) => a.lastUsedAt - b.lastUsedAt);
  while (live.length > MAX_LIVE_FRAMES) {
    const candidate = live.find(p => p.name !== activeProvider && !p.busy);
    if (!candidate) break;
    live.splice(live.indexOf(candidate), 1);
    clearTimeout(candidate.timer);
    clearTimeout(candidate.unreadyTimer);
    cancelPending(candidate.frame);
    const blank = createFrameElement(candidate);
    candidate.frame.replaceWith(blank);
    candidate.frame = blank;
    candidate.ready = false;
    candidate.loading = false;
    candidate.unready = false;
  }
}

window.addEventListener("message", ({ origin, source, data }) => {
  const cfg = Object.values(PROVIDERS).find(p => p.origin === origin && p.frame.contentWindow === source);
  if (!cfg) return;
  if (data?.type === "SIDE_AI_READY") {
    cfg.ready = true;
    cfg.unready = false;
    reveal(cfg);
  } else if (data?.type === "SIDE_AI_THEME" && (data.theme === "dark" || data.theme === "light")) {
    cfg.theme = data.theme;
    if (cfg.name === activeProvider) render();
  } else if (data?.type === "SIDE_AI_DRAFT" && cfg.windowId != null && typeof data.text === "string") {
    const draftKey = `draft:${cfg.windowId}:${cfg.name}`;
    if (data.text) chrome.storage.session.set({ [draftKey]: data.text });
    else chrome.storage.session.remove(draftKey);
  } else if (data?.type === "SIDE_AI_URL_CHANGED" && (cfg.owner != null || cfg.windowId != null)) {
    const tabKey = cfg.owner != null ? `${cfg.owner}:${cfg.name}` : null;
    const winKey = cfg.windowId != null ? `win:${cfg.windowId}:${cfg.name}` : null;
    const url = conversationUrl(cfg, data.url);
    const isHomeUrl = data.url === cfg.homeUrl || data.url === `${cfg.homeUrl}/` || data.url === `${cfg.origin}/` ||
      (cfg.name === "gemini" && /^https:\/\/gemini\.google\.com\/u\/\d+\/app\/?$/.test(data.url));
    if (url) {
      const updates = {};
      if (tabKey) updates[tabKey] = url;
      if (winKey) updates[winKey] = url;
      chrome.storage.session.set(updates);
    } else if (isHomeUrl) {
      const removals = [tabKey, winKey].filter(Boolean);
      if (removals.length) chrome.storage.session.remove(removals);
    }
  } else if (data?.type === "SIDE_AI_LEAVING") {
    cfg.ready = false;
    cancelPending(cfg.frame);
  } else if (data?.type === "SIDE_AI_RESULT") {
    const request = pending.get(data.requestId);
    if (request?.frame === cfg.frame) request.finish(data);
  }
});

function send(cfg, payload, timeout = 5500) {
  const { frame } = cfg;
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const finish = response => {
      clearTimeout(timer);
      pending.delete(requestId);
      if (response.ok) resolve(response);
      else reject(new Error(response.error || `Check ${cfg.label} and try again`));
    };
    const timer = setTimeout(() => finish({}), timeout);
    pending.set(requestId, { frame, finish });
    try {
      frame.contentWindow.postMessage({ type: "SIDE_AI_CMD", requestId, ...payload }, cfg.origin);
    } catch {
      finish({});
    }
  });
}

async function waitForComposer(cfg, frame, needsFiles) {
  const deadline = Date.now() + 8500;
  let delay = 100;
  while (cfg.frame === frame && Date.now() < deadline) {
    if (cfg.ready) {
      const state = await send(cfg, { action: "ping", file: needsFiles }, 800).catch(() => null);
      if (state?.ready && cfg.frame === frame) return state;
    }
    await wait(delay);
    delay = Math.min(delay * 2, 600);
  }
  throw new Error(`${cfg.label} not ready — check sign-in or retry`);
}

async function restoreDraftIfSaved(cfg, frame, draft) {
  if (!draft) return;
  try {
    await waitForComposer(cfg, frame, false);
    if (cfg.frame !== frame) return;
    await send(cfg, { action: "restore-draft", text: draft });
  } catch {}
}

function startChat(cfg, tab, resumeUrl, savedDraft) {
  // The element itself is the generation. An SPA's URL is not its iframe.src.
  // Only opening a provider or pressing + creates a generation, never load.
  const previous = cfg.frame;
  cancelPending(previous);
  clearTimeout(cfg.timer);
  clearTimeout(cfg.unreadyTimer);
  const frame = previous.cloneNode(false);
  cfg.frame = frame;
  cfg.owner = tab?.id;
  cfg.windowId = tab?.windowId;
  cfg.ready = false;
  cfg.loading = true;
  cfg.unready = false;
  cfg.busy = false;
  const loaded = () => {
    if (cfg.frame !== frame) return;
    if (!cfg.ready) {
      cancelPending(frame);
      reveal(cfg, false);
      // Grace period for provider-bridge.js (document_idle) to post SIDE_AI_READY
      // so the recovery bar never flashes during normal page loads.
      cfg.unreadyTimer = setTimeout(() => {
        if (cfg.frame === frame && !cfg.ready) reveal(cfg, true);
      }, 1200);
    } else {
      reveal(cfg, false);
    }
  };
  const failed = () => {
    if (cfg.frame !== frame) return;
    if (!cfg.ready) cancelPending(frame);
    reveal(cfg, true);
  };
  frame.addEventListener("load", loaded);
  frame.addEventListener("error", failed);
  cfg.timer = setTimeout(failed, 8500);
  frame.src = resumeUrl || cfg.homeUrl;
  previous.replaceWith(frame);
  hibernateIdleFrames();
  render();
  if (savedDraft) restoreDraftIfSaved(cfg, frame, savedDraft);
}

// Restore per-tab conversation first, falling back to the window's most recent
// conversation for that provider so closing/reopening the side panel (Cmd+B /
// Ctrl+B) or switching tabs keeps your ongoing chat instead of resetting it.
async function setActiveProvider(name, persist = true, fresh = false) {
  const epoch = ++activation;
  let tab;
  let state = {};
  if (!name || fresh || !PROVIDERS[name]?.frame.hasAttribute("src")) {
    if (location.protocol !== "chrome-extension:") return;
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      const keys = [
        `${tab.id}:active`,
        `win:${tab.windowId}:active`,
        ...PROVIDER_IDS.flatMap(id => [`${tab.id}:${id}`, `win:${tab.windowId}:${id}`, `draft:${tab.windowId}:${id}`]),
      ];
      state = await chrome.storage.session.get(keys);
    }
    if (epoch !== activation) return;
  }
  if (!name) {
    name = state[`${tab?.id}:active`] || state[`win:${tab?.windowId}:active`];
    try { name ||= localStorage.getItem(STORAGE_KEY); } catch {}
  }
  activeProvider = Object.hasOwn(PROVIDERS, name) ? name : PROVIDER_IDS[0];
  PROVIDERS[activeProvider].lastUsedAt = Date.now();
  toastEl.classList.remove("is-visible");
  for (const cfg of Object.values(PROVIDERS)) {
    const selected = cfg.name === activeProvider;
    cfg.tab.setAttribute("aria-selected", String(selected));
    cfg.tab.tabIndex = selected ? 0 : -1;
    cfg.frame.classList.toggle("is-active", selected);
    if (selected && (fresh || !cfg.frame.hasAttribute("src"))) {
      const tabKey = `${tab?.id}:${cfg.name}`;
      const winKey = `win:${tab?.windowId}:${cfg.name}`;
      const draftKey = `draft:${tab?.windowId}:${cfg.name}`;
      if (fresh && tab) chrome.storage.session.remove([tabKey, winKey, draftKey]);
      const resumeUrl = fresh ? null : (conversationUrl(cfg, state[tabKey]) || conversationUrl(cfg, state[winKey]));
      const savedDraft = fresh ? "" : (state[draftKey] || "");
      startChat(cfg, tab, resumeUrl, savedDraft);
    }
  }
  const activeCfg = PROVIDERS[activeProvider];
  const activeUpdates = {};
  if (activeCfg.owner != null) activeUpdates[`${activeCfg.owner}:active`] = activeProvider;
  if (activeCfg.windowId != null) activeUpdates[`win:${activeCfg.windowId}:active`] = activeProvider;
  if (Object.keys(activeUpdates).length) chrome.storage.session.set(activeUpdates);
  render();
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, activeProvider); } catch {}
  }
}

async function runAction(cfg, button) {
  const { frame } = cfg;
  const current = () => cfg.frame === frame && activeProvider === cfg.name;
  cfg.busy = button;
  render();
  try {
    const tab = await getActiveTab();
    await waitForComposer(cfg, frame, button !== btnSelection);
    if (!current()) return;
    if (button === btnSelection) {
      const text = await selectionText(tab);
      await checkTab(tab);
      if (!current()) return;
      await send(cfg, { action: "insert-text", text });
      if (current()) showToast("Selection inserted");
      return;
    }
    const actions = [
      [btnPage, pageFile, "page"],
      [btnScreenshot, screenshotFile, "screenshot"],
      [btnFullScreenshot, t => fullScreenshotFile(t, showToast), "full screenshot"],
    ];
    const match = actions.find(([control]) => control === button);
    if (!match) return;
    const [, makeFile, label] = match;
    await checkTab(tab);
    const file = await makeFile(tab);
    await checkTab(tab);
    if (!current() || !cfg.ready) return;
    await send(cfg, { action: "attach-file", file });
    if (current()) showToast(`Attached ${label}`);
  } catch (error) {
    if (current()) showToast(error.message, true);
  } finally {
    if (cfg.frame === frame) cfg.busy = false;
    render();
  }
}

async function openActiveInTab() {
  const cfg = PROVIDERS[activeProvider];
  let url = cfg.homeUrl;
  try {
    const result = await send(cfg, { action: "get-url" }, 1500);
    const candidate = new URL(result.url);
    if (candidate.origin === cfg.origin && !candidate.username && !candidate.password) url = candidate.href;
  } catch {}
  await chrome.tabs.create({ url });
}

for (const cfg of Object.values(PROVIDERS)) {
  cfg.tab.addEventListener("click", () => setActiveProvider(cfg.name));
}
switcherEl.addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const idx = PROVIDER_IDS.indexOf(activeProvider);
  let next;
  if (event.key === "Home") next = PROVIDER_IDS[0];
  else if (event.key === "End") next = PROVIDER_IDS[PROVIDER_IDS.length - 1];
  else if (event.key === "ArrowRight") next = PROVIDER_IDS[(idx + 1) % PROVIDER_IDS.length];
  else next = PROVIDER_IDS[(idx - 1 + PROVIDER_IDS.length) % PROVIDER_IDS.length];
  setActiveProvider(next);
  PROVIDERS[next].tab.focus();
});
for (const button of [btnPage, btnSelection, btnScreenshot, btnFullScreenshot]) {
  button.addEventListener("click", () => runAction(PROVIDERS[activeProvider], button));
}
btnNew.addEventListener("click", () => setActiveProvider(activeProvider, false, true));
btnOpen.addEventListener("click", openActiveInTab);
btnRecoveryRetry.addEventListener("click", () => {
  const cfg = PROVIDERS[activeProvider];
  cfg.frame.removeAttribute("src");
  setActiveProvider(activeProvider, false, false);
});
btnRecoveryOpen.addEventListener("click", openActiveInTab);

let scaleRaf = 0;
function syncFrameScale() {
  scaleRaf = 0;
  const width = stageEl?.clientWidth || 0;
  if (!width) return;
  const scale = width >= FRAME_TARGET_WIDTH ? 1 : Math.max(FRAME_MIN_SCALE, Math.min(1, width / FRAME_TARGET_WIDTH));
  stageEl.style.setProperty("--frame-scale", scale === 1 ? "1" : scale.toFixed(3));
}
if (stageEl && typeof ResizeObserver === "function") {
  new ResizeObserver(() => {
    if (!scaleRaf) scaleRaf = requestAnimationFrame(syncFrameScale);
  }).observe(stageEl);
  syncFrameScale();
}

setActiveProvider(null, false);
