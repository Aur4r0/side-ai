(() => {
  const panel = chrome.runtime.getURL("").slice(0, -1);
  if (self === top || location.ancestorOrigins[0] !== panel || globalThis.sideAIBridge) return;
  globalThis.sideAIBridge = true;

  const isChatGPT = location.hostname === "chatgpt.com";
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const notify = data => parent.postMessage(data, panel);

  // Re-query on every operation: both SPAs replace the composer on navigation.
  function composer() {
    const selector = isChatGPT
      ? '.ProseMirror[contenteditable="true"], #prompt-textarea[contenteditable="true"], textarea#prompt-textarea'
      : 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"]';
    const container = isChatGPT ? "form" : "input-container";
    const editor = [...document.querySelectorAll(selector)].find(el => el.closest(container) && el.getClientRects().length);
    if (!editor) return null;
    const root = editor.closest(container);
    const inputs = [...root.querySelectorAll('input[type="file"]:not(:disabled)')];
    const picker = isChatGPT
      ? inputs.find(input => input.multiple && !input.accept)
      : inputs.find(input => input.accept.includes(".md"));
    const image = isChatGPT ? picker : inputs.find(input => input.accept.includes("image/")) || picker;
    const chips = root.querySelectorAll(isChatGPT
      ? '[class~="group/composer-attachment"], [data-testid="file-thumbnail"]'
      : 'uploader-file-preview, .file-preview-chip').length;
    return { editor, picker, image, chips };
  }

  function isHome() {
    return isChatGPT ? location.pathname === "/" : /^\/app\/?$/.test(location.pathname);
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
    const deadline = Date.now() + 3800;
    do {
      await wait(120);
      const current = composer();
      if (current && current.chips > view.chips) {
        if (!automatic) current.editor.focus();
        return;
      }
    } while (Date.now() < deadline);
    throw new Error("Attachment not confirmed — check the composer");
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
      else if (action === "attach-file") await attachFile(view, file, automatic);
      else return;
      reply({ ok: true });
    } catch (error) {
      reply({ ok: false, error: error.message });
    }
  });

  // Navigation API observes pushState/replaceState across isolated worlds.
  // Patching history here would only intercept this content script's calls.
  let lastUrl;
  function reportUrl() {
    const url = location.origin + location.pathname;
    if (url === lastUrl) return;
    lastUrl = url;
    notify({ type: "SIDE_AI_URL_CHANGED", url });
  }
  if (window.navigation) navigation.addEventListener("currententrychange", reportUrl);
  else setInterval(reportUrl, 1000);
  window.addEventListener("popstate", reportUrl);
  window.addEventListener("pagehide", () => notify({ type: "SIDE_AI_LEAVING" }));
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      notify({ type: "SIDE_AI_READY" });
      lastUrl = null;
      reportUrl();
    }
  });
  notify({ type: "SIDE_AI_READY" });
  reportUrl();
})();
