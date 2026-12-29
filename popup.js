import { extractFromTab, getActiveSourceTab, getExtensionApi } from './src/tab-client.js';

const extension = getExtensionApi();
const elements = {
  scan: document.getElementById('scan-state'),
  results: document.getElementById('results'),
  error: document.getElementById('error-state'),
  errorMessage: document.getElementById('error-message'),
  retry: document.getElementById('retry-button'),
  form: document.getElementById('export-form'),
  kind: document.getElementById('kind-badge'),
  title: document.getElementById('source-title'),
  rows: document.getElementById('row-count'),
  columns: document.getElementById('column-count'),
  next: document.getElementById('next-count'),
  sample: document.getElementById('sample'),
  follow: document.getElementById('follow-pagination'),
  pageLimitRow: document.getElementById('page-limit-row'),
  maxPages: document.getElementById('max-pages'),
  separator: document.getElementById('separator'),
  deduplicate: document.getElementById('deduplicate'),
  protectFormulas: document.getElementById('protect-formulas'),
  formError: document.getElementById('form-error'),
  exportButton: document.getElementById('export-button'),
};

let sourceTab = null;
let extraction = null;

function showOnly(section) {
  elements.scan.hidden = section !== 'scan';
  elements.results.hidden = section !== 'results';
  elements.error.hidden = section !== 'error';
  elements.form.hidden = section !== 'results' || !extraction?.rows.length;
}

async function scan() {
  extraction = null;
  showOnly('scan');
  try {
    sourceTab = await getActiveSourceTab();
    extraction = await extractFromTab(sourceTab.id);
    if (!extraction.rows.length) {
      throw new Error('No table or repeating list was detected on this page. Try scrolling to the data, then scan again.');
    }

    elements.kind.textContent = extraction.kind === 'list' ? 'Repeating list' : 'Table';
    elements.title.textContent = extraction.title || sourceTab.title || sourceTab.url;
    elements.title.title = elements.title.textContent;
    elements.rows.textContent = extraction.rows.length.toLocaleString();
    elements.columns.textContent = extraction.columns.length.toLocaleString();
    elements.next.textContent = extraction.hasNextPage ? 'Found' : 'None';
    elements.follow.checked = extraction.hasNextPage;
    elements.pageLimitRow.hidden = !elements.follow.checked;
    elements.sample.textContent = extraction.rows[0]
      .map((value, index) => `${extraction.columns[index]}: ${value}`)
      .filter((value) => !value.endsWith(': '))
      .slice(0, 3)
      .join(' · ');
    elements.exportButton.textContent = `Review ${extraction.rows.length.toLocaleString()} row${extraction.rows.length === 1 ? '' : 's'} & export`;
    showOnly('results');
  } catch (error) {
    elements.errorMessage.textContent = error instanceof Error ? error.message : String(error);
    showOnly('error');
  }
}

elements.follow.addEventListener('change', () => {
  elements.pageLimitRow.hidden = !elements.follow.checked;
});
elements.retry.addEventListener('click', scan);

elements.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!sourceTab?.id || !extraction) return;
  elements.exportButton.disabled = true;
  elements.formError.hidden = true;

  if (elements.follow.checked && extraction.hasNextPage && /^https?:/i.test(sourceTab.url)) {
    let granted = false;
    try {
      const origin = new URL(sourceTab.url).origin;
      // This must remain directly in the submit gesture for Firefox and Chrome.
      granted = await extension.permissions.request({ origins: [`${origin}/*`] });
    } catch {
      granted = false;
    }
    if (!granted) {
      elements.formError.textContent = 'Pagination needs access to this site. Allow the permission, or uncheck “Follow next pages” to export only this page.';
      elements.formError.hidden = false;
      elements.exportButton.disabled = false;
      return;
    }
  }

  const params = new URLSearchParams({
    session: crypto.randomUUID(),
    sourceTabId: String(sourceTab.id),
    followPagination: String(elements.follow.checked),
    maxPages: String(Math.min(200, Math.max(1, Number(elements.maxPages.value) || 20))),
    separator: elements.separator.value,
    deduplicate: String(elements.deduplicate.checked),
    protectFormulas: String(elements.protectFormulas.checked),
  });
  const url = extension.runtime.getURL(`review.html?${params}`);
  await extension.tabs.create({ url });
  window.close();
});

scan();
