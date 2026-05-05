'use strict';

// tabId → Port (DevTools panel connection)
var devtoolsPorts = new Map();

// tabId → last URL that triggered a clear — used to suppress double-clears on
// same-path redirects (e.g. hookah.com strips ?q=...&filter=... after mount).
var lastClearUrls = new Map();

function storageKey(tabId) {
  return 'tab_events_' + tabId;
}

async function getTabEvents(tabId) {
  var key = storageKey(tabId);
  var result = await chrome.storage.local.get(key);
  return result[key] || [];
}

async function setTabEvents(tabId, events) {
  var key = storageKey(tabId);
  await chrome.storage.local.set({ [key]: events });
}

async function updateBadge(tabId, events) {
  var distinct = new Set(events.map(function (e) { return e.eventName; }));
  var count = distinct.size;
  try {
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : '', tabId: tabId });
    chrome.action.setBadgeBackgroundColor({ color: '#FA7300', tabId: tabId });
  } catch (_) {
    // Badge update fails when tab is not active — safe to ignore
  }
}

function sendToPanel(tabId, message) {
  var port = devtoolsPorts.get(tabId);
  if (!port) return;
  try {
    port.postMessage(message);
  } catch (_) {
    devtoolsPorts.delete(tabId);
  }
}

// DevTools panel connections
chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== 'devtools-panel') return;

  var tabId = null;

  port.onMessage.addListener(async function (msg) {
    if (msg.type === 'INIT') {
      tabId = msg.tabId;
      devtoolsPorts.set(tabId, port);
    } else if (msg.type === 'GET_EVENTS') {
      var events = await getTabEvents(tabId);
      port.postMessage({ type: 'EVENTS_LIST', events: events });
    } else if (msg.type === 'CLEAR_EVENTS') {
      await setTabEvents(tabId, []);
      await updateBadge(tabId, []);
      port.postMessage({ type: 'EVENTS_CLEARED' });
    }
  });

  port.onDisconnect.addListener(function () {
    if (tabId) devtoolsPorts.delete(tabId);
  });
});

// All runtime messages (panel polls + content.js events) — single listener to avoid
// Chrome's multi-listener sendResponse race where one listener's `return true` can be
// overridden by a second listener's implicit `return undefined`.
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {

  // Panel polling
  if (msg.type === 'PANEL_GET_EVENTS') {
    getTabEvents(msg.tabId).then(function (events) {
      sendResponse({ events: events });
    });
    return true;
  }
  if (msg.type === 'PANEL_CLEAR_EVENTS') {
    setTabEvents(msg.tabId, []).then(function () {
      updateBadge(msg.tabId, []);
      sendResponse({ ok: true });
    });
    return true;
  }

  // Content script events
  if (msg.source !== 'commerce-storefront-debugger') return;

  var tabId = sender.tab && sender.tab.id;
  if (!tabId) return;

  if (msg.type === 'EVENT_CAPTURED') {
    (async function () {
      var events = await getTabEvents(tabId);
      var event = Object.assign({}, msg.payload, { tabId: tabId });
      events.push(event);
      await setTabEvents(tabId, events);
      await updateBadge(tabId, events);
      sendToPanel(tabId, { type: 'EVENT_CAPTURED', event: event });
    }());
  } else if (msg.type === 'SDK_DETECTED') {
    var sdkVersion = msg.payload && msg.payload.sdkVersion || null;
    var sdkStore = { ['sdk_status_' + tabId]: 'detected' };
    if (sdkVersion) sdkStore['sdk_version_' + tabId] = sdkVersion;
    chrome.storage.local.set(sdkStore);
    sendToPanel(tabId, { type: 'SDK_DETECTED', timestamp: msg.payload.timestamp, sdkVersion: sdkVersion });
  } else if (msg.type === 'SDK_NOT_FOUND') {
    chrome.storage.local.set({ ['sdk_status_' + tabId]: 'not-found' });
    sendToPanel(tabId, { type: 'SDK_NOT_FOUND' });
  } else if (msg.type === 'SPA_NAVIGATION') {
    sendToPanel(tabId, { type: 'SPA_NAVIGATION', url: msg.payload.url });
  }
});

// Clear per-tab data on navigation (new page load).
// changeInfo.url is only present when the tab URL itself changed (not on reload).
// We skip the clear when the new URL has the same hostname+pathname as the URL
// that triggered the last clear — this prevents a second wipe caused by the page
// redirecting from a search-result URL (with ?q=...&filter=...) to the clean PDP URL.
chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
  if (changeInfo.status !== 'loading') return;

  var newUrl = changeInfo.url; // defined only when URL changed (absent on reload)
  if (newUrl) {
    var lastUrl = lastClearUrls.get(tabId);
    if (lastUrl) {
      try {
        var last = new URL(lastUrl);
        var next = new URL(newUrl);
        if (last.hostname === next.hostname && last.pathname === next.pathname) {
          lastClearUrls.set(tabId, newUrl);
          return; // same-page redirect (query params stripped) — keep existing events
        }
      } catch (_) {}
    }
    lastClearUrls.set(tabId, newUrl);
  }

  var reloadedAt = Date.now();
  chrome.storage.local.remove([storageKey(tabId), 'sdk_status_' + tabId, 'sdk_version_' + tabId]);
  sendToPanel(tabId, { type: 'TAB_RELOADED', timestamp: reloadedAt });
});

// Cleanup on tab close
chrome.tabs.onRemoved.addListener(async function (tabId) {
  await chrome.storage.local.remove([storageKey(tabId), 'sdk_status_' + tabId, 'sdk_version_' + tabId]);
  devtoolsPorts.delete(tabId);
  lastClearUrls.delete(tabId);
});
