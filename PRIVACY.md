# Privacy Policy — CSV Exporter

Last updated: December 29, 2026

## Data collection

CSV Exporter does **not** collect, transmit, sell or share personal data or browsing data. It has no analytics, advertising, account system or remote backend.

## How data is processed

When the user opens the extension, the active page is analyzed locally in the browser. Detected rows are copied to the extension's review tab and stored in extension session storage so the review can be restored. Downloading or copying the export is initiated by the user.

No page content or exported row is sent to the developer or to a third-party service.

## Permissions

- **activeTab**: read the page only after the user invokes the extension; access is temporary and origin-scoped.
- **Optional per-site host access**: requested only when the user starts a paginated export. It is limited to the exact source origin and allows extraction to continue after same-site navigation. Single-page exports do not request it. The permission can be revoked in the browser's extension settings.
- **scripting**: inject the small extraction bootstrap into that page.
- **storage**: keep the current review session locally. Session data disappears when the browser session ends.
- **clipboardWrite**: copy TSV data only when the user clicks **Copy for Sheets / Excel**.

The extension does not request browsing history, cookies, identity or downloads access. Broad host patterns are declared only as optional capabilities; no site access is granted beyond the active tab unless the user explicitly approves a per-site pagination request.

## External websites

The extension does not contact external services on its own. Pagination follows the source website's normal next-page controls at the user's request. Users are responsible for complying with the source site's terms and applicable law.

## Contact

For the development version, use the issue tracker listed in the accompanying repository or store listing.
