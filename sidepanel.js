const PROVIDER_DEFS = [
  { name: "gemini", conversationPath: /^\/(app|gem)\/[\w-]+(?:\/[\w-]+)*\/?$/ },
  { name: "chatgpt", conversationPath: /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/ },
  { name: "claude", conversationPath: /^\/chat\/[\w-]+\/?$/ },
  { name: "grok", external: true },
];
const PROVIDER_ORDER = PROVIDER_DEFS.map(def => def.name);
const EMBEDDED_PROVIDER_ORDER = PROVIDER_DEFS.filter(def => !def.external).map(def => def.name);
const PROVIDERS = Object.fromEntries(PROVIDER_DEFS.map(({ name, conversationPath, external = false }) => {
  const frame = document.getElementById(`frame-${name}`);
  return [name, {
    name, frame, label: frame.title, homeUrl: frame.dataset.src,
    origin: new URL(frame.dataset.src).origin,
    conversationPath,
    external,
    tab: document.getElementById(`tab-${name}`),
  }];
}));
const STORAGE_KEY = "side_ai_active_provider";
const skeletonEl = document.getElementById("skeleton");
const toastEl = document.getElementById("toast");
const btnPage = document.getElementById("btn-page");
const btnSelection = document.getElementById("btn-selection");
const btnScreenshot = document.getElementById("btn-screenshot");
const btnFullScreenshot = document.getElementById("btn-full-screenshot");
const btnNew = document.getElementById("btn-new");
const btnOpen = document.getElementById("btn-open");
const FULLSHOT_MAX_TILES = 28;
const FULLSHOT_MAX_CANVAS_HEIGHT = 16000;
const FULLSHOT_MAX_CANVAS_AREA = 64_000_000;
const CAPTURE_MIN_INTERVAL_MS = 550;
const pending = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeProvider;
let toastTimer;
let activation = 0;

