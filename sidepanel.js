const PROVIDERS = Object.fromEntries(["gemini", "chatgpt"].map(name => {
  const frame = document.getElementById(`frame-${name}`);
  return [name, {
    name, frame, label: frame.title, homeUrl: frame.dataset.src,
    origin: new URL(frame.dataset.src).origin,
    tab: document.getElementById(`tab-${name}`),
  }];
}));
const STORAGE_KEY = "side_ai_active_provider";
const skeletonEl = document.getElementById("skeleton");
const toastEl = document.getElementById("toast");
const btnPage = document.getElementById("btn-page");
const btnSelection = document.getElementById("btn-selection");
const btnScreenshot = document.getElementById("btn-screenshot");
const btnNew = document.getElementById("btn-new");
const btnOpen = document.getElementById("btn-open");
const pending = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeProvider;
let toastTimer;
let activation = 0;

function conversationUrl(cfg, value) {
  if (typeof value !== "string" || !value.startsWith(`${cfg.origin}/`)) return null;
  const path = new URL(value).pathname;
  const conversation = cfg.name === "gemini"
    ? /^\/(app|gem)\/[\w-]+(?:\/[\w-]+)*\/?$/
    : /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/;
  return conversation.test(path) ? cfg.origin + path : null;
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
  skeletonEl.classList.toggle("is-hidden", !cfg.loading);
  for (const button of [btnPage, btnSelection, btnScreenshot]) {
    button.disabled = !!cfg.busy;
    button.classList.toggle("is-busy", cfg.busy === button);
  }
}

function cancelPending(frame) {
  for (const request of pending.values()) {
    if (request.frame === frame) request.finish({ error: "Chat changed — try again" });
  }
}

function reveal(cfg) {
  clearTimeout(cfg.timer);
  cfg.loading = false;
  render();
}

window.addEventListener("message", ({ origin, source, data }) => {
  const cfg = Object.values(PROVIDERS).find(p => p.origin === origin && p.frame.contentWindow === source);
  if (!cfg) return;
  if (data?.type === "SIDE_AI_READY") {
    cfg.ready = true;
    reveal(cfg);
  } else if (data?.type === "SIDE_AI_URL_CHANGED" && cfg.owner != null) {
    const key = `${cfg.owner}:${cfg.name}`;
    const url = conversationUrl(cfg, data.url);
    if (url) chrome.storage.session.set({ [key]: url });
    else if (data.url === cfg.homeUrl || data.url === `${cfg.homeUrl}/`) chrome.storage.session.remove(key);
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

function startChat(cfg, tab, resumeUrl) {
  // The element itself is the generation. An SPA's URL is not its iframe.src.
  // Only opening a provider or pressing + creates a generation, never load.
  const previous = cfg.frame;
  cancelPending(previous);
  clearTimeout(cfg.timer);
  const frame = previous.cloneNode(false);
  cfg.frame = frame;
  cfg.owner = tab?.id;
  cfg.ready = false;
  cfg.loading = true;
  cfg.busy = false;
  const loaded = () => {
    if (cfg.frame !== frame) return;
    if (!cfg.ready) cancelPending(frame);
    reveal(cfg);
  };
  frame.addEventListener("load", loaded);
  frame.addEventListener("error", loaded);
  cfg.timer = setTimeout(loaded, 8500);
  frame.src = resumeUrl || cfg.homeUrl;
  previous.replaceWith(frame);
  render();
  if (tab && !resumeUrl) runAction(cfg, null, tab);
}

// Bind each frame to its opening tab. Glancing at a different tab does not
// move the chat; manual context actions always read the currently active tab.
async function setActiveProvider(name, persist = true, fresh = false) {
  const epoch = ++activation;
  let tab;
  let state = {};
  if (!name || fresh || !PROVIDERS[name]?.frame.hasAttribute("src")) {
    if (location.protocol !== "chrome-extension:") return;
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      const keys = ["active", "gemini", "chatgpt"].map(key => `${tab.id}:${key}`);
      state = await chrome.storage.session.get(keys);
    }
    if (epoch !== activation) return;
  }
  if (!name) {
    name = state[`${tab?.id}:active`];
    try { name ||= localStorage.getItem(STORAGE_KEY); } catch {}
  }
  activeProvider = Object.hasOwn(PROVIDERS, name) ? name : "gemini";
  toastEl.classList.remove("is-visible");
  for (const cfg of Object.values(PROVIDERS)) {
    const selected = cfg.name === activeProvider;
    cfg.tab.setAttribute("aria-selected", String(selected));
    cfg.tab.tabIndex = selected ? 0 : -1;
    cfg.frame.classList.toggle("is-active", selected);
    if (selected && (fresh || !cfg.frame.hasAttribute("src"))) {
      const key = `${tab?.id}:${cfg.name}`;
      if (fresh && tab) chrome.storage.session.remove(key);
      startChat(cfg, tab, fresh ? null : conversationUrl(cfg, state[key]));
    }
  }
  const { owner } = PROVIDERS[activeProvider];
  if (owner != null) chrome.storage.session.set({ [`${owner}:active`]: activeProvider });
  render();
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, activeProvider); } catch {}
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || tab.pendingUrl || !/^(https?|file):\/\//.test(tab.url) ||
      /^https?:\/\/(chromewebstore\.google\.com\/|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/.test(tab.url)) {
    throw new Error("Switch to a web page first");
  }
  return tab;
}

