/**
 * Focus Guard — MV3 service worker
 * Source of truth: chrome.storage.local { focusActive, blockedSites, endTime, dashboardUrl }
 * Blocking: webNavigation.onBeforeNavigate → tabs.update → irritation.html
 */

const STORAGE_KEYS = {
  focusActive: "focusActive",
  blockedSites: "blockedSites",
  endTime: "endTime",
  dashboardUrl: "dashboardUrl",
  sessionAttempts: "sessionIrritationAttempts",
};

const ALARM_END = "focusGuardSessionEnd";
const ALARM_TICK = "focusGuardTick";

/** @returns {Promise<{focusActive:boolean,blockedSites:string[],endTime:number,dashboardUrl:string,sessionAttempts:number}>} */
async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.focusActive,
    STORAGE_KEYS.blockedSites,
    STORAGE_KEYS.endTime,
    STORAGE_KEYS.dashboardUrl,
    STORAGE_KEYS.sessionAttempts,
  ]);
  return {
    focusActive: Boolean(data[STORAGE_KEYS.focusActive]),
    blockedSites: Array.isArray(data[STORAGE_KEYS.blockedSites])
      ? data[STORAGE_KEYS.blockedSites]
      : [],
    endTime: Number(data[STORAGE_KEYS.endTime]) || 0,
    dashboardUrl: typeof data[STORAGE_KEYS.dashboardUrl] === "string"
      ? data[STORAGE_KEYS.dashboardUrl]
      : "",
    sessionAttempts: Number(data[STORAGE_KEYS.sessionAttempts]) || 0,
  };
}

async function persistState(partial) {
  await chrome.storage.local.set(partial);
}

/**
 * Normalize user/site string to comparable host fragment (no www).
 * @param {string} raw
 */
function normalizeSiteToken(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split(":")[0];
}

/**
 * @param {string} hostname
 * @param {string[]} blockedList normalized tokens like "instagram.com"
 */
function hostnameMatchesBlocklist(hostname, blockedList) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  for (const token of blockedList) {
    const b = token.toLowerCase().replace(/^www\./, "");
    if (!b) continue;
    if (host === b || host.endsWith("." + b)) return true;
  }
  return false;
}

function isExtensionUrl(url) {
  return url.startsWith(`chrome-extension://${chrome.runtime.id}/`);
}

async function sessionExpiredCleanup() {
  await persistState({
    [STORAGE_KEYS.focusActive]: false,
    [STORAGE_KEYS.blockedSites]: [],
    [STORAGE_KEYS.endTime]: 0,
    [STORAGE_KEYS.sessionAttempts]: 0,
    [STORAGE_KEYS.dashboardUrl]: "",
  });
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
}

/**
 * If timer elapsed, deactivate focus. Returns true if session is still enforcing.
 */
async function ensureSessionStillValid() {
  const s = await getState();
  if (!s.focusActive) return false;
  if (Date.now() >= s.endTime) {
    await sessionExpiredCleanup();
    return false;
  }
  return true;
}

async function handleSetFocus(message, sendResponse) {
  const { sites, endTime, dashboardUrl } = message;
  if (typeof endTime !== "number" || endTime <= Date.now()) {
    sendResponse({ ok: false, error: "Invalid or past endTime" });
    return;
  }
  const list = Array.isArray(sites)
    ? sites.map(normalizeSiteToken).filter(Boolean)
    : [];
  if (!list.length) {
    sendResponse({ ok: false, error: "No sites provided" });
    return;
  }

  const msLeft = Math.max(0, endTime - Date.now());
  await persistState({
    [STORAGE_KEYS.focusActive]: true,
    [STORAGE_KEYS.blockedSites]: list,
    [STORAGE_KEYS.endTime]: endTime,
    [STORAGE_KEYS.dashboardUrl]:
      typeof dashboardUrl === "string" ? dashboardUrl : "",
    [STORAGE_KEYS.sessionAttempts]: 0,
  });

  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.create(ALARM_END, { when: endTime });

  // Coarse periodic wake-up so long-lived tabs still release when the timer fires
  await chrome.alarms.clear(ALARM_TICK);
  chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });

  sendResponse({ ok: true, endTime });
}

function externalMessageHandler(message, sender, sendResponse) {
  if (!message || typeof message.type !== "string") {
    sendResponse({ ok: false, error: "Bad message" });
    return;
  }
  if (message.type === "PING") {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
    return;
  }
  if (message.type === "SET_FOCUS" && message.value === true) {
    handleSetFocus(message, sendResponse);
    return true;
  }
  if (message.type === "GET_STATUS") {
    (async () => {
      await ensureSessionStillValid();
      const s = await getState();
      const active = s.focusActive && Date.now() < s.endTime;
      sendResponse({
        ok: true,
        focusActive: active,
        endTime: s.endTime,
        blockedSites: s.blockedSites,
      });
    })();
    return true;
  }
  sendResponse({ ok: false, error: "Unknown type" });
}

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  return externalMessageHandler(message, sender, sendResponse);
});

// Internal messages from irritation page / popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "GET_STATUS") {
    (async () => {
      await ensureSessionStillValid();
      const s = await getState();
      const active = s.focusActive && Date.now() < s.endTime;
      sendResponse({
        ok: true,
        focusActive: active,
        endTime: s.endTime,
        blockedSites: s.blockedSites,
      });
    })();
    return true;
  }
  if (message?.type === "INCREMENT_IRRITATION") {
    (async () => {
      const s = await getState();
      const next = (s.sessionAttempts || 0) + 1;
      await persistState({ [STORAGE_KEYS.sessionAttempts]: next });
      sendResponse({ ok: true, sessionAttempts: next });
    })();
    return true;
  }
  if (message?.type === "RESET_IRRITATION_ATTEMPTS") {
    persistState({ [STORAGE_KEYS.sessionAttempts]: 0 }).then(() =>
      sendResponse({ ok: true })
    );
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_END || alarm.name === ALARM_TICK) {
    ensureSessionStillValid();
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureSessionStillValid();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureSessionStillValid();
});

/**
 * Redirect blocked navigations to the irritation flow.
 */
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const url = details.url || "";
  if (!url.startsWith("http://") && !url.startsWith("https://")) return;
  if (isExtensionUrl(url)) return;

  const still = await ensureSessionStillValid();
  if (!still) return;

  const s = await getState();
  let hostname = "";
  try {
    hostname = new URL(url).hostname;
  } catch {
    return;
  }

  if (!hostnameMatchesBlocklist(hostname, s.blockedSites)) return;

  const target = encodeURIComponent(url);
  const irritation = chrome.runtime.getURL(
    `irritation.html?target=${target}&ts=${Date.now()}`
  );

  try {
    await chrome.tabs.update(details.tabId, { url: irritation });
  } catch (e) {
    // Tab may have closed; ignore
  }
});
