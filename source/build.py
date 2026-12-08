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

web = ["LICENSES.txt", "mark.svg", "inter.woff", "jet.woff", "main.css", "ui.js"]
shared = web + ["site.html", "site.js", "har.js", "scan.js", "check.html", "check.js", "core.js", "dashboard.html", "dashboard.js",
                "popup.html", "popup.js", *chrome["icons"].values()]
# Remove leftovers from older builds that served the report viewer publicly.
for old in (set(shared) - set(web)) | {"range.webp"}:
    (assets / old).unlink(missing_ok=True)
for name in ["index.html", "site.css", "layers.js", "layers.webp"]:
    copyfile(root / name, site / name)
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

(site / "terrain.js").unlink(missing_ok=True)
(site / "signal.js").unlink(missing_ok=True)
with ZipFile(site / "faultline-runner.zip", "w", compression=ZIP_DEFLATED) as archive:
    for name in ["scan.js", "har.js", "inter.woff", "mark.svg", "LICENSES.txt"]:
        archive.write(ext / name, "extension/" + name)
    for name in ["rules.cjs", "scan.cjs", "report.html", "report.js", "report.css", "index.cjs", "README.md"]:
        archive.write(root / "runner" / name, "runner/" + name)
    archive.write(root / "runner" / "package.json", "package.json")
    archive.write(root / "LICENSE", "LICENSE")
