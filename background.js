import { PROVIDER_IDS } from "./providers.js";

// Tab and window IDs are session-scoped. Do not leave conversation URLs or drafts on disk.
chrome.tabs.onRemoved.addListener(id => {
  chrome.storage.session.remove([`${id}:active`, ...PROVIDER_IDS.map(provider => `${id}:${provider}`)]);
});
chrome.windows.onRemoved.addListener(id => {
  chrome.storage.session.remove([
    `win:${id}:active`,
    ...PROVIDER_IDS.flatMap(provider => [`win:${id}:${provider}`, `draft:${id}:${provider}`]),
  ]);
});

// Dynamic rules survive worker shutdown. Install atomically with this unpacked
// copy's ID; no static rules apply to third-party frames or login domains.
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  const rules = await (await fetch(chrome.runtime.getURL("rules.json"))).json();
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = rules.map(({ id, origin, headers, allowSelfInitiator }) => {
    const host = new URL(origin).hostname;
    const initiatorDomains = allowSelfInitiator ? [chrome.runtime.id, host] : [chrome.runtime.id];
    const frameAncestors = allowSelfInitiator
      ? `frame-ancestors 'self' ${self.location.origin}`
      : `frame-ancestors ${self.location.origin}`;
    return {
      id,
      condition: {
        initiatorDomains,
        urlFilter: `|${origin}/`,
        resourceTypes: ["sub_frame"],
      },
      action: {
        type: "modifyHeaders",
        // DNR cannot edit one CSP directive. Remove X-Frame-Options where sent,
        // and limit any replacement frame-ancestors policy to this extension origin
        // (plus 'self' when a provider's own iframe self-navigations need to survive).
        responseHeaders: headers.map(header => (header === "content-security-policy"
          ? { header, operation: "set", value: frameAncestors }
          : { header, operation: "remove" })),
      },
    };
  });
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map(rule => rule.id),
    addRules,
  });
});
