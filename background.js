// Tab IDs are session-scoped. Do not leave conversation URLs on disk.
chrome.tabs.onRemoved.addListener(id => {
  chrome.storage.session.remove([`${id}:active`, `${id}:gemini`, `${id}:chatgpt`]);
});

// Dynamic rules survive worker shutdown. Install atomically with this unpacked
// copy's ID; no static rules apply to third-party frames or login domains.
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  const rules = await (await fetch(chrome.runtime.getURL("rules.json"))).json();
  const addRules = rules.map(({ id, origin, header }) => ({
    id,
    condition: {
      initiatorDomains: [chrome.runtime.id],
      urlFilter: `|${origin}/`,
      resourceTypes: ["sub_frame"],
    },
    action: {
      type: "modifyHeaders",
      // DNR cannot edit one directive. Preserve Gemini's CSP; limit the
      // replacement ChatGPT frame policy to the extension's own origin.
      responseHeaders: [header === "content-security-policy"
        ? { header, operation: "set", value: `frame-ancestors ${self.location.origin}` }
        : { header, operation: "remove" }],
    },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: addRules.map(rule => rule.id),
    addRules,
  });
});
