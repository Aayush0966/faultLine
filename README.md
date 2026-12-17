# Faultline

Alpine design prototype for a web traffic failure simulator. Includes a standalone dashboard (`index.html`) and an unpacked Chromium extension UI (`extension/`).

## Preview

Open `index.html` in a browser. To preview the extension UI, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the `extension` folder.

The popup and dashboard simulate latency, timeouts, HTTP errors and offline states with sample data. They **do not** intercept real network traffic yet.
