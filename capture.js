// Page context capture: Markdown extraction, selection reading, and
// visible / full-page stitched PNG screenshots. Zero UI dependencies.
const FULLSHOT_MAX_TILES = 28;
const FULLSHOT_MAX_CANVAS_HEIGHT = 16000;
const FULLSHOT_MAX_CANVAS_AREA = 64_000_000;
const CAPTURE_MIN_INTERVAL_MS = 550;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || tab.pendingUrl || !/^(https?|file):\/\//.test(tab.url) ||
      /^https?:\/\/(chromewebstore\.google\.com\/|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/.test(tab.url)) {
    throw new Error("Switch to a web page first");
  }
  return tab;
}

export async function checkTab(tab) {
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
  const NOISE_TAGS = new Set(["NAV", "ASIDE", "FOOTER"]);
  const NOISE_ROLES = new Set(["navigation", "banner", "contentinfo", "complementary", "dialog", "alertdialog", "menu", "menubar", "toolbar", "search"]);
  const NOISE_HINT_RE = /\b(cookie|consent|gdpr|breadcrumb|share-buttons|social-share|related-posts|table-of-contents|toc-sidebar|site-header|site-footer|nav-sidebar|sidebar-wrapper|suggested-topics|more-topics)\b/i;
  const NOISE_SELECTORS = [
    '[data-testid="sidebarColumn"]',
    '[data-testid="BottomBar"]',
    '[data-testid="DMDrawer"]',
    ".sidebar-wrapper",
    ".timeline-container",
    ".more-topics__container",
    ".suggested-topics",
    ".topic-footer-main-buttons",
    ".d-header",
  ].join(",");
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
    if (el.hidden || el.getAttribute?.("aria-hidden") === "true") return true;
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

  const isNoise = (el, rootEl) => {
    if (el === rootEl) return false;
    if (NOISE_TAGS.has(el.tagName)) return true;
    const role = el.getAttribute?.("role")?.toLowerCase();
    if (role && NOISE_ROLES.has(role)) return true;
    if (el.tagName === "HEADER" && !el.closest("article") && !el.querySelector("h1")) return true;
    try {
      if (el.matches?.(NOISE_SELECTORS)) return true;
    } catch {}
    const hint = `${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`;
    if (NOISE_HINT_RE.test(hint) && !el.querySelector("h1") && (el.innerText?.length || 0) < 1500) {
      return true;
    }
    return false;
  };

  const scoreCandidate = el => {
    if (!el || isHidden(el, window)) return 0;
    const text = (el.innerText || "").trim();
    const len = text.length;
    if (len < 80) return 0;
    let linkLen = 0;
    for (const a of el.querySelectorAll("a")) {
      linkLen += (a.innerText || "").trim().length;
    }
    const linkDensity = Math.min(1, linkLen / Math.max(1, len));
    const paragraphs = el.querySelectorAll("p, pre, li, blockquote").length;
    return len * (1 - linkDensity * 0.7) + Math.min(paragraphs, 40) * 25;
  };

  const findMainRoot = () => {
    // 1. Thread / forum / primary-column containers (X, Discourse/Linux.do, GitHub)
    for (const sel of ['[data-testid="primaryColumn"]', ".topic-area", "#main-outlet", "#repo-content-turbo-frame"]) {
      const el = document.querySelector(sel);
      if (el && !isHidden(el, window) && (el.innerText || "").trim().length >= 120) return el;
    }
    // 2. Single substantial <article> (blogs, docs, news). Multiple <article>s
    //    (threads, feeds, forums) fall through to <main> so replies are kept.
    const articles = [...document.querySelectorAll("article")].filter(el => !isHidden(el, window) && (el.innerText || "").trim().length >= 200);
    if (articles.length === 1) return articles[0];
    // 3. Score semantic main & common prose containers
    const candidates = [
      ...document.querySelectorAll('main, [role="main"], .markdown-body, #mw-content-text, #js_content, .post-content, .article-content, .entry-content, .prose'),
    ];
    let best = null;
    let bestScore = 0;
    for (const el of candidates) {
      const score = scoreCandidate(el);
      if (score > bestScore) {
        best = el;
        bestScore = score;
      }
    }
    return best || document.body || document.documentElement;
  };

  const fenceFor = text => {
    let maxRun = 0;
    for (const match of text.matchAll(/`+/g)) {
      if (match[0].length > maxRun) maxRun = match[0].length;
    }
    return "`".repeat(Math.max(3, maxRun + 1));
  };

  const collectFromRoot = (root, win, visitedDocs, filterNoise) => {
    if (!root) return "";
    const parts = [];
    const pushBreak = (double = false) => {
      if (!parts.length) return;
      const tail = parts[parts.length - 1];
      if (double) {
        if (!tail.endsWith("\n\n")) parts.push(tail.endsWith("\n") ? "\n" : "\n\n");
      } else if (!tail.endsWith("\n")) {
        parts.push("\n");
      }
    };

    const walk = (node, currentWin, ctx) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (!isVisibleText(node, currentWin)) return;
        const ws = currentWin.getComputedStyle?.(node.parentElement)?.whiteSpace || "";
        const preserve = ctx.inPre || ws.startsWith("pre");
        const raw = node.nodeValue || "";
        let val = preserve ? raw : raw.replace(/\s+/g, " ");
        if (!preserve && (!parts.length || /[\s(]$/.test(parts[parts.length - 1]))) {
          val = val.replace(/^ /, "");
        }
        if (val) parts.push(val);
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;

      if (node.nodeType === 1) {
        const tag = node.tagName;
        if (SKIP_TAGS.has(tag)) return;
        if (isHidden(node, currentWin)) return;
        if (filterNoise && isNoise(node, root)) return;

        if (tag === "BR") {
          parts.push("\n");
          return;
        }
        if (tag === "HR") {
          pushBreak(true);
          parts.push("---");
          pushBreak(true);
          return;
        }
        if (tag === "PRE") {
          const codeEl = node.querySelector("code");
          const rawCode = (codeEl?.innerText || node.innerText || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
          if (rawCode.trim()) {
            const langMatch = (codeEl?.className || node.className || "").match(/\blanguage-([a-z0-9_+-]+)/i);
            const lang = langMatch ? langMatch[1] : "";
            const fence = fenceFor(rawCode);
            pushBreak(true);
            parts.push(`${fence}${lang}\n${rawCode}\n${fence}`);
            pushBreak(true);
          }
          return;
        }
        if (tag === "CODE" && !ctx.inPre) {
          const inline = (node.innerText || "").replace(/\s+/g, " ").trim();
          if (inline) {
            const tick = inline.includes("`") ? "``" : "`";
            parts.push(`${tick}${inline}${tick}`);
          }
          return;
        }
        if (/^H[1-6]$/.test(tag)) {
          const heading = clean(collectChildren(node, currentWin, ctx));
          if (heading) {
            pushBreak(true);
            parts.push(`${"#".repeat(Number(tag[1]))} ${heading.replace(/\n+/g, " ")}`);
            pushBreak(true);
          }
          return;
        }
        if (tag === "BLOCKQUOTE") {
          const quoted = clean(collectChildren(node, currentWin, ctx));
          if (quoted) {
            pushBreak(true);
            parts.push(quoted.split("\n").map(line => (line ? `> ${line}` : ">")).join("\n"));
            pushBreak(true);
          }
          return;
        }
        if (tag === "LI") {
          const item = clean(collectChildren(node, currentWin, ctx));
          if (item) {
            pushBreak(false);
            const prefix = ctx.ordered ? `${ctx.index}. ` : "- ";
            parts.push(`${prefix}${item.replace(/\n/g, "\n  ")}`);
            pushBreak(false);
          }
          return;
        }
        if (tag === "OL" || tag === "UL") {
          pushBreak(true);
          let idx = 1;
          for (const child of node.childNodes) {
            if (child.nodeType === 1 && child.tagName === "LI") {
              walk(child, currentWin, { ...ctx, ordered: tag === "OL", index: idx++ });
            } else {
              walk(child, currentWin, ctx);
            }
          }
          pushBreak(true);
          return;
        }
        if (tag === "IFRAME") {
          try {
            const rect = node.getBoundingClientRect?.();
            if (rect && rect.width === 0 && rect.height === 0) return;
            const frameDoc = node.contentDocument;
            const frameWin = node.contentWindow || currentWin;
            if (frameDoc?.body && !visitedDocs.has(frameDoc)) {
              visitedDocs.add(frameDoc);
              const frameText = clean(collectFromRoot(frameDoc.body, frameWin, visitedDocs, filterNoise));
              if (frameText) {
                pushBreak(true);
                parts.push(frameText);
                pushBreak(true);
              }
            }
          } catch {}
          return;
        }
        if (tag === "SLOT" && typeof node.assignedNodes === "function") {
          const assigned = node.assignedNodes({ flatten: true });
          const children = assigned.length ? assigned : [...node.childNodes];
          for (const child of children) walk(child, currentWin, ctx);
          return;
        }
        if (tag === "TD" || tag === "TH") {
          if (parts.length && !/[\n\t]$/.test(parts[parts.length - 1])) parts.push("\t");
        }

        const block = isBlock(node, currentWin);
        if (block) pushBreak(tag === "P");

        if (node.shadowRoot) {
          walk(node.shadowRoot, currentWin, ctx);
        } else if (tag === "DETAILS" && !node.open) {
          const summary = [...node.children].find(child => child.tagName === "SUMMARY");
          if (summary) walk(summary, currentWin, ctx);
        } else {
          for (const child of node.childNodes) walk(child, currentWin, ctx);
        }

        if (block) pushBreak(tag === "P");
        return;
      }

      for (const child of node.childNodes) walk(child, currentWin, ctx);
    };

    const collectChildren = (el, currentWin, ctx) => {
      const savedLen = parts.length;
      if (el.shadowRoot) walk(el.shadowRoot, currentWin, ctx);
      else for (const child of el.childNodes) walk(child, currentWin, ctx);
      return parts.splice(savedLen).join("");
    };

    walk(root, win, { inPre: false, ordered: false, index: 1 });
    return parts.join("");
  };

  const body = document.body || document.documentElement;
  const mainRoot = findMainRoot();
  let text = clean(collectFromRoot(mainRoot, window, new Set([document]), true));
  if (text.length < 150 && mainRoot !== body) {
    text = clean(collectFromRoot(body, window, new Set([document]), true));
  }
  if (text.length < 80) {
    text = clean(collectFromRoot(body, window, new Set([document]), false));
  }
  if (!text) return null;
  const content = text.length > maxChars
    ? `${text.slice(0, maxChars)}\n\n[Truncated: showing first ${maxChars.toLocaleString("en-US")} of ${text.length.toLocaleString("en-US")} characters]`
    : text;
  return `# ${document.title || "Untitled page"}\nURL: ${location.origin}${location.pathname}\n\n${content}\n`;
}

export async function pageFile(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractPageMarkdown,
  });
  if (!result) throw new Error("No readable text — try Shot");
  return new File([result], filename(tab.url, "md"), { type: "text/markdown" });
}

export async function screenshotFile(tab) {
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

export async function fullScreenshotFile(tab, onProgress) {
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
    if (estTiles > 1) onProgress?.(`Capturing full page (1/${estTiles})…`);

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
      onProgress?.(`Capturing full page (${tiles.length + 1}/${totalEst})…`);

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

export async function selectionText(tab) {
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readSelection });
  const main = results.find(item => item.frameId === 0)?.result;
  const selections = (main?.child ? results.map(item => item.result) : [main]).filter(item => item?.text);
  const data = selections.find(item => item.focused) || (selections.length === 1 && selections[0]);
  if (!data) throw new Error("Highlight text on the page first");
  return formatSelectionMarkdown(data);
}
