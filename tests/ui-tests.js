import { extractPage } from '../src/extractor.js';

const nativeSetTimeout = globalThis.setTimeout.bind(globalThis);
const wait = (milliseconds = 0) => new Promise((resolve) => nativeSetTimeout(resolve, milliseconds));
async function waitFor(predicate, description, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await wait(20);
  }
  throw new Error(`Timed out: ${description}`);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
async function loadMarkup(path) {
  const html = await fetch(path).then((response) => response.text());
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
}
async function loadBooks(path, url) {
  const html = await fetch(path).then((response) => response.text());
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  return doc;
}

const pages = await Promise.all([
  loadBooks('fixtures/books-page-1.html', 'https://books.toscrape.com/'),
  loadBooks('fixtures/books-page-2.html', 'https://books.toscrape.com/catalogue/page-2.html'),
]);
let currentPage = 0;
let createdUrl = '';
const permissionRequests = [];
const storageData = {};
const sourceTab = { id: 42, title: 'Books to Scrape', url: pages[0].baseURI };

globalThis.chrome = {
  permissions: {
    request: async ({ origins }) => { permissionRequests.push(...origins); return true; },
  },
  runtime: { getURL: (path) => new URL(path, location.origin).href },
  scripting: { executeScript: async () => [] },
  tabs: {
    query: async () => [sourceTab],
    get: async () => ({ ...sourceTab, url: pages[currentPage].baseURI }),
    create: async ({ url }) => { createdUrl = url; return { id: 99, url }; },
    sendMessage: async (_tabId, message) => {
      if (message.type === 'oce:ping') return { ok: true };
      if (message.type === 'oce:extract') return { ok: true, data: extractPage(pages[currentPage]) };
      if (message.type === 'oce:next') {
        if (currentPage >= pages.length - 1) return { ok: true, data: { found: false } };
        currentPage += 1;
        return { ok: true, data: { found: true, clicked: true } };
      }
      return { ok: false, error: 'Unknown test message' };
    },
  },
  storage: {
    session: {
      set: async (values) => { Object.assign(storageData, values); },
      get: async (key) => ({ [key]: storageData[key] }),
      remove: async (key) => { delete storageData[key]; },
    },
  },
};

try {
  await loadMarkup('../popup.html');
  const popupCss = document.createElement('link');
  popupCss.rel = 'stylesheet';
  popupCss.href = '../popup.css';
  document.head.append(popupCss);
  window.close = () => { window.popupCloseRequested = true; };
  await import(`../popup.js?ui-test=${Date.now()}`);
  await waitFor(() => !document.getElementById('results')?.hidden, 'popup detection');
  assert(document.getElementById('row-count').textContent === '20', 'Popup should detect 20 rows');
  assert(document.getElementById('column-count').textContent === '6', 'Popup should detect 6 columns');
  assert(document.getElementById('next-count').textContent === 'Found', 'Popup should find pagination');
  document.getElementById('max-pages').value = '2';
  document.getElementById('export-button').click();
  await waitFor(() => createdUrl, 'review tab URL');
  assert(createdUrl.includes('review.html?'), 'Popup should open the review page');
  assert(permissionRequests.includes('https://books.toscrape.com/*'), 'Pagination should request access to the exact source origin');

  popupCss.remove();
  await loadMarkup('../review.html');
  document.querySelectorAll('img').forEach((image) => {
    image.src = new URL(image.getAttribute('src'), `${location.origin}/`).href;
  });
  const reviewCss = document.createElement('link');
  reviewCss.rel = 'stylesheet';
  reviewCss.href = '../review.css';
  document.head.append(reviewCss);
  const reviewUrl = new URL(createdUrl);
  history.replaceState(null, '', `${location.pathname}${reviewUrl.search}`);
  // Avoid background-tab timer throttling during the automated UI test.
  globalThis.setTimeout = (callback, _delay, ...args) => nativeSetTimeout(callback, 0, ...args);
  await import(`../review.js?ui-test=${Date.now()}`);
  await waitFor(
    () => document.getElementById('status-badge')?.textContent === 'Ready to export',
    'review export completion',
  );
  assert(document.getElementById('row-count').textContent === '40', 'Review should contain 40 rows');
  assert(document.getElementById('page-count').textContent === '2', 'Review should contain 2 pages');
  assert(document.querySelectorAll('#preview-table tbody tr').length === 40, 'Preview should show all 40 rows');
  assert(document.querySelectorAll('#column-list input:checked').length === 6, 'All columns should be selected');
  assert(!document.getElementById('download-button').disabled, 'CSV download should be enabled');

  let exportedBlob = null;
  let downloadedName = '';
  const nativeCreateObjectURL = URL.createObjectURL.bind(URL);
  const nativeAnchorClick = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = (blob) => { exportedBlob = blob; return nativeCreateObjectURL(blob); };
  HTMLAnchorElement.prototype.click = function captureDownload() {
    if (this.download) { downloadedName = this.download; return; }
    nativeAnchorClick.call(this);
  };
  document.getElementById('download-button').click();
  HTMLAnchorElement.prototype.click = nativeAnchorClick;
  URL.createObjectURL = nativeCreateObjectURL;
  const bytes = new Uint8Array(await exportedBlob.arrayBuffer());
  const csv = new TextDecoder().decode(bytes);
  assert(downloadedName.endsWith('.csv'), 'The download should be a CSV file');
  assert(bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF, 'The CSV should include a UTF-8 BOM');
  assert(csv.trimEnd().split(/\r?\n/).length === 41, 'CSV should contain a header and 40 data rows');
  assert(csv.includes('Title,Price,Availability,Rating,URL,Image'), 'CSV headers should be correct');
  globalThis.uiTestResults = { passed: true, rows: 40, pages: 2, columns: 6, csvRows: 40 };
} catch (error) {
  globalThis.uiTestResults = { passed: false, error: error.message, stack: error.stack };
} finally {
  globalThis.setTimeout = nativeSetTimeout;
  const result = document.createElement('div');
  result.id = 'ui-test-result';
  result.style.cssText = 'position:fixed;top:8px;right:8px;z-index:9999;padding:10px 14px;border-radius:8px;font:700 13px system-ui;color:white;background:' + (globalThis.uiTestResults.passed ? '#197149' : '#a43d28');
  result.textContent = globalThis.uiTestResults.passed
    ? 'UI TEST PASSED · 40 rows / 2 pages'
    : `UI TEST FAILED · ${globalThis.uiTestResults.error}`;
  document.body.append(result);
  document.title = globalThis.uiTestResults.passed ? 'UI TEST PASSED' : 'UI TEST FAILED';
}
