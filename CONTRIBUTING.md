# Contributing

Anyone can contribute to Faultline.

## Setup

No build step or dependencies are needed to preview the project:

- Dashboard: open `index.html` in a browser.
- Extension: open `chrome://extensions`, enable Developer mode, choose
  **Load unpacked**, and select the `extension` folder.

The dashboard source lives in `source/` (`app.js`, `main.css`); the extension
copies live in `extension/`. Keep the two in sync when you change behaviour.

## Checks

CI runs the same checks you can run locally:

```bash
node --check source/app.js
node --check extension/app.js
python3 -m py_compile source/build.py
python3 -m json.tool extension/manifest.json > /dev/null
```

## Ground rules

- Faultline is a simulator: do not add real traffic interception, tab reading
  or network requests without discussing it in an issue first.
- Keep the dashboard self-contained — no external requests at runtime.
- Sample data only; never commit real hosts, tokens or personal data.