function conversationUrl(cfg, value) {
  if (cfg.external || typeof value !== "string" || !value.startsWith(`${cfg.origin}/`)) return null;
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
  skeletonEl.classList.toggle("is-hidden", !cfg.loading);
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

function reveal(cfg) {
  clearTimeout(cfg.timer);
  cfg.loading = false;
  render();
}

window.addEventListener("message", ({ origin, source, data }) => {
  const cfg = Object.values(PROVIDERS).find(p => !p.external && p.origin === origin && p.frame.contentWindow === source);
  if (!cfg) return;
  if (data?.type === "SIDE_AI_READY") {
    cfg.ready = true;
    reveal(cfg);
  } else if (data?.type === "SIDE_AI_URL_CHANGED" && cfg.owner != null) {
    const key = `${cfg.owner}:${cfg.name}`;
    const url = conversationUrl(cfg, data.url);
    if (url) chrome.storage.session.set({ [key]: url });
    else if (data.url === cfg.homeUrl || data.url === `${cfg.homeUrl}/` || data.url === `${cfg.origin}/`) chrome.storage.session.remove(key);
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
  const target = PROVIDERS[name];
  if (!name || (!target?.external && (fresh || !target?.frame.hasAttribute("src")))) {
    if (location.protocol !== "chrome-extension:") return;
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      const keys = ["active", ...EMBEDDED_PROVIDER_ORDER].map(key => `${tab.id}:${key}`);
      state = await chrome.storage.session.get(keys);
    }
    if (epoch !== activation) return;
  }
  if (!name) {
    name = state[`${tab?.id}:active`];
    try { name ||= localStorage.getItem(STORAGE_KEY); } catch {}
  }
  activeProvider = Object.hasOwn(PROVIDERS, name) ? name : PROVIDER_ORDER[0];
  toastEl.classList.remove("is-visible");
  for (const cfg of Object.values(PROVIDERS)) {
    const selected = cfg.name === activeProvider;
    cfg.tab.setAttribute("aria-selected", String(selected));
    cfg.tab.tabIndex = selected ? 0 : -1;
    cfg.frame.classList.toggle("is-active", selected);
    if (selected && !cfg.external && (fresh || !cfg.frame.hasAttribute("src"))) {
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

function filename(url, extension, suffix = "") {
  const { hostname, pathname } = new URL(url);
  const base = [hostname.replace(/^www\./, ""), pathname.split("/").filter(Boolean).at(-1)]
    .filter(Boolean).join("-").replace(/[^a-z0-9]+/gi, "-").slice(0, 48).replace(/^-+|-+$/g, "");
  return `${base || "page-context"}${suffix}.${extension}`;
}

function extractPageMarkdown(maxChars = 500000) {
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "HEAD", "META", "LINK", "TITLE"]);
  const BLOCK_TAGS = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT",
    "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER",
    "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "TFOOT",
    "THEAD", "TR", "UL",
  ]);
  const clean = s => (s || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const isHidden = (el, win) => {
    if (el.hidden) return true;
    return win.getComputedStyle?.(el)?.display === "none";
  };

  const isVisibleText = (node, win) => {
    const el = node.parentElement;
    if (!el) return true;
    const visibility = win.getComputedStyle?.(el)?.visibility;
    return visibility !== "hidden" && visibility !== "collapse";
  };

  const isBlock = (el, win) => {
    if (BLOCK_TAGS.has(el.tagName)) return true;
    const display = win.getComputedStyle?.(el)?.display || "";
    return display === "block" || display === "flex" || display === "grid" ||
      display === "list-item" || display === "table" || display === "table-row";
  };

  const markWalkAncestors = root => {
    const ancestors = new Set();
    if (!root) return ancestors;
    const mark = node => {
      for (let cur = node; cur && !ancestors.has(cur); cur = cur.parentNode) {
        ancestors.add(cur);
      }
    };
    if (root.shadowRoot || root.tagName === "IFRAME" || root.tagName === "SLOT") mark(root);
    if (typeof root.querySelectorAll === "function") {
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot || el.tagName === "IFRAME" || el.tagName === "SLOT") mark(el);
      }
    }
    return ancestors;
  };

  const collectFromRoot = (root, win, visitedDocs) => {
    if (!root) return "";
    const rootAncestors = markWalkAncestors(root);
    if (!rootAncestors.size && typeof root.innerText === "string") {
      return root.innerText;
    }

    const parts = [];
    const pushBreak = () => {
      if (parts.length && !parts[parts.length - 1].endsWith("\n")) parts.push("\n");
    };

    const walk = (node, currentWin, walkAncestors) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (!isVisibleText(node, currentWin)) return;
        const ws = currentWin.getComputedStyle?.(node.parentElement)?.whiteSpace || "";
        const preserve = ws.startsWith("pre");
        const raw = node.nodeValue || "";
        let val = preserve ? raw : raw.replace(/\s+/g, " ");
        if (!preserve && (!parts.length || /\s$/.test(parts[parts.length - 1]))) {
          val = val.replace(/^ /, "");
        }
        if (val) parts.push(val);
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;

      if (node.nodeType === 1) {
        if (SKIP_TAGS.has(node.tagName)) return;
        if (isHidden(node, currentWin)) return;
        if (node.tagName === "BR") {
          parts.push("\n");
          return;
        }
        if (node.tagName === "IFRAME") {
          try {
            const rect = node.getBoundingClientRect?.();
            if (rect && rect.width === 0 && rect.height === 0) return;
            const frameDoc = node.contentDocument;
            const frameWin = node.contentWindow || currentWin;
            if (frameDoc?.body && !visitedDocs.has(frameDoc)) {
              visitedDocs.add(frameDoc);
              const frameText = clean(collectFromRoot(frameDoc.body, frameWin, visitedDocs));
              if (frameText) {
                pushBreak();
                parts.push(frameText);
                pushBreak();
              }
            }
          } catch {}
          return;
        }
        if (node.tagName === "SLOT" && typeof node.assignedNodes === "function") {
          const assigned = node.assignedNodes({ flatten: true });
          const children = assigned.length ? assigned : [...node.childNodes];
          for (const child of children) {
            const childAncestors = child.nodeType === 1 ? markWalkAncestors(child) : walkAncestors;
            walk(child, currentWin, childAncestors);
          }
          return;
        }
        if (node.tagName === "TD" || node.tagName === "TH") {
          if (parts.length && !/[\n\t]$/.test(parts[parts.length - 1])) parts.push("\t");
        }
        const block = isBlock(node, currentWin);
        if (block) pushBreak();

        if (node.shadowRoot) {
          walk(node.shadowRoot, currentWin, markWalkAncestors(node.shadowRoot));
        } else if (node.tagName === "DETAILS" && !node.open) {
          const summary = [...node.children].find(child => child.tagName === "SUMMARY");
          if (summary) walk(summary, currentWin, walkAncestors);
        } else if (!walkAncestors.has(node) && typeof node.innerText === "string") {
          const sub = node.innerText;
          if (sub) parts.push(sub);
        } else {
          for (const child of node.childNodes) walk(child, currentWin, walkAncestors);
        }

        if (block) pushBreak();
        return;
      }

      for (const child of node.childNodes) walk(child, currentWin, walkAncestors);
    };

    walk(root, win, rootAncestors);
    return parts.join("");
  };

  const root = document.body || document.documentElement;
  const visitedDocs = new Set([document]);
  const text = clean(collectFromRoot(root, window, visitedDocs));
  if (!text) return null;
  const content = text.length > maxChars
    ? `${text.slice(0, maxChars)}\n\n[Truncated: showing first ${maxChars.toLocaleString("en-US")} of ${text.length.toLocaleString("en-US")} characters]`
    : text;
  return `# ${document.title || "Untitled page"}\nURL: ${location.origin}${location.pathname}\n\n${content}\n`;
}

