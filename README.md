# Focus Guard

Focus Guard is a small full-stack system made of:

- A **local dashboard website** where you configure blocked domains and a duration, then start a timed focus session.
- A **Chrome extension (Manifest V3)** that stores `focusActive`, `blockedSites`, and `endTime` in `chrome.storage.local`, intercepts navigations, and routes blocked hosts to an **irritation** page.

The extension is the enforcement layer. The website is a controller UI. There is **no “End focus”** control by design.

## Repository layout

- `website/` — static dashboard (`index.html`, `styles.css`, `app.js`)
- `extension/` — Chrome extension (`manifest.json`, `background.js`, `popup.html`, `popup.js`, `irritation.html`, `irritation.css`, `irritation.js`)

## Run the website locally

From the `focus-guard/website` directory, serve static files over HTTP (required for `chrome.runtime` external messaging in most setups):

```bash
cd website
python3 -m http.server 5173
```

Open `http://127.0.0.1:5173/` in Chrome.

You can also use any static server you prefer (for example `npx serve`).

## Load the extension in Chrome (developer mode)

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the folder `focus-guard/extension` (the directory that contains `manifest.json`).
5. Copy the **Extension ID** shown on the card (a 32-character string).

Paste that ID into the dashboard field **Extension ID** and refresh the page once. Chrome stores it locally for convenience.

## Website ↔ extension messaging

The extension declares `externally_connectable` matches for local development (`http://localhost:*`, `http://127.0.0.1:*`, HTTPS variants, and `file://`).

The dashboard sends:

```json
{
  "type": "SET_FOCUS",
  "value": true,
  "sites": ["instagram.com", "reddit.com"],
  "endTime": 1710000000000,
  "dashboardUrl": "http://127.0.0.1:5173/"
}
```

Supporting messages include `PING` and `GET_STATUS`.

## Notes on threat model

This project is meant as a **self-guardrail**, not a security boundary. A determined user can always disable or remove an extension, use another browser profile, or use another device. The implementation intentionally removes easy in-product “off switches” while a session is valid.

## Chrome Web Store

The **Install extension** button on the dashboard links to a placeholder store URL. Replace it with your real listing when you publish.
