# Faultline

**Live:** https://faultline.lowkeybuilds.dev

[![CI](https://github.com/Aayush0966/faultLine/actions/workflows/ci.yml/badge.svg)](https://github.com/Aayush0966/faultLine/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-17674d)](LICENSE)

Catch broken pages, slow requests and layout problems before release. The Chrome and Firefox extensions check a tab and record traffic locally. Discover linked pages and compare releases directly in your browser.

![Faultline website in light mode](docs/home.jpg)

## Start in Chrome

1. Download the extension ZIP from the built website and extract it, or use the repository's `extension/` directory directly.
2. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the directory containing `manifest.json`. Use Chrome 118 or later.
3. Open a development or staging site you control. Click Faultline, choose **Monitor only** and start recording. Reload the page or reproduce a problem.
4. Select **Dashboard**, filter requests and open a row for diagnostic details. Export before starting another session.

## Start in Firefox

1. Use Firefox Desktop 140 or later. Choose **Download for Firefox** on the website, or run the build below to create `public/faultline-firefox.zip`. Keep the ZIP intact.
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the ZIP.
3. Click Faultline on a site you control. Select **Monitor only**, start recording and allow access to that site. Open the dashboard to inspect live requests.

The unsigned build is temporary. Load it again after a browser restart. A permanent installation requires a [Mozilla-signed package](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/).

## Scan a site

1. Open a site you control and click **Whole-site scan** in the extension popup. The current tab supplies the starting origin and path. Query strings and fragments are omitted.
2. Set the page limit (1–200), parallel tabs (1–4) and per-page timeout (3–60 seconds). Select **Start scan** and grant access to that host.
3. Leave the scan workspace open. You can switch tabs, watch progress or cancel. Closing the workspace or browser pauses work at the last completed batch. Reopen **Site scan** and choose **Resume**. A temporary Firefox add-on may need to be reloaded and its data may be lost on restart.
4. Select a category score, priority or page. Each issue includes the page, evidence and a suggested fix. Use the arrow keys to move through findings. Export **JSON** for the complete report or **HAR** for the observed requests.
5. Scan the same start path again to compare new, fixed and persistent issues. **Unverified** means the affected page or check lacked coverage. Clear saved reports and paused work from scan settings.

Discovery checks the origin’s sitemap, linked pages and conventional paths. Guessed 404s are excluded. A failed linked page is High and its referring link is Medium. Scores show the percentage of checked pages without findings per category. A dash means no coverage.

Scans open temporary inactive tabs with the browser’s current login. Page scripts can change data or send analytics. Use a test profile on staging. The extension skips common action URLs, downloads and query variants. It cannot discover every application state. Browser restrictions, cross-origin resources, caches, background throttling and delayed requests can limit coverage. Checks inspect the current viewport and mobile viewport declaration, without device emulation.

![Site scan report with a failed GET and suggested checks](docs/scan-report.jpg)

<details>
<summary>Compare scans and review the narrow layout</summary>

These screenshots show the extension inspecting a local test site before and after its API and page were fixed.

![Fixed findings with the original evidence](docs/scan-compare.jpg)

![Report at a 390 px window width](docs/scan-mobile.jpg)

</details>

## Check a page

Click **Check page** in the popup. This reads the current tab without starting a recording or requesting additional files.

- **Page speed** shows time to first byte, first contentful paint, largest contentful paint, cumulative layout shift and window load. Values describe a single visit and may change while content is still loading. A dash means a measurement is unavailable. The [Web Vitals](https://web.dev/articles/vitals) targets are useful for triage.
- **Layout and images** flags horizontal overflow, clipped text, broken images, missing alternative text, oversized images and small controls. **Show on page** scrolls to the element and briefly outlines it. Resize the original tab and use **Check again** to inspect another width. Confirm each finding visually.
- **Slowest resources** lists up to ten requests from the browser’s resource timing buffer. Click a bar for timings. Time before the first byte can include queuing, DNS, connection setup and server work. Some cross-origin resources expose only their total duration. This measures page requests, not internet bandwidth.
- **Save report** downloads a text file. Scan results are separate from network recordings. Clear them separately using the trash button.

Checks cover up to 3,000 elements in the main document’s light DOM and show the first 40 findings. They do not inspect iframes or closed shadow roots. A page check reflects any active network tests and any earlier activity still in the timing buffer. For a clean baseline, stop tests and reload before scanning.

![Page check results for a local test page](docs/check.jpg)

## Daily checks

| Mode         | Behavior                                                                               | Check                                                               |
| ------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Monitor only | Records completed same-origin requests                                                 | Broken assets, failed requests, slow responses, oversized transfers |
| Latency      | Delays dispatch by 0.5, 1, 2 or 5 seconds                                              | Progress indicators, duplicate actions and stale results            |
| HTTP error   | Returns 400, 401, 403, 404, 408, 409, 422, 429, 500, 502, 503 or 504 with a JSON error | Session expiry, rate limits, fallbacks and retry                    |
| Timeout      | Waits three seconds and fails the request                                              | Recovery after a stalled API call                                   |
| Offline      | Fails the request as disconnected                                                      | Lost input, error messages and reconnect behavior                   |

Faults apply to **same-origin fetch and XHR GET requests** matching a literal path prefix in one selected tab. The default `/` matches every path. Use `/api/` to narrow it. Write methods, document navigations and third-party APIs are outside fault scope. Offline affects matching requests only. It does not toggle the device network or navigator.onLine. Service workers and caches may satisfy a request without interception.

Firefox uses WebRequest to monitor loads, delay calls and cancel requests. Timeout and offline tests produce network errors. Sizes use Content-Length when available. Firefox’s HTTP error mode wraps the current document’s `window.fetch` until stop or reload. It does not change XHR, calls through a previously cached fetch function, workers or subframes. Chrome uses its debugger for HTTP errors on both fetch and XHR.

Stop from the popup, dashboard or Chrome debugger banner. Recording ends after the chosen duration, on leaving the origin or on debugger disconnect. Opening DevTools can interrupt recording. Verify recovery by repeating the action after stopping.

## Review reports

Open **Dashboard** in the extension and choose a HAR exported from the Network panel in DevTools, or import a Faultline JSON export. Files are read in that tab. Stop recording before importing a file. Use **Back to session** to return to the last recording. Select a request total to filter and click a row to open its side panel. The limits are 25 MiB and 10,000 entries. Use a sanitized HAR and keep the original private.

The network dashboard shows median, 95th percentile and slowest durations for the filtered requests with known timings, excluding deliberate tests. P95 uses the nearest rank, so with a small sample it can equal the maximum.

The dashboard flags HTTP errors, network failures, requests taking at least 1 s and transfers of at least 1 MiB. Slow and large counts may overlap. Deliberate tests are counted separately. HAR size falls back to response body size when transfer size is unavailable. Timing and status cannot detect an incorrect response body.

![A local recording with a failed request](docs/dashboard.jpg)

<details>
<summary>Extension controls</summary>

![Monitoring and test options in the toolbar](docs/popup.jpg)

</details>

## Permissions and data

- **Site scans** ask for optional host permission for the selected site. Browser host permissions can cover multiple ports. Discovery and request collection check the exact origin. Both extensions use webRequest to observe their own scan tabs and a temporary document-start script to count errors on marked scan pages. No console arguments or stack traces are saved. IndexedDB stores the latest report per starting URL and one paused scan. Exports may include sensitive paths.
- **activeTab** identifies the tab selected by clicking the extension.
- **scripting** runs the page check and optional element highlight in the selected tab. The latest page check stays in session storage. It includes viewport dimensions, structural selectors, measurements and resource hosts and paths. It excludes page text, entered values, query strings and fragments.
- **webRequest** and **webRequestBlocking** let Firefox observe and control matching requests. Firefox requests permission for the selected host when you start. The permission may cover other ports, but the recorder checks the exact origin and tab. Revoke site access from the extension’s permissions in Firefox.
- **debugger** lets Faultline observe network events and pause matching requests. Chrome shows a banner while attached. The permission is powerful. Use a dedicated test profile and tabs you control.
- **storage** keeps the latest 1,000 completed requests in browser session memory. Starting a new recording, clearing the report or restarting the browser removes that history.

Faultline processes network events locally. Network recordings contain origin, path (up to 512 characters), method, resource type, status, timing, byte count, network error and test label. Headers, cookies, bodies, query strings and fragments are excluded. Hostnames and paths can still identify people or projects. Review copied issues and exported JSON before sharing.

## Build the website

Python 3.9+ is sufficient for the static build. Run from the repository root.

```sh
python3 source/build.py
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open [localhost:8000](http://127.0.0.1:8000). Deploy the generated `public/` directory, including both extension ZIPs. The Vercel configuration builds this directory automatically.

See [contributing](CONTRIBUTING.md) for tests and architecture. [MIT license](LICENSE) · [Font licenses](extension/LICENSES.txt)