async function pageFile(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractPageMarkdown,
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

function computeFullShotSlices({ viewportHeight, containerTop, containerBottom, stepHeight, tiles }) {
  if (!tiles.length) return { slices: [], totalCssHeight: 0 };
  if (tiles.length === 1) {
    return {
      slices: [{ tileIndex: 0, srcCssY: 0, srcCssH: viewportHeight, destCssY: 0 }],
      totalCssHeight: viewportHeight,
    };
  }
  const baseY = tiles[0].actualY;
  const slices = [{ tileIndex: 0, srcCssY: 0, srcCssH: containerBottom, destCssY: 0 }];
  let prevScrollBottom = baseY + stepHeight;

  for (let i = 1; i < tiles.length; i++) {
    const actualY = tiles[i].actualY;
    const overlap = prevScrollBottom - actualY;
    if (overlap >= stepHeight) continue;
    const clampedOverlap = Math.max(0, overlap);
    const newCssH = stepHeight - clampedOverlap;
    if (newCssH <= 0) continue;
    slices.push({
      tileIndex: i,
      srcCssY: containerTop + clampedOverlap,
      srcCssH: newCssH,
      destCssY: containerTop + (prevScrollBottom - baseY),
    });
    prevScrollBottom = actualY + stepHeight;
  }

  let totalCssHeight = containerTop + (prevScrollBottom - baseY);
  const footerCssH = Math.max(0, viewportHeight - containerBottom);
  if (footerCssH > 0) {
    slices.push({
      tileIndex: tiles.length - 1,
      srcCssY: containerBottom,
      srcCssH: footerCssH,
      destCssY: totalCssHeight,
    });
    totalCssHeight += footerCssH;
  }

  return { slices, totalCssHeight };
}

function computeCanvasDimensions({
  viewportWidth,
  viewportHeight,
  totalCssHeight,
  bitmapWidth,
  bitmapHeight,
  maxHeight = FULLSHOT_MAX_CANVAS_HEIGHT,
  maxArea = FULLSHOT_MAX_CANVAS_AREA,
}) {
  const scaleX = bitmapWidth / viewportWidth;
  const scaleY = bitmapHeight / viewportHeight;
  const naturalWidth = bitmapWidth;
  const naturalHeight = Math.max(1, Math.round(totalCssHeight * scaleY));
  let fitScale = 1;
  if (naturalHeight > maxHeight) {
    fitScale = Math.min(fitScale, maxHeight / naturalHeight);
  }
  if (naturalWidth * naturalHeight * fitScale * fitScale > maxArea) {
    fitScale = Math.min(fitScale, Math.sqrt(maxArea / (naturalWidth * naturalHeight)));
  }
  return {
    canvasWidth: Math.max(1, Math.round(naturalWidth * fitScale)),
    canvasHeight: Math.max(1, Math.round(naturalHeight * fitScale)),
    scaleX,
    scaleY,
    fitScale,
  };
}

function prepareFullShot(sessionId) {
  const waitFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const docEl = document.scrollingElement || document.documentElement;
  const docScrollHeight = Math.max(
    docEl?.scrollHeight || 0,
    document.documentElement?.scrollHeight || 0,
    document.body?.scrollHeight || 0,
  );

  let target = docEl;
  let isWindow = true;
  let containerTop = 0;
  let containerBottom = viewportHeight;
  let stepHeight = viewportHeight;
  let scrollHeight = docScrollHeight;

  if (docScrollHeight <= viewportHeight + 4) {
    let best = null;
    let bestArea = 0;
    let bestScrollHeight = 0;
    for (const el of document.querySelectorAll("*")) {
      if (el === docEl || el === document.documentElement) continue;
      if (el.clientHeight <= 0 || el.clientWidth <= 0) continue;
      if (el.scrollHeight <= el.clientHeight + 20) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (!/^(auto|scroll|overlay)$/.test(style.overflowY)) continue;
      const rect = el.getBoundingClientRect();
      const visLeft = Math.max(0, rect.left);
      const visRight = Math.min(viewportWidth, rect.right);
      const visTop = Math.max(0, rect.top);
      const visBottom = Math.min(viewportHeight, rect.bottom);
      const visW = visRight - visLeft;
      const visH = visBottom - visTop;
      if (visW < viewportWidth * 0.4 || visH < viewportHeight * 0.4) continue;
      const area = visW * visH;
      if (area < viewportWidth * viewportHeight * 0.25) continue;
      if (area > bestArea || (area === bestArea && el.scrollHeight > bestScrollHeight)) {
        best = el;
        bestArea = area;
        bestScrollHeight = el.scrollHeight;
      }
    }
    if (best) {
      target = best;
      isWindow = false;
      const style = getComputedStyle(best);
      const rect = best.getBoundingClientRect();
      const borderTop = parseFloat(style.borderTopWidth) || 0;
      const innerTop = Math.max(0, rect.top + borderTop);
      const innerBottom = Math.min(viewportHeight, innerTop + best.clientHeight);
      containerTop = Math.round(innerTop);
      containerBottom = Math.round(innerBottom);
      stepHeight = Math.max(1, containerBottom - containerTop);
      scrollHeight = best.scrollHeight;
    }
  }

  const origScrollTop = isWindow ? window.scrollY : target.scrollTop;
  const origScrollLeft = isWindow ? window.scrollX : target.scrollLeft;
  const htmlEl = document.documentElement;
  const origHtmlBehavior = {
    value: htmlEl.style.getPropertyValue("scroll-behavior"),
    priority: htmlEl.style.getPropertyPriority("scroll-behavior"),
  };
  const origTargetBehavior = target !== htmlEl ? {
    value: target.style.getPropertyValue("scroll-behavior"),
    priority: target.style.getPropertyPriority("scroll-behavior"),
  } : null;

  htmlEl.style.setProperty("scroll-behavior", "auto", "important");
  if (target !== htmlEl) target.style.setProperty("scroll-behavior", "auto", "important");

  if (isWindow) window.scrollTo(origScrollLeft, 0);
  else target.scrollTop = 0;

  window.__sideAiFullShot = {
    sessionId,
    target,
    isWindow,
    origScrollTop,
    origScrollLeft,
    origHtmlBehavior,
    origTargetBehavior,
    fixedHidden: false,
    hiddenElements: [],
  };

  return waitFrames().then(() => ({
    isWindow,
    viewportWidth,
    viewportHeight,
    dpr: window.devicePixelRatio || 1,
    scrollHeight: isWindow
      ? Math.max(docEl?.scrollHeight || 0, document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0)
      : target.scrollHeight,
    containerTop,
    containerBottom,
    stepHeight,
    actualY: isWindow ? window.scrollY : target.scrollTop,
  }));
}

function stepFullShot(sessionId, targetY, hideFixed) {
  const waitFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const state = window.__sideAiFullShot;
  if (!state || state.sessionId !== sessionId) return null;

  if (hideFixed && !state.fixedHidden) {
    state.fixedHidden = true;
    for (const el of document.querySelectorAll("*")) {
      if (el === state.target || el.contains(state.target)) continue;
      const style = getComputedStyle(el);
      if (style.position !== "fixed" && style.position !== "sticky") continue;
      if (style.visibility === "hidden") continue;
      state.hiddenElements.push({
        el,
        value: el.style.getPropertyValue("visibility"),
        priority: el.style.getPropertyPriority("visibility"),
      });
      el.style.setProperty("visibility", "hidden", "important");
    }
  }

  if (state.isWindow) window.scrollTo(state.origScrollLeft, targetY);
  else state.target.scrollTop = targetY;

  return waitFrames().then(() => {
    const docEl = document.scrollingElement || document.documentElement;
    return {
      actualY: state.isWindow ? window.scrollY : state.target.scrollTop,
      scrollHeight: state.isWindow
        ? Math.max(docEl?.scrollHeight || 0, document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0)
        : state.target.scrollHeight,
    };
  });
}

function restoreFullShot(sessionId) {
  const state = window.__sideAiFullShot;
  if (!state || state.sessionId !== sessionId) return false;

  for (const { el, value, priority } of state.hiddenElements) {
    if (value) el.style.setProperty("visibility", value, priority);
    else el.style.removeProperty("visibility");
  }

  if (state.isWindow) window.scrollTo(state.origScrollLeft, state.origScrollTop);
  else state.target.scrollTop = state.origScrollTop;

  const htmlEl = document.documentElement;
  if (state.origHtmlBehavior.value) {
    htmlEl.style.setProperty("scroll-behavior", state.origHtmlBehavior.value, state.origHtmlBehavior.priority);
  } else {
    htmlEl.style.removeProperty("scroll-behavior");
  }
  if (state.origTargetBehavior && state.target !== htmlEl) {
    if (state.origTargetBehavior.value) {
      state.target.style.setProperty("scroll-behavior", state.origTargetBehavior.value, state.origTargetBehavior.priority);
    } else {
      state.target.style.removeProperty("scroll-behavior");
    }
  }

  delete window.__sideAiFullShot;
  return true;
}

async function captureVisibleTabRateLimited(windowId, rateState) {
  const backoffs = [650, 1000, 1500];
  for (let attempt = 0; attempt <= backoffs.length; attempt++) {
    const elapsed = Date.now() - rateState.lastCaptureAt;
    if (rateState.lastCaptureAt && elapsed < CAPTURE_MIN_INTERVAL_MS) {
      await wait(CAPTURE_MIN_INTERVAL_MS - elapsed);
    }
    try {
      rateState.lastCaptureAt = Date.now();
      return await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    } catch (error) {
      const rateLimited = /MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(error?.message || "");
      if (!rateLimited || attempt === backoffs.length) throw error;
      await wait(backoffs[attempt]);
    }
  }
}

async function stitchFullShotTiles(tiles, layout) {
  const blobs = await Promise.all(tiles.map(async tile => (await fetch(tile.dataUrl)).blob()));
  if (blobs.length === 1) return blobs[0];

  const firstBitmap = await createImageBitmap(blobs[0]);
  const { slices, totalCssHeight } = computeFullShotSlices({ ...layout, tiles });
  const dims = computeCanvasDimensions({
    viewportWidth: layout.viewportWidth,
    viewportHeight: layout.viewportHeight,
    totalCssHeight,
    bitmapWidth: firstBitmap.width,
    bitmapHeight: firstBitmap.height,
  });

  const canvas = document.createElement("canvas");
  canvas.width = dims.canvasWidth;
  canvas.height = dims.canvasHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    firstBitmap.close();
    throw new Error("Could not initialize canvas");
  }

  let currentTileIndex = 0;
  let currentBitmap = firstBitmap;
  try {
    for (const slice of slices) {
      if (slice.tileIndex !== currentTileIndex) {
        currentBitmap.close();
        currentTileIndex = slice.tileIndex;
        currentBitmap = await createImageBitmap(blobs[currentTileIndex]);
      }
      const srcY = slice.srcCssY * dims.scaleY;
      const srcH = slice.srcCssH * dims.scaleY;
      const dstY = slice.destCssY * dims.scaleY * dims.fitScale;
      const dstH = slice.srcCssH * dims.scaleY * dims.fitScale;
      ctx.drawImage(currentBitmap, 0, srcY, currentBitmap.width, srcH, 0, dstY, dims.canvasWidth, dstH);
    }
  } finally {
    currentBitmap?.close();
  }

  const stitched = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!stitched) throw new Error("Failed to encode full-page screenshot");
  return stitched;
}

