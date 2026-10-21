# Contributing

Use a development profile and test against a local site you control. Keep personal browsing data, raw reports and tokens out of commits and issue reports.

## Layout

- `index.html` is the landing page. Run the build before testing the download.
- `extension/` is loadable directly. The popup configures a session and the Manifest V3 worker owns the debugger. The dashboard reads session storage inside Chrome and accepts local report files on the web.
- `extension/core.js` contains request matching, validation and reporting rules. The site and extension use the same dashboard, styles, fonts and script files.
- `source/build.py` copies the public assets and packages the extension. Update its allowlist when adding a file.

## Verify a change

Use Node 22 or later and Python 3.9 or later.

```sh
node --test tests/*.test.js
python3 source/build.py
python3 -m zipfile -t public/faultline.zip
```

For Chromium integration checks, install the test tools locally.

```sh
npm install --no-save --no-package-lock playwright@1.56.1
npx playwright install chromium
node tests/browser.cjs
```

The test serves a loopback fixture and extracts the built ZIP into a temporary directory and runs the extension with access to that host. This allows headless Chrome to read the tab URL without a toolbar click. The packaged manifest has no persistent host permissions. Screenshots go to `artifacts/`.

Before releasing, load the packaged extension in Chrome and start from a real toolbar click. Verify stop, navigation, tab close and debugger cancellation. Check light and dark themes, keyboard navigation and a narrow dashboard. Confirm a scoped fault leaves POST and unrelated GET requests unchanged.
