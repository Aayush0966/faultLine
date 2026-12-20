# Faultline

[![CI](https://github.com/Aayush0966/faultLine/actions/workflows/ci.yml/badge.svg)](https://github.com/Aayush0966/faultLine/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A web traffic failure simulator for exploring how an interface behaves under
latency, timeouts, HTTP errors and offline states. It ships as a standalone
dashboard and an unpacked Chromium extension UI.

**Live demo:** https://faultline-blond.vercel.app

![Faultline dashboard](docs/Faultline-Dark.png)

> [!WARNING]
> **Work in progress.** Faultline is not complete yet. There are known issues,
> rough edges and missing pieces that will be fixed over time. The current
> version simulates faults with sample data only — it does not intercept real
> network traffic yet.

## Preview

Open `index.html` in a browser, or use the live demo above.

To preview the extension UI, open `chrome://extensions`, enable Developer
mode, choose **Load unpacked**, and select the `extension` folder.

The popup and dashboard simulate latency, timeouts, HTTP errors and offline
states with sample data. They do not read tabs, intercept traffic, or send
network requests.

## Layout

- `index.html` — standalone dashboard (self-contained, fonts inlined)
- `extension/` — Chromium extension UI (`manifest.json`, popup, dashboard)
- `source/` — dashboard source (`app.js`, `main.css`) and the generator script
- `docs/` — screenshots

## Contributing

Anyone can contribute. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and
the checks CI runs.

## Licence

MIT — see [LICENSE](LICENSE). Bundled font licences are in
`extension/LICENSES.txt`.