async function fullScreenshotFile(tab) {
  await checkTab(tab);
  const sessionId = crypto.randomUUID();
  const rateState = { lastCaptureAt: 0 };
  const [{ result: layout }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: prepareFullShot,
    args: [sessionId],
  });

  if (!layout || layout.viewportWidth <= 0 || layout.viewportHeight <= 0) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: restoreFullShot, args: [sessionId] }).catch(() => {});
    const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const blob = await (await fetch(image)).blob();
    return new File([blob], filename(tab.url, "png", "-full"), { type: "image/png" });
  }

  const tiles = [];
  try {
    await checkTab(tab);
    const estTiles = Math.min(
      FULLSHOT_MAX_TILES,
      Math.max(1, Math.ceil(layout.scrollHeight / Math.max(1, layout.stepHeight))),
    );
    if (estTiles > 1) showToast(`Capturing full page (1/${estTiles})…`);

    const firstDataUrl = await captureVisibleTabRateLimited(tab.windowId, rateState);
    tiles.push({ actualY: layout.actualY, dataUrl: firstDataUrl });

    let currentScrollHeight = layout.scrollHeight;
    let prevActualY = layout.actualY;

    while (tiles.length < FULLSHOT_MAX_TILES && prevActualY + layout.stepHeight < currentScrollHeight - 1) {
      await checkTab(tab);
      const maxScroll = Math.max(0, currentScrollHeight - layout.stepHeight);
      const nextTargetY = Math.min(prevActualY + layout.stepHeight, maxScroll);
      if (nextTargetY <= prevActualY) break;

      const [{ result: step }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: stepFullShot,
        args: [sessionId, nextTargetY, tiles.length === 1],
      });
      if (!step || step.actualY <= prevActualY) break;

      currentScrollHeight = step.scrollHeight;
      const totalEst = Math.min(
        FULLSHOT_MAX_TILES,
        Math.max(tiles.length + 1, Math.ceil(currentScrollHeight / Math.max(1, layout.stepHeight))),
      );
      showToast(`Capturing full page (${tiles.length + 1}/${totalEst})…`);

      await checkTab(tab);
      const dataUrl = await captureVisibleTabRateLimited(tab.windowId, rateState);
      tiles.push({ actualY: step.actualY, dataUrl });
      prevActualY = step.actualY;
    }
  } finally {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: restoreFullShot,
      args: [sessionId],
    }).catch(() => {});
  }

  const blob = await stitchFullShotTiles(tiles, layout);
  return new File([blob], filename(tab.url, "png", "-full"), { type: "image/png" });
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

