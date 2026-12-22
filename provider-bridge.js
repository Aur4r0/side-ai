(() => {
  const panel = chrome.runtime.getURL("").slice(0, -1);
  if (self === top || location.ancestorOrigins[0] !== panel || globalThis.sideAIBridge) return;
  globalThis.sideAIBridge = true;

  // Centralized per-provider DOM selectors and home-route checks.
  const PROVIDER_CONFIGS = {
    "gemini.google.com": {
      editorSelector: 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"]',
      containerSelector: "input-container",
      fileInputScope: "container",
      pickFileInput: inputs => inputs.find(input => input.accept.includes(".md")),
      pickImageInput: (inputs, picker) => inputs.find(input => input.accept.includes("image/")) || picker,
      chipSelector: "uploader-file-preview, .file-preview-chip",
      isHome: pathname => /^\/(?:u\/\d+\/)?app\/?$/.test(pathname),
    },
    "chatgpt.com": {
      editorSelector: '.ProseMirror[contenteditable="true"], #prompt-textarea[contenteditable="true"], textarea#prompt-textarea',
      containerSelector: "form",
      fileInputScope: "container",
      pickFileInput: inputs => inputs.find(input => input.multiple && !input.accept),
      pickImageInput: (_inputs, picker) => picker,
      chipSelector: '[class~="group/composer-attachment"], [data-testid="file-thumbnail"]',
      isHome: pathname => pathname === "/",
    },
    "claude.ai": {
      editorSelector: '[data-testid="chat-input"][contenteditable="true"], .ProseMirror[contenteditable="true"][role="textbox"]',
      containerSelector: 'fieldset[data-cds="ChatComposer"], form',
      fileInputScope: "document",
      pickFileInput: inputs => inputs.find(input => input.multiple) || inputs[0],
      pickImageInput: (_inputs, picker) => picker,
      chipSelector: '[data-testid="file-thumbnail"], [data-cds-attachment]',
      isHome: pathname => /^\/(new)?\/?$/.test(pathname),
    },
    "chat.deepseek.com": {
      editorSelector: 'textarea.ds-scroll-area, textarea[name="search"], textarea',
      containerSelector: "#root",
      fileInputScope: "container",
      pickFileInput: inputs => inputs.find(input => input.multiple) || inputs[0],
      pickImageInput: (_inputs, picker) => picker,
      chipSelector: '.ds-animated-size-item > div[tabindex="0"]',
      isHome: pathname => pathname === "/",
    },
  };

  const config = PROVIDER_CONFIGS[location.hostname];
  if (!config) return;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const notify = data => parent.postMessage(data, panel);

  // Re-query on every operation: SPAs replace the composer on navigation.
  function composer() {
    const editor = [...document.querySelectorAll(config.editorSelector)]
      .find(el => el.closest(config.containerSelector) && el.getClientRects().length);
    if (!editor) return null;
    const root = editor.closest(config.containerSelector);
    const inputRoot = config.fileInputScope === "document" ? document : root;
    const inputs = [...inputRoot.querySelectorAll('input[type="file"]:not(:disabled)')];
    const picker = config.pickFileInput(inputs) || null;
    const image = config.pickImageInput(inputs, picker) || null;
    const chips = root.querySelectorAll(config.chipSelector).length;
    return { editor, root, picker, image, chips };
  }

  function readDraft(editor) {
    if (!editor) return "";
    const raw = editor instanceof HTMLTextAreaElement ? editor.value : editor.innerText;
    return (raw || "").replace(/\r\n?/g, "\n").trim();
  }

  function isHome() {
    return config.isHome(location.pathname);
  }

  async function insertText(editor, text) {
    editor.focus();
    if (editor instanceof HTMLTextAreaElement) {
      editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, "end");
      editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      return;
    }
    // Paste through the editor's own schema instead of changing its innerHTML.
    const selection = getSelection();
    selection.selectAllChildren(editor.lastElementChild || editor);
    selection.collapseToEnd();
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const before = editor.textContent;
    const unhandled = editor.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData,
    }));
    if (unhandled && editor.textContent === before) document.execCommand("insertText", false, text);
    await wait(100);
    if (!editor.isConnected || editor.textContent === before) throw new Error("Could not insert text — try again");
  }

  async function attachFile(view, file, automatic) {
    const input = file.type === "image/png" ? view.image : view.picker;
    if (!input) throw new Error("File upload unavailable — check your chat");
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.value = "";
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    // Never retry an unconfirmed upload by pasting or dropping it: a slow
    // preview could otherwise deliver the same page two or three times.
    // Confirm attachment via MutationObserver on the composer root (with a
    // periodic fallback check and hard 3.8s timeout).
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (ok, err) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearInterval(interval);
        clearTimeout(timeout);
        if (ok) resolve();
        else reject(err);
      };
      const check = () => {
        const current = composer();
        if (current && current.chips > view.chips) {
          if (!automatic) current.editor.focus();
          done(true);
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(view.root || document.body, { childList: true, subtree: true, attributes: true });
      const interval = setInterval(check, 300);
      const timeout = setTimeout(() => done(false, new Error("Attachment not confirmed — check the composer")), 3800);
      check();
    });
  }

  window.addEventListener("message", async event => {
    if (event.origin !== panel || event.source !== parent || event.data?.type !== "SIDE_AI_CMD") return;
    const { action, requestId, file, text, automatic } = event.data;
    const reply = payload => notify({ type: "SIDE_AI_RESULT", requestId, ...payload });
    try {
      if (action === "get-url") return reply({ ok: true, url: location.href });
      const view = composer();
      if (action === "ping") {
        return reply({ ok: true, ready: !!view && (!file || !!(view.picker && view.image)), home: isHome() });
      }
      if (!view) throw new Error("Composer not ready — try again");
      if (automatic && !isHome()) throw new Error("Chat changed");
      if (action === "insert-text") await insertText(view.editor, text);
      else if (action === "restore-draft") {
        if (!readDraft(view.editor) && text) await insertText(view.editor, text);
      } else if (action === "attach-file") await attachFile(view, file, automatic);
      else return;
      reply({ ok: true });
    } catch (error) {
      reply({ ok: false, error: error.message });
    }
  });

  // Detect the provider's actual rendered theme (dark/light) so the side panel
  // dock matches the active AI page even when it differs from OS appearance.
  let lastTheme;
  function detectTheme() {
    for (const el of [document.body, document.documentElement, document.querySelector("main"), document.getElementById("root")]) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const match = bg?.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/);
      if (!match) continue;
      const alpha = match[4] === undefined ? 1 : parseFloat(match[4]);
      if (alpha < 0.5) continue;
      const lum = 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
      return lum < 140 ? "dark" : "light";
    }
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function reportTheme() {
    const theme = detectTheme();
    if (theme === lastTheme) return;
    lastTheme = theme;
    notify({ type: "SIDE_AI_THEME", theme });
  }

  const themeObserver = new MutationObserver(reportTheme);
  for (const target of [document.documentElement, document.body]) {
    if (target) {
      themeObserver.observe(target, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme", "data-color-scheme", "data-mode"],
      });
    }
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", reportTheme);

  // Track unsent composer drafts in memory so closing/reopening the side panel
  // (Cmd+B / Ctrl+B) can restore typed text if the provider clears it.
  let lastDraft = "";
  let draftTimer = 0;
  function reportDraft() {
    clearTimeout(draftTimer);
    draftTimer = 0;
    const view = composer();
    if (!view) return;
    const text = readDraft(view.editor).slice(0, 20000);
    if (text === lastDraft) return;
    lastDraft = text;
    notify({ type: "SIDE_AI_DRAFT", text });
  }
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(reportDraft, 250);
  }
  document.addEventListener("input", scheduleDraft, true);
  document.addEventListener("keyup", event => {
    if (event.key === "Enter" || event.key === "Backspace" || event.key === "Delete") scheduleDraft();
  }, true);

  // Navigation API observes pushState/replaceState across isolated worlds.
  // Patching history here would only intercept this content script's calls.
  let lastUrl;
  function reportUrl() {
    const url = location.origin + location.pathname;
    if (url === lastUrl) return;
    lastUrl = url;
    notify({ type: "SIDE_AI_URL_CHANGED", url });
  }
  function flushState() {
    reportUrl();
    reportDraft();
  }
  if (window.navigation) navigation.addEventListener("currententrychange", reportUrl);
  else setInterval(reportUrl, 1000);
  window.addEventListener("popstate", reportUrl);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushState();
  });
  window.addEventListener("pagehide", () => {
    flushState();
    notify({ type: "SIDE_AI_LEAVING" });
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      notify({ type: "SIDE_AI_READY" });
      lastUrl = null;
      lastTheme = null;
      reportUrl();
      reportTheme();
    }
  });
  notify({ type: "SIDE_AI_READY" });
  reportUrl();
  reportTheme();
  setTimeout(reportTheme, 500);
})();
