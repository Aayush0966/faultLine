# Contributing

Use a development profile and test against a local site you control. Keep personal browsing data, raw reports and tokens out of commits and issue reports.

## Layout

- `index.html` is the landing page. The homepage uses `site.css` and `layers.js`. Run the build before testing downloads.
- `extension/` is loadable directly. The popup configures a session and the Manifest V3 worker owns the debugger. The dashboard reads extension session storage and imports local files in Chrome and Firefox.
- `extension/scan.js` reads timing and layout in the selected document. Injected functions must be self-contained. `extension/check.js` renders, rechecks and exports the report.
- `extension/core.js` contains request matching, validation and reporting rules. The site and extension share base styles, fonts and theme controls. Dashboard and page checks ship only in extension packages.
- `source/firefox/` contains Firefox’s browser-specific manifest fields, WebRequest backend and HTTP test script. The build adds the shared UI, icons and version.
- `source/build.py` copies the public assets and packages both extensions and the optional runner. Update its allowlist when adding a file.
- `runner/` contains the local scan service, Playwright checks and report viewer. Reports embed the stylesheet, logo, font and scripts so they work offline. `tests/site.cjs` checks crawling, blocked submissions, comparisons and pairing against a local fixture.

## Verify a change

Use Node 22 or later and Python 3.9 or later.

```sh
node --test tests/*.test.js
python3 source/build.py
python3 -m zipfile -t public/faultline.zip
python3 -m zipfile -t public/faultline-firefox.zip
python3 -m zipfile -t public/faultline-runner.zip
```

For Chromium integration checks, install the test tools locally.

```sh
npm install --no-save --no-package-lock playwright@1.56.1
npx playwright install chromium
node tests/browser.cjs
```

The test serves a loopback fixture and extracts the built ZIP into a temporary directory and runs the extension with access to that host. This allows headless Chrome to read the tab URL without a toolbar click. The packaged Chrome extension requests loopback access only when starting a site scan. Screenshots go to `artifacts/`. Run `UPDATE_SCREENSHOTS=1 node tests/browser.cjs` to refresh the README images from the same local tests.

For Firefox checks, install Firefox Desktop and geckodriver, then run the following commands in a Python virtual environment.

```sh
python3 -m pip install selenium==4.38.0
python3 tests/firefox.py
```

The test loads the built archive in a disposable profile. A second copy adds a test runner and permission for the local fixture. Before release, check the real permission prompt from the toolbar, including denial and revocation.

Before releasing, load the packaged extension in Chrome and start from a real toolbar click. Verify stop, navigation, tab close and debugger cancellation. Check light and dark themes, keyboard navigation and a narrow dashboard. Confirm a scoped fault leaves POST and unrelated GET requests unchanged.
