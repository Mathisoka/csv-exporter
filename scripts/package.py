"""Build a clean store/development ZIP using only Python's standard library."""
from pathlib import Path
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
DIST.mkdir(exist_ok=True)

manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
output = DIST / f"csv-exporter-{version}.zip"

required = [
    "manifest.json", "content.js", "popup.html", "popup.css", "popup.js",
    "review.html", "review.css", "review.js", "PRIVACY.md",
]
for name in required:
    if not (ROOT / name).is_file():
        raise SystemExit(f"Missing production file: {name}")

files = [ROOT / name for name in required]
for directory in ("src", "icons"):
    files.extend(path for path in (ROOT / directory).rglob("*") if path.is_file())

with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(files):
        archive.write(path, path.relative_to(ROOT).as_posix())

print(f"Created {output.relative_to(ROOT)} ({output.stat().st_size:,} bytes, {len(files)} files)")
