# CSV Exporter

A dependency-free browser extension that turns HTML tables and repeating lists into clean CSV files. It can follow pagination, merge the results, remove duplicates and let the user choose columns before downloading.

**Everything runs locally. No account, no server, no tracking.**

**[Download the latest release](https://github.com/Mathisoka/csv-exporter/releases/latest)** · **[Watch the 40-second demo](https://github.com/Mathisoka/csv-exporter/releases/download/v0.1.1/csv-exporter-demo.mp4)**

## Screenshots

![Reviewing 40 rows collected across two pages](docs/screenshots/review-export.png)

![CSV preview with six selectable columns](docs/screenshots/csv-preview.png)

## Demo scenario

On [Books to Scrape](https://books.toscrape.com/), the extension detects 20 product cards per page and extracts:

- full title;
- price;
- availability;
- rating;
- absolute product URL;
- image URL.

The full-scale test collects the complete catalogue: **1,000 rows, 50 pages, 6 columns, no duplicate rows and 1,000 unique product URLs**. The generated CSV is approximately 230 KiB. The automated UI test separately covers two real saved pages: **40 rows, 6 columns, ready to export**.

## Install for development

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` in this directory.
4. Open a web page containing a table or a repeating list.
5. Click **CSV Exporter** in the toolbar, then **Review & export**.

Temporary add-ons are removed when Firefox restarts.

### Chrome / Edge

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this directory.
4. Open a web page, click the extension icon, then **Review & export**.

## Usage

1. Open the page containing the data. Scroll to it first if it is loaded lazily.
2. Open the extension. It reports the detected rows, columns and whether a next-page control was found.
3. Enable **Follow “next” pages** if needed and set a safety limit (1–200 pages). For HTTP(S) sites, approve the browser's per-site access request so extraction can continue after navigation. Single-page exports do not request this permission.
4. Optional: choose comma/semicolon output, disable deduplication, or change spreadsheet-formula protection.
5. Click **Review & export**. Keep the review tab open during paginated collection.
6. Select columns, inspect the preview, then **Download CSV** or **Copy for Sheets / Excel**.

CSV downloads include a UTF-8 BOM so accented characters open correctly in Excel. Copied data uses tab-separated values for direct pasting into Google Sheets or Excel.

## Run the tests

No Node.js or package installation is required. Python is only used as a static file server.

```powershell
py -3 -m http.server 8765 --bind 127.0.0.1
```

Then open:

- `http://127.0.0.1:8765/tests/index.html` — unit and real-fixture tests;
- `http://127.0.0.1:8765/tests/ui.html` — popup → review → two-page export integration test.

The UI test displays **UI TEST PASSED · 40 rows / 2 pages** when successful. Extension APIs are mocked only in this test harness; production code uses the real `activeTab`, `scripting` and `storage` APIs.

For the optional 1,000-row regression test, download the 50 public practice pages once, then open the catalogue test:

```powershell
py -3 scripts/download_demo.py
```

- `http://127.0.0.1:8765/tests/catalogue.html` — must display **FULL CATALOGUE TEST PASSED · 1,000 rows / 50 pages / 6 columns**. Downloaded pages are stored in the ignored `artifacts/` directory.

## Architecture

```text
manifest.json              MV3 metadata and minimum permissions
content.js                 Small content-script bootstrap
src/
  extractor.js             Table/list detection, semantic fields, next-page controls
  content-api.js           Message handlers inside the source page
  tab-client.js            Safe injection and tab messaging
  exporter.js              Pagination state machine, timeouts, cancellation, loop detection
  data.js                  Column merging, deduplication, CSV/TSV serialization
  session-store.js         Review-session persistence in chrome.storage.session
popup.*                    Detection summary and export options
review.*                   Progress, column selection, preview, CSV download and clipboard
 tests/                    Browser-based unit, fixture and UI integration tests
scripts/                   Icon generation and release packaging (Python stdlib)
```

The long-running pagination controller lives in the review tab rather than an MV3 service worker, so it is not interrupted by service-worker suspension.

## Security and privacy

- The extension requests `activeTab` instead of broad access to every website.
- Extraction starts only after the user opens the extension.
- Exported data stays in the source tab, the review tab and extension session storage.
- CSV formula injection is neutralized by default for values beginning with `=`, `+`, `-` or `@` (including leading whitespace).
- All preview content is inserted with `textContent`, not HTML.
- See [PRIVACY.md](PRIVACY.md).

## Current limits

- Detection is heuristic; unusual layouts may need a custom extractor.
- Pagination works with normal next links/buttons and same-origin navigation. Infinite scroll and cross-origin pagination are not supported yet.
- Browser-internal pages and add-on stores cannot be accessed.
- Local `file://` pages require the browser's **Allow access to file URLs** option.
- Direct Google Sheets upload is intentionally not included; copy/paste avoids OAuth and extra permissions.

## Package a release

```powershell
py -3 scripts/package.py
```

The versioned ZIP is written to `dist/` and contains only production files plus the privacy policy.

## Roadmap

- Custom field selection and saved per-site recipes.
- Infinite-scroll collection.
- Optional cross-origin pagination with explicit host permissions.
- Real-browser end-to-end tests in Firefox and Chrome.
- More layout fixtures and locale-specific pagination controls.

## License

MIT © 2026 Mathis MAHTALI. See [LICENSE](LICENSE).
