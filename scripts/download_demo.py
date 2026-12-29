"""Download the public 50-page practice catalogue for the optional full-scale test."""
from pathlib import Path
from urllib.request import Request, urlopen
import time

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "artifacts" / "catalogue"
OUT.mkdir(parents=True, exist_ok=True)

for page in range(1, 51):
    url = "https://books.toscrape.com/" if page == 1 else f"https://books.toscrape.com/catalogue/page-{page}.html"
    target = OUT / f"page-{page}.html"
    if target.exists():
        print(f"Cached {page}/50")
        continue
    request = Request(url, headers={"User-Agent": "OneClickCSVExporterTests/0.1"})
    target.write_bytes(urlopen(request, timeout=30).read())
    print(f"Downloaded {page}/50")
    time.sleep(0.1)

print(f"Fixtures ready in {OUT.relative_to(ROOT)}")
