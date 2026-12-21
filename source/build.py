"""Build the static website and browser-specific extension archives."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
from shutil import copyfile
import json

root = Path(__file__).resolve().parent.parent
ext = root / "extension"
firefox = root / "source" / "firefox"
site = root / "public"
assets = site / "extension"
assets.mkdir(parents=True, exist_ok=True)
chrome = json.loads((ext / "manifest.json").read_text())
gecko = json.loads((firefox / "manifest.json").read_text())
for key in ("name", "version", "description", "icons"):
    gecko[key] = chrome[key]
gecko["browser_action"] = chrome["action"]

web = ["LICENSES.txt", "mark.svg", "inter.woff", "jet.woff", "range.webp",
       "main.css", "scan.js", "check.html", "check.js", "ui.js", "core.js", "dashboard.html", "dashboard.js"]
shared = web + ["popup.html", "popup.js", *chrome["icons"].values()]
copyfile(root / "index.html", site / "index.html")
for name in web:
    copyfile(ext / name, assets / name)

with ZipFile(site / "faultline.zip", "w", compression=ZIP_DEFLATED) as archive:
    for name in shared + ["manifest.json", "worker.js"]:
        archive.write(ext / name, name)
with ZipFile(site / "faultline-firefox.zip", "w", compression=ZIP_DEFLATED) as archive:
    for name in shared:
        archive.write(ext / name, name)
    archive.writestr("manifest.json", json.dumps(gecko, indent=2))
    for name in ["background.js", "http.js"]:
        archive.write(firefox / name, name)
