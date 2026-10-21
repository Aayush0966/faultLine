"""Assemble a static site and a loadable Chromium extension from a single source."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
from shutil import copyfile
import json

root = Path(__file__).resolve().parent.parent
ext = root / "extension"
site = root / "public"
assets = site / "extension"
assets.mkdir(parents=True, exist_ok=True)
manifest = json.loads((ext / "manifest.json").read_text())
web = ["LICENSES.txt", "mark.svg", "inter.woff", "jet.woff", "range.webp",
       "main.css", "ui.js", "core.js", "dashboard.html", "dashboard.js"]
copyfile(root / "index.html", site / "index.html")
for name in web:
    copyfile(ext / name, assets / name)
with ZipFile(site / "faultline.zip", "w", compression=ZIP_DEFLATED) as archive:
    for name in web + ["manifest.json", "worker.js", "popup.html", "popup.js", *manifest["icons"].values()]:
        archive.write(ext / name, name)