function formatSelectionMarkdown(data) {
  const normalized = data.text.replace(/\r\n?/g, "\n");
  let maxRun = 0;
  for (const match of normalized.matchAll(/`+/g)) {
    if (match[0].length > maxRun) maxRun = match[0].length;
  }
  const fence = "`".repeat(Math.max(3, maxRun + 1));
  return `From "${data.title || "Untitled page"}" (${data.url}):\n${fence}\n${normalized}\n${fence}\n\n`;
}

async function selectionText(tab) {
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readSelection });
  const main = results.find(item => item.frameId === 0)?.result;
  const selections = (main?.child ? results.map(item => item.result) : [main]).filter(item => item?.text);
  const data = selections.find(item => item.focused) || (selections.length === 1 && selections[0]);
  if (!data) throw new Error("Highlight text on the page first");
  return formatSelectionMarkdown(data);
}

async function copyExternalAction(cfg, button) {
  cfg.busy = button;
  render();
  try {
    const tab = await getActiveTab();
    if (button === btnSelection) {
      const text = await selectionText(tab);
      await checkTab(tab);
      await navigator.clipboard.writeText(text);
      if (activeProvider === cfg.name) showToast(`Selection copied — paste into ${cfg.label}`);
    } else if (button === btnPage) {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractPageMarkdown,
      });
      if (!result) throw new Error("No readable text — try Shot");
      await checkTab(tab);
      await navigator.clipboard.writeText(result);
      if (activeProvider === cfg.name) showToast(`Page Markdown copied — paste into ${cfg.label}`);
    } else {
      const makeFile = button === btnFullScreenshot ? fullScreenshotFile : screenshotFile;
      const file = await makeFile(tab);
      await checkTab(tab);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": file })]);
      const label = button === btnFullScreenshot ? "Full screenshot" : "Screenshot";
      if (activeProvider === cfg.name) showToast(`${label} copied — paste into ${cfg.label}`);
    }
  } catch (error) {
    if (activeProvider === cfg.name) showToast(error.message, true);
  } finally {
    cfg.busy = false;
    render();
  }
}

