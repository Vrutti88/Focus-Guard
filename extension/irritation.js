/**
 * Irritation flow: friction before showing the "session still active" panel.
 * Does not unlock blocked destinations — hard focus boundary.
 */

(function () {
  const params = new URLSearchParams(window.location.search);
  const targetRaw = params.get("target");
  let attemptedHost = "";
  try {
    if (targetRaw) attemptedHost = new URL(decodeURIComponent(targetRaw)).hostname;
  } catch {
    attemptedHost = "";
  }

  const els = {
    badgeState: document.getElementById("badgeState"),
    title: document.getElementById("title"),
    subtitle: document.getElementById("subtitle"),
    challengePanel: document.getElementById("challengePanel"),
    questionText: document.getElementById("questionText"),
    hintText: document.getElementById("hintText"),
    delayRow: document.getElementById("delayRow"),
    delayValue: document.getElementById("delayValue"),
    answerInput: document.getElementById("answerInput"),
    errorText: document.getElementById("errorText"),
    submitBtn: document.getElementById("submitBtn"),
    successPanel: document.getElementById("successPanel"),
    remainingText: document.getElementById("remainingText"),
    goDashboardBtn: document.getElementById("goDashboardBtn"),
    targetHost: document.getElementById("targetHost"),
    card: document.querySelector(".card"),
  };

  if (els.targetHost) {
    els.targetHost.textContent = attemptedHost
      ? `Intercepted host: ${attemptedHost}`
      : "Intercepted navigation";
  }

  const QUESTIONS = [
    {
      q: "In one sentence, what specific output will you produce if you return to work right now?",
      hint: "Name a concrete artifact, not a mood.",
    },
    {
      q: "What is the smallest next action that moves your primary task forward?",
      hint: "Must start with a verb and include a measurable unit of progress.",
    },
    {
      q: "What will you sacrifice if you open the blocked app anyway (time, sleep, deadline)?",
      hint: "Be explicit; vague answers are rejected.",
    },
    {
      q: "Why is this focus block aligned with a goal you chose for yourself?",
      hint: "No platitudes — reference a real constraint or commitment.",
    },
    {
      q: "If a teammate saw your screen in 10 minutes, what evidence of focus would exist?",
      hint: "Describe visible proof, not intentions.",
    },
  ];

  function pickQuestion(seed) {
    const idx = Math.abs(seed) % QUESTIONS.length;
    return QUESTIONS[idx];
  }

  function meaningfulEnough(text, minLen) {
    const t = text.trim();
    if (t.length < minLen) return false;
    const words = t.split(/\s+/).filter(Boolean);
    if (words.length < 6) return false;
    // Reject mostly repeated characters
    const unique = new Set(t.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (unique.size < 6) return false;
    return true;
  }

  function formatRemaining(ms) {
    if (ms <= 0) return "0:00";
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  async function getStatus() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "GET_STATUS" }, (resp) => {
        if (chrome.runtime.lastError) resolve({ ok: false });
        else resolve(resp || { ok: false });
      });
    });
  }

  async function incrementIrritation() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "INCREMENT_IRRITATION" }, (resp) => {
        resolve(resp || { ok: false, sessionAttempts: 0 });
      });
    });
  }

  function shake() {
    els.card.classList.remove("card--shake");
    // reflow
    void els.card.offsetWidth;
    els.card.classList.add("card--shake");
  }

  async function boot() {
    const status = await getStatus();
    if (!status.ok || !status.focusActive) {
      els.badgeState.textContent = "Inactive";
      els.title.textContent = "Focus session is not active";
      els.subtitle.textContent =
        "If you still see this page, close the tab or return to your dashboard.";
      els.challengePanel.hidden = true;
      els.successPanel.hidden = false;
      els.remainingText.textContent = "";
      els.goDashboardBtn.onclick = () => {
        chrome.tabs.getCurrent((tab) => {
          if (tab?.id) chrome.tabs.update(tab.id, { url: "about:newtab" });
        });
      };
      return;
    }

    // Register an attempt for escalating difficulty
    const inc = await incrementIrritation();
    let attempts = Math.max(1, Number(inc.sessionAttempts) || 1);

    let minLen = Math.min(120, 28 + attempts * 10);
    let delaySec = Math.min(14, 5 + attempts * 2);

    const seed = (attemptedHost || "x").split("").reduce((a, c) => a + c.charCodeAt(0), 0);
    const picked = pickQuestion(seed + attempts);

    els.badgeState.textContent = "Focus protection";
    els.badgeState.classList.add("badge--live");
    els.challengePanel.hidden = false;
    els.successPanel.hidden = true;
    els.questionText.textContent = picked.q;
    els.hintText.textContent = `${picked.hint} Minimum length: ${minLen} characters.`;

    els.delayRow.hidden = false;
    els.submitBtn.disabled = true;
    els.answerInput.value = "";

    let cooldownTimer = null;

    function startCooldown(seconds) {
      els.delayRow.hidden = false;
      els.submitBtn.disabled = true;
      const started = Date.now();
      if (cooldownTimer) clearInterval(cooldownTimer);
      const tick = () => {
        const elapsed = (Date.now() - started) / 1000;
        const left = Math.max(0, seconds - elapsed);
        els.delayValue.textContent = `${left.toFixed(1)}s`;
        if (left <= 0) {
          els.submitBtn.disabled = false;
          els.delayRow.hidden = true;
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
      };
      tick();
      cooldownTimer = setInterval(tick, 100);
    }

    startCooldown(delaySec);

    els.submitBtn.onclick = async () => {
      els.errorText.textContent = "";
      const val = els.answerInput.value;
      if (!meaningfulEnough(val, minLen)) {
        els.errorText.textContent =
          "That response is too short, too vague, or too repetitive. Try again with more specificity.";
        shake();
        const bump = await incrementIrritation();
        attempts = Math.max(1, Number(bump.sessionAttempts) || attempts + 1);
        minLen = Math.min(140, minLen + 14);
        delaySec = Math.min(16, delaySec + 2);
        els.hintText.textContent = `${picked.hint} Minimum length: ${minLen} characters.`;
        els.answerInput.value = "";
        startCooldown(Math.min(6, 2 + Math.floor(attempts / 2)));
        return;
      }

      // Success path: still no access to blocked site
      els.challengePanel.hidden = true;
      els.successPanel.hidden = false;
      els.title.textContent = "Good. Now leave the bait behind.";
      els.subtitle.textContent =
        "Blocked destinations remain unavailable until your timer completes.";

      let poll = null;
      const updateRemaining = async () => {
        const s = await getStatus();
        if (!s.ok || !s.focusActive) {
          if (poll) clearInterval(poll);
          els.remainingText.textContent = "Focus session ended — you can browse normally.";
          els.goDashboardBtn.textContent = "Close tab";
          els.goDashboardBtn.onclick = () => {
            chrome.tabs.getCurrent((tab) => {
              if (tab?.id) chrome.tabs.remove(tab.id);
            });
          };
          return;
        }
        els.remainingText.textContent = `Time remaining: ${formatRemaining(s.endTime - Date.now())}`;
      };

      await updateRemaining();
      poll = setInterval(updateRemaining, 1000);

      els.goDashboardBtn.onclick = async () => {
        const dash =
          (await new Promise((resolve) => {
            chrome.storage.local.get(["dashboardUrl"], (obj) => resolve(obj.dashboardUrl));
          })) || "";
        const url = typeof dash === "string" && dash.startsWith("http") ? dash : "about:newtab";
        chrome.tabs.getCurrent((tab) => {
          if (tab?.id) chrome.tabs.update(tab.id, { url });
        });
      };
    };
  }

  boot();
})();