async function checkTab(tab) {
  const current = await getActiveTab();
  if (current.id !== tab.id || current.url !== tab.url) throw new Error("Tab changed — try again");
}

function filename(url, extension) {
  const { hostname, pathname } = new URL(url);
  const base = [hostname.replace(/^www\./, ""), pathname.split("/").filter(Boolean).at(-1)]
    .filter(Boolean).join("-").replace(/[^a-z0-9]+/gi, "-").slice(0, 48).replace(/^-+|-+$/g, "");
  return `${base || "page-context"}.${extension}`;
}

async function pageFile(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const clean = s => (s || "").replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      const body = clean(document.body?.innerText);
      const main = clean(document.querySelector('article, main, [role="main"]')?.innerText);
      const text = main.length >= Math.max(200, body.length * 0.35) ? main : body;
      if (!text) return null;
      const content = text.length > 80000 ? text.slice(0, 80000) + "\n\n[Truncated]" : text;
      return `# ${document.title || "Untitled page"}\nURL: ${location.origin}${location.pathname}\n\n${content}\n`;
    },
  });
  if (!result) throw new Error("No readable text — try Shot");
  return new File([result], filename(tab.url, "md"), { type: "text/markdown" });
}

async function screenshotFile(tab) {
  await checkTab(tab);
  const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  const blob = await (await fetch(image)).blob();
  return new File([blob], filename(tab.url, "png"), { type: "image/png" });
}

function readSelection() {
  let field = document.activeElement;
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
  // A parent can retain stale selection text (including password bullets)
  // after focus has moved into its iframe and the panel has taken focus.
  if (field?.matches("iframe, frame")) return { child: true };
  let text;
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    if (field.type === "password" || field.selectionStart == null) return null;
    text = field.value.slice(field.selectionStart, field.selectionEnd);
  } else {
    text = getSelection()?.toString();
  }
  if (!text?.trim()) return null;
  return { text: text.trim(), focused: document.hasFocus(), title: document.title, url: location.origin + location.pathname };
}

async function selectionText(tab) {
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readSelection });
  const main = results.find(item => item.frameId === 0)?.result;
  const selections = (main?.child ? results.map(item => item.result) : [main]).filter(item => item?.text);
  const data = selections.find(item => item.focused) || (selections.length === 1 && selections[0]);
  if (!data) throw new Error("Highlight text on the page first");
  return `From "${data.title}" (${data.url}):\n> ${data.text.replace(/\n/g, "\n> ")}\n\n`;
}

async function runAction(cfg, button, initialTab) {
  const { frame } = cfg;
  const automatic = !button;
  const current = () => cfg.frame === frame && activeProvider === cfg.name;
  cfg.busy = button || true;
  render();
  try {
    const tab = await getActiveTab();
    if (initialTab && (initialTab.id !== tab.id || initialTab.url !== tab.url)) return;
    const state = await waitForComposer(cfg, frame, button !== btnSelection);
    if (!current() || (automatic && !state.home)) return;
    if (button === btnSelection) {
      const text = await selectionText(tab);
      await checkTab(tab);
      if (!current()) return;
      await send(cfg, { action: "insert-text", text });
      if (current()) showToast("Selection inserted");
      return;
    }
    const attached = [];
    for (const [control, makeFile, label] of [[btnPage, pageFile, "page"], [btnScreenshot, screenshotFile, "screenshot"]]) {
      if (!automatic && button !== control) continue;
      try {
        if (!current()) return;
        await checkTab(tab);
        const file = await makeFile(tab);
        await checkTab(tab);
        if (!current() || !cfg.ready) return;
        await send(cfg, { action: "attach-file", file, automatic });
        attached.push(label);
      } catch (error) {
        if (!automatic) throw error;
      }
    }
    if (current() && attached.length) showToast(`Attached ${attached.join(" + ")}`);
  } catch (error) {
    if (!automatic && current()) showToast(error.message, true);
  } finally {
    if (cfg.frame === frame) cfg.busy = false;
    render();
  }
}

for (const cfg of Object.values(PROVIDERS)) {
  cfg.tab.addEventListener("click", () => setActiveProvider(cfg.name));
}
document.querySelector(".switcher").addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === "Home" ? "gemini" : event.key === "End" ? "chatgpt" :
    activeProvider === "gemini" ? "chatgpt" : "gemini";
  setActiveProvider(next);
  PROVIDERS[next].tab.focus();
});
for (const button of [btnPage, btnSelection, btnScreenshot]) {
  button.addEventListener("click", () => runAction(PROVIDERS[activeProvider], button));
}
btnNew.addEventListener("click", () => setActiveProvider(activeProvider, false, true));
btnOpen.addEventListener("click", async () => {
  const cfg = PROVIDERS[activeProvider];
  let url = cfg.homeUrl;
  try {
    const result = await send(cfg, { action: "get-url" }, 1500);
    const candidate = new URL(result.url);
    if (candidate.origin === cfg.origin && !candidate.username && !candidate.password) url = candidate.href;
  } catch {}
  await chrome.tabs.create({ url });
});

setActiveProvider(null, false);
