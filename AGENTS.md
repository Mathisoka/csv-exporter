# Agent notes — CSV Exporter

## Project constraints

- Manifest V3 browser extension, modern JavaScript, **no build step and no runtime dependencies**.
- UI and store copy are in English. Keep processing local and permissions minimal.
- Do not introduce required broad `<all_urls>` host permissions. Single-page extraction relies on `activeTab`.
- Pagination is same-origin only and requests an optional host permission for the exact source origin from the popup's user gesture. The review tab owns the export loop so MV3 worker suspension cannot interrupt it.
- Preserve spreadsheet-formula protection and DOM-safe rendering (`textContent`, never scraped `innerHTML`).

## Validation

Node.js is not installed on the development machine. Run browser tests with:

```powershell
py -3 -m http.server 8765 --bind 127.0.0.1
```

- `tests/index.html`: all unit/fixture tests must pass.
- `tests/ui.html`: must display `UI TEST PASSED · 40 rows / 2 pages`.
- Optional full-scale regression: run `py -3 scripts/download_demo.py`, then `tests/catalogue.html` must report 1,000 rows / 50 pages / 6 columns.

Run the first two after changing extraction, merging, pagination, popup or review code. Add a fixture/test for each detected-layout bug.

## Structure

- `src/extractor.js`: pure DOM extraction and next-control detection.
- `src/exporter.js`: pagination orchestration with an injectable client and sleep function for tests.
- `src/data.js`: pure merge/serialization helpers.
- `src/tab-client.js`: real browser API boundary.
- `content.js`: Firefox Promise-style and Chrome callback-style message handling.

Icons and release ZIPs are generated with Python standard-library scripts in `scripts/`.
