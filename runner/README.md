# Faultline runner

Use Node.js 22 or newer. In the extracted ZIP folder run the following.

```sh
npm install
npm run setup
npm start
```

Keep that terminal open. In Faultline choose **Whole-site scan**, paste the current pairing code and enter the start URL. The runner listens on 127.0.0.1 port 4827. Press Ctrl+C to stop. Scan only websites you own or are authorized to test.

## Commands

```sh
npm run scan -- https://your-site.example --limit 100 --ci
npm run scan -- https://staging.example/account --forms --faults --auth /login
npm run scan -- https://staging.example --profile slow3g
```

From the repository root install Playwright with `npm install --no-save --no-package-lock playwright@1.56.1` and run `npx playwright install chromium`. Use `node runner/index.cjs` in place of `npm run scan --` or run `node runner/index.cjs --serve`.

## Coverage

The runner opens isolated Chromium sessions with no signed-in state, blocks service workers, WebSockets and methods other than GET and HEAD. A site can still change data on GET or register analytics. Use staging for interactive tests. It follows same-origin page paths from /sitemap.xml, nested XML maps and rendered links. It skips query variants, common destructive links, downloads and external navigation. Routes behind clicks, authentication or long delays may be missed. The default limit is 100 pages, adjustable from 1 to 500. Each page gets a desktop viewport and a 390 px resize. Timing and layout describe one visit. Scores are the percentage of inspected pages free of findings for that category. Header checks report missing names only.

Each report includes JPEG screenshots, paths, request metadata and test outcomes. Input areas are masked, but visible page content and paths may still be sensitive. Review before sharing. A local report link works only on the computer running Faultline. Choose **Save report** for a self-contained HTML file. Open it directly to inspect issues, explore the map and compare screenshots offline. Delete .faultline to remove saved runs. Clearing the extension list removes links only.

## Regression checks

The previous scan for the same starting URL and profile becomes the baseline. Save the printed JSON snapshot elsewhere to pin a baseline with `--baseline path/to/file.json`. Use trusted local files only. Visual comparison highlights pixels where a channel changes by more than 36. Dynamic content and JPEG artifacts can affect the result.

Profiles include normal, slow3g (400 ms latency, 500 kbps down, 400 kbps up), flaky (every third subrequest fails) and offline (block subrequests after document navigation). Fault testing repeats page loads and injects a 503 per observed same-origin GET fetch/XHR path. It never invokes arbitrary endpoints directly. Forms use empty, invalid and double-click inputs and intercept requests. Review the observed submit counts. Authentication checks expect a login redirect in a fresh profile and repeat with API 401 responses. These checks do not change real sessions.

## CI and monitoring

Use `--ci` to exit 1 on High issues, 2 on runner errors or incomplete runs without High issues, and 0 on complete runs without High issues. Keep the report HTML and latest.har as private CI artifacts. For periodic production checks, schedule the command on a machine you control. Set FAULTLINE_HEARTBEAT to the HTTPS URL of an UptimeRobot heartbeat monitor. Successful complete runs without High findings send a GET. Set FAULTLINE_ALERT to an HTTPS webhook accepting a JSON POST with source, project, high and complete fields. Set FAULTLINE_PROJECT to a project label. Only CLI scans send notifications. Keep monitor URLs in secret storage.
