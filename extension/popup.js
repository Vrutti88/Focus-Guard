/**
 * Read-only popup: reinforces that focus cannot be toggled off from the UI.
 */

function formatRemaining(ms) {
  if (ms <= 0) return "0:00";
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function render(status) {
  const statusLine = document.getElementById("statusLine");
  const pill = document.getElementById("pill");
  const detail = document.getElementById("detail");

  if (!status?.ok) {
    statusLine.textContent = "Could not read extension state.";
    pill.textContent = "Unknown";
    detail.textContent = "";
    return;
  }

  if (status.focusActive) {
    statusLine.textContent = "A focus session is currently enforcing blocks.";
    pill.textContent = `Active · ${formatRemaining(status.endTime - Date.now())} left`;
    pill.classList.add("pill--on");
    detail.textContent = `Ends at: ${new Date(status.endTime).toLocaleString()}`;
  } else {
    statusLine.textContent = "No active focus session.";
    pill.textContent = "Inactive";
    pill.classList.remove("pill--on");
    detail.textContent = "Start a session from your Focus Guard dashboard.";
  }
}

chrome.runtime.sendMessage({ type: "GET_STATUS" }, (resp) => {
  render(resp);
});
