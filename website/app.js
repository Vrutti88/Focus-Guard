/**
 * Focus Guard dashboard
 * Communicates with the extension via chrome.runtime.sendMessage(extensionId, …)
 * when the page origin matches externally_connectable rules in the extension manifest.
 */

const LS_EXTENSION_ID = "focusGuard.extensionId";
const LS_MIRROR = "focusGuard.sessionMirror";

const DEFAULT_SITES = [
  "instagram.com",
  "snapchat.com",
  "reddit.com",
  "discord.com",
  "x.com",
  "twitter.com",
  "facebook.com",
  "tiktok.com",
  "twitch.tv",
  "youtube.com",
  "netflix.com",
  "hulu.com",
  "steamcommunity.com",
  "roblox.com",
].join(", ");

const els = {
  extStatus: document.getElementById("extStatus"),
  setupPanel: document.getElementById("setupPanel"),
  activePanel: document.getElementById("activePanel"),
  extensionIdInput: document.getElementById("extensionIdInput"),
  sitesInput: document.getElementById("sitesInput"),
  durationInput: document.getElementById("durationInput"),
  startBtn: document.getElementById("startBtn"),
  extWarning: document.getElementById("extWarning"),
  countdown: document.getElementById("countdown"),
  endsAt: document.getElementById("endsAt"),
  siteChips: document.getElementById("siteChips"),
};

/** @type {number | null} */
let uiTimer = null;
/** @type {number | null} */
let pollTimer = null;
/** @type {number | null} */
let activeEndTime = null;

function getExtensionId() {
  const raw = (els.extensionIdInput.value || "").trim();
  return raw;
}

function saveExtensionId() {
  const id = getExtensionId();
  if (id) localStorage.setItem(LS_EXTENSION_ID, id);
}

function loadExtensionId() {
  const saved = localStorage.getItem(LS_EXTENSION_ID) || "";
  els.extensionIdInput.value = saved;
}

function saveMirror(payload) {
  localStorage.setItem(LS_MIRROR, JSON.stringify(payload));
}

function readMirror() {
  try {
    const raw = localStorage.getItem(LS_MIRROR);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clearMirror() {
  localStorage.removeItem(LS_MIRROR);
}

function setExtStatus(state, text) {
  els.extStatus.dataset.state = state;
  els.extStatus.textContent = text;
}

/**
 * @param {string} extensionId
 * @param {any} message
 * @returns {Promise<any>}
 */
function sendToExtension(extensionId, message) {
  return new Promise((resolve) => {
    if (!extensionId || typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      resolve({ ok: false, error: "chrome.runtime unavailable" });
      return;
    }
    try {
      chrome.runtime.sendMessage(extensionId, message, (resp) => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ ok: false, error: err.message || String(err) });
        else resolve(resp);
      });
    } catch (e) {
      resolve({ ok: false, error: String(e) });
    }
  });
}

function parseSites(text) {
  return text
    .split(/[\n,]+/g)
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .split("/")[0]
        .split(":")[0]
    )
    .filter(Boolean);
}

