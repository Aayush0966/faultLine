"""Check the Firefox package and run the popup against a disposable local site."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
from urllib.parse import unquote
from zipfile import ZipFile

from selenium import webdriver


HOST = "127.0.0.1"
PACKAGE = Path("public/faultline-firefox.zip").resolve()
ADDON = "faultline@lowkeybuilds.dev"
finished = threading.Event()


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/checks?"):
            self.server.result = unquote(self.path.split("?", 1)[1])
            self.send_response(200)
            self.end_headers()
            finished.set()
            return
        body = b"ok"
        if self.path == "/":
            body = b"""<!doctype html><button id="go">Request</button>
            <div style="width:200vw">private content</div>
            <div style="width:20px;white-space:nowrap;overflow:hidden">This will clip</div>
            <script>
              const button = document.getElementById("go")
              button.onclick = async () => {
                try {
                  const response = await fetch(button.dataset.path, { method: button.dataset.method })
                  await response.text()
                  button.dataset.result = response.status
                } catch(error) { button.dataset.result = String(error) }
              }
            </script>"""
        self.send_response(404 if self.path.startswith("/missing") else 200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    do_POST = do_GET


def run():
    options = webdriver.FirefoxOptions()
    options.add_argument("-headless")
    options.set_preference("dom.min_background_timeout_value", 10)
    options.set_preference("dom.timeout.throttling_delay", 120000)

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer((HOST, 0), Site) as site:
        threading.Thread(target=site.serve_forever, daemon=True).start()
        with webdriver.Firefox(options=options) as driver:
            print("Firefox", driver.capabilities["browserVersion"], flush=True)
            assert driver.install_addon(str(PACKAGE), temporary=True) == ADDON
            driver.uninstall_addon(ADDON)
            # Add the test harness and a host grant in a second, temporary copy.
            package = Path(folder) / "test.xpi"
            with ZipFile(PACKAGE) as source, ZipFile(package, "w") as dest:
                meta = json.loads(source.read("manifest.json"))
                assert "debugger" not in meta["permissions"]
                assert all("://" not in p for p in meta["permissions"])
                meta["permissions"].append("http://127.0.0.1/*")
                meta["background"]["scripts"].append("launch.js")
                origin = f"http://{HOST}:{site.server_port}/"
                launch = 'browser.tabs.create({url:browser.runtime.getURL("harness.html") + "#' + origin + '"})'
                dest.writestr("launch.js", launch)
                for name in source.namelist():
                    if name != "manifest.json":
                        dest.writestr(name, source.read(name))
                dest.writestr("manifest.json", json.dumps(meta))
                dest.writestr("harness.html", '<body><script src="harness.js"></script></body>')
                dest.write("tests/firefox-check.js", "harness.js")
            driver.install_addon(str(package), temporary=True)
            assert finished.wait(60), "No result received from Firefox"
            print("Firefox test", site.result)
            assert site.result == "Passed", site.result
        site.shutdown()


if __name__ == "__main__":
    run()
