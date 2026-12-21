const PROVIDER_IDS = ["gemini", "chatgpt", "claude", "deepseek"];

// Tab IDs are session-scoped. Do not leave conversation URLs on disk.
chrome.tabs.onRemoved.addListener(id => {
  chrome.storage.session.remove([`${id}:active`, ...PROVIDER_IDS.map(provider => `${id}:${provider}`)]);
});

// Dynamic rules survive worker shutdown. Install atomically with this unpacked
// copy's ID; no static rules apply to third-party frames or login domains.
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  const rules = await (await fetch(chrome.runtime.getURL("rules.json"))).json();
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = rules.map(({ id, origin, headers }) => ({
    id,
    condition: {
      initiatorDomains: [chrome.runtime.id],
      urlFilter: `|${origin}/`,
      resourceTypes: ["sub_frame"],
    },
    action: {
      type: "modifyHeaders",
      // DNR cannot edit one CSP directive. Remove X-Frame-Options where sent,
      // and limit any replacement frame-ancestors policy to this extension origin.
      responseHeaders: headers.map(header => (header === "content-security-policy"
        ? { header, operation: "set", value: `frame-ancestors ${self.location.origin}` }
        : { header, operation: "remove" })),
    },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map(rule => rule.id),
    addRules,
  });
});