function formatCountdown(ms) {
  if (ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function renderChips(sites) {
  els.siteChips.innerHTML = "";
  for (const s of sites.slice(0, 24)) {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = s;
    els.siteChips.appendChild(span);
  }
  if (sites.length > 24) {
    const more = document.createElement("span");
    more.className = "chip";
    more.textContent = `+${sites.length - 24} more`;
    els.siteChips.appendChild(more);
  }
}

function showActiveUi(endTime, sites) {
  const already =
    activeEndTime === endTime && !els.activePanel.hidden && uiTimer !== null;
  activeEndTime = endTime;

  els.setupPanel.hidden = true;
  els.activePanel.hidden = false;
  els.startBtn.disabled = true;
  renderChips(sites);
  els.endsAt.textContent = `Ends at ${new Date(endTime).toLocaleString()}`;

  if (already) return;

  if (uiTimer) window.clearInterval(uiTimer);
  const tick = () => {
    const left = endTime - Date.now();
    els.countdown.textContent = formatCountdown(left);
    if (left <= 0) {
      window.clearInterval(uiTimer);
      uiTimer = null;
      activeEndTime = null;
      onLocalTimerCompleted();
    }
  };
  tick();
  uiTimer = window.setInterval(tick, 250);
}

function showSetupUi() {
  if (uiTimer) window.clearInterval(uiTimer);
  uiTimer = null;
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = null;
  activeEndTime = null;

  els.setupPanel.hidden = false;
  els.activePanel.hidden = true;
  els.startBtn.disabled = false;
  els.countdown.textContent = "0:00";
  els.endsAt.textContent = "";
  els.siteChips.innerHTML = "";
}

async function probeExtension() {
  const id = getExtensionId();
  if (!id) {
    setExtStatus("warn", "Extension: set your extension ID");
    els.extWarning.hidden = false;
    return { ok: false };
  }

  const ping = await sendToExtension(id, { type: "PING" });
  if (!ping?.ok) {
    setExtStatus("bad", "Extension: not reachable");
    els.extWarning.hidden = false;
    return { ok: false, id };
  }

  setExtStatus("ok", "Extension: connected");
  els.extWarning.hidden = true;
  return { ok: true, id };
}

async function syncFromExtension() {
  const id = getExtensionId();
  if (!id) return;
  const status = await sendToExtension(id, { type: "GET_STATUS" });
  if (!status?.ok) return;

  if (status.focusActive && Date.now() < status.endTime) {
    saveMirror({ endTime: status.endTime, sites: status.blockedSites || [] });
    showActiveUi(status.endTime, status.blockedSites || []);
    startPollingWhileActive();
  } else {
    clearMirror();
    showSetupUi();
  }
}

async function onLocalTimerCompleted() {
  await syncFromExtension();
}

function startPollingWhileActive() {
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(() => {
    syncFromExtension();
  }, 5000);
}

async function startFocus() {
  saveExtensionId();
  const probe = await probeExtension();
  if (!probe.ok) return;

  const sites = parseSites(els.sitesInput.value);
  if (!sites.length) {
    window.alert("Add at least one domain to block.");
    return;
  }

  const minutes = Number(els.durationInput.value);
  if (!Number.isFinite(minutes) || minutes < 5) {
    window.alert("Use a duration of at least 5 minutes.");
    return;
  }

  const endTime = Date.now() + Math.floor(minutes * 60 * 1000);
  const dashboardUrl = `${window.location.origin}${window.location.pathname}`;

  const id = getExtensionId();
  const resp = await sendToExtension(id, {
    type: "SET_FOCUS",
    value: true,
    sites,
    endTime,
    dashboardUrl,
  });

  if (!resp?.ok) {
    window.alert(resp?.error || "The extension rejected this session. Check inputs and try again.");
    return;
  }

  saveMirror({ endTime: resp.endTime || endTime, sites });
  showActiveUi(resp.endTime || endTime, sites);
  startPollingWhileActive();
}

function wireEvents() {
  els.extensionIdInput.addEventListener("change", () => {
    saveExtensionId();
    probeExtension();
  });

  els.startBtn.addEventListener("click", () => {
    void startFocus();
  });
}

async function boot() {
  els.sitesInput.value = DEFAULT_SITES;
  loadExtensionId();
  wireEvents();

  const probe = await probeExtension();
  if (!probe.ok) {
    // Still attempt to reflect any mirror for UX, but warn clearly.
    const mirror = readMirror();
    if (mirror?.endTime && Date.now() < mirror.endTime) {
      setExtStatus("warn", "Extension: not reachable · showing cached timer");
      showActiveUi(mirror.endTime, mirror.sites || []);
      startPollingWhileActive();
    }
    return;
  }

  await syncFromExtension();
}

boot();