async function runAction(cfg, button, initialTab) {
  if (cfg.external) {
    if (button) await copyExternalAction(cfg, button);
    return;
  }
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
    for (const [control, makeFile, label, auto] of [
      [btnPage, pageFile, "page", true],
      [btnScreenshot, screenshotFile, "screenshot", true],
      [btnFullScreenshot, fullScreenshotFile, "full screenshot", false],
    ]) {
      if (automatic ? !auto : button !== control) continue;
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
  const idx = PROVIDER_ORDER.indexOf(activeProvider);
  let next;
  if (event.key === "Home") next = PROVIDER_ORDER[0];
  else if (event.key === "End") next = PROVIDER_ORDER[PROVIDER_ORDER.length - 1];
  else if (event.key === "ArrowRight") next = PROVIDER_ORDER[(idx + 1) % PROVIDER_ORDER.length];
  else next = PROVIDER_ORDER[(idx - 1 + PROVIDER_ORDER.length) % PROVIDER_ORDER.length];
  setActiveProvider(next);
  PROVIDERS[next].tab.focus();
});
for (const button of [btnPage, btnSelection, btnScreenshot, btnFullScreenshot]) {
  button.addEventListener("click", () => runAction(PROVIDERS[activeProvider], button));
}
btnNew.addEventListener("click", () => {
  const cfg = PROVIDERS[activeProvider];
  if (cfg.external) chrome.tabs.create({ url: cfg.homeUrl });
  else setActiveProvider(activeProvider, false, true);
});
document.getElementById("btn-open-grok")?.addEventListener("click", () => {
  chrome.tabs.create({ url: PROVIDERS.grok.homeUrl });
});
btnOpen.addEventListener("click", async () => {
  const cfg = PROVIDERS[activeProvider];
  let url = cfg.homeUrl;
  if (!cfg.external) {
    try {
      const result = await send(cfg, { action: "get-url" }, 1500);
      const candidate = new URL(result.url);
      if (candidate.origin === cfg.origin && !candidate.username && !candidate.password) url = candidate.href;
    } catch {}
  }
  await chrome.tabs.create({ url });
});

setActiveProvider(null, false);
