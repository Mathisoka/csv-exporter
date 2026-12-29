import { runExport } from './src/exporter.js';
import { advanceToNextPage, extractFromTab, getExtensionApi } from './src/tab-client.js';
import { safeFilename, selectColumns, serializeDelimited } from './src/data.js';
import { loadSession, saveSession } from './src/session-store.js';

const extension = getExtensionApi();
const params = new URLSearchParams(location.search);
const elements = Object.fromEntries(
  [
    'status-badge', 'source-title', 'source-url', 'cancel-button', 'new-export',
    'row-count', 'column-count', 'page-count', 'duplicate-count', 'progress',
    'progress-label', 'error', 'warnings', 'column-list', 'toggle-columns',
    'download-button', 'copy-button', 'copy-status', 'preview-note', 'empty-state',
    'table-wrap', 'preview-table',
  ].map((id) => [id, document.getElementById(id)]),
);

let session = null;
let selectedColumns = new Set();
let activeRun = null;
const client = { extract: extractFromTab, advance: advanceToNextPage };

function statusLabel(status) {
  return {
    running: 'Collecting', ready: 'Ready to export', cancelled: 'Stopped',
    interrupted: 'Partial export', error: 'Needs attention',
  }[status] ?? 'Preparing';
}

function updateMetrics() {
  elements['row-count'].textContent = (session.rows?.length ?? 0).toLocaleString();
  elements['column-count'].textContent = (session.columns?.length ?? 0).toLocaleString();
  elements['page-count'].textContent = (session.pages ?? 0).toLocaleString();
  elements['duplicate-count'].textContent = (session.duplicates ?? 0).toLocaleString();
}

function renderNotices() {
  elements.error.hidden = !session.error;
  elements.error.textContent = session.error ?? '';
  elements.warnings.replaceChildren();
  for (const warning of session.warnings ?? []) {
    const item = document.createElement('li');
    item.textContent = warning;
    elements.warnings.append(item);
  }
  elements.warnings.hidden = !(session.warnings?.length);
}

function renderHeader() {
  elements['status-badge'].textContent = statusLabel(session.status);
  elements['status-badge'].className = `status status-${session.status === 'interrupted' ? 'cancelled' : session.status}`;
  elements['source-title'].textContent = session.source?.title || session.source?.url || 'Web export';
  elements['source-url'].textContent = session.source?.url ?? '';
  elements['source-url'].href = session.source?.url ?? '#';
  elements['cancel-button'].hidden = session.status !== 'running';
  elements.progress.hidden = session.status !== 'running';
  elements['progress-label'].textContent = session.status === 'running'
    ? `Collected ${(session.rows?.length ?? 0).toLocaleString()} rows from ${session.pages ?? 0} page${session.pages === 1 ? '' : 's'}. Keep this tab open.`
    : '';
}

function renderColumns() {
  elements['column-list'].replaceChildren();
  (session.columns ?? []).forEach((label, index) => {
    const wrapper = document.createElement('label');
    wrapper.className = 'column-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selectedColumns.has(index);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedColumns.add(index);
      else selectedColumns.delete(index);
      renderPreview();
      updateActions();
    });
    const text = document.createElement('span');
    text.textContent = label;
    text.title = label;
    wrapper.append(checkbox, text);
    elements['column-list'].append(wrapper);
  });
  elements['toggle-columns'].textContent = selectedColumns.size === session.columns?.length
    ? 'Select none'
    : 'Select all';
}

function renderPreview() {
  const hasRows = Boolean(session.rows?.length && selectedColumns.size);
  elements['empty-state'].hidden = hasRows;
  elements['table-wrap'].hidden = !hasRows;
  if (!hasRows) {
    if (session.status !== 'running') {
      elements['empty-state'].querySelector('h2').textContent = 'No rows to preview';
      elements['empty-state'].querySelector('p').textContent = selectedColumns.size
        ? 'Try another page or start a new export.'
        : 'Select at least one column to see the preview.';
    }
    return;
  }

  const indexes = Array.from(selectedColumns).sort((a, b) => a - b);
  const preview = selectColumns(session, indexes);
  const headRow = document.createElement('tr');
  preview.columns.forEach((label) => {
    const cell = document.createElement('th');
    cell.textContent = label;
    cell.title = label;
    headRow.append(cell);
  });
  elements['preview-table'].tHead.replaceChildren(headRow);

  const fragment = document.createDocumentFragment();
  preview.rows.slice(0, 100).forEach((row) => {
    const tr = document.createElement('tr');
    row.forEach((value) => {
      const cell = document.createElement('td');
      cell.textContent = value;
      cell.title = value;
      tr.append(cell);
    });
    fragment.append(tr);
  });
  const body = document.createElement('tbody');
  body.append(fragment);
  elements['preview-table'].tBodies[0]?.remove();
  elements['preview-table'].append(body);
  elements['preview-note'].textContent = preview.rows.length > 100
    ? `First 100 of ${preview.rows.length.toLocaleString()} rows`
    : `${preview.rows.length.toLocaleString()} row${preview.rows.length === 1 ? '' : 's'}`;
}

function updateActions() {
  const enabled = Boolean(session.rows?.length && selectedColumns.size);
  elements['download-button'].disabled = !enabled;
  elements['copy-button'].disabled = !enabled;
}

function renderAll({ rebuildColumns = false } = {}) {
  renderHeader();
  updateMetrics();
  renderNotices();
  if (rebuildColumns) renderColumns();
  renderPreview();
  updateActions();
}

async function persist() {
  session = await saveSession(session);
}

function applyProgress(progress) {
  session = { ...session, ...progress };
  renderHeader();
  updateMetrics();
  if (session.status !== 'running') renderNotices();
}

async function startExport() {
  const controller = { cancelled: false };
  activeRun = controller;
  session.status = 'running';
  session.error = '';
  session.warnings = [];
  await persist();
  renderAll({ rebuildColumns: true });

  try {
    const result = await runExport({
      tabId: session.sourceTabId,
      options: session.options,
      client,
      shouldCancel: () => controller.cancelled,
      onUpdate: async (progress) => {
        applyProgress(progress);
        await persist();
      },
    });
    session = { ...session, ...result };
  } catch (error) {
    session.status = session.rows?.length ? 'ready' : 'error';
    session.error = error instanceof Error ? error.message : String(error);
  } finally {
    activeRun = null;
    if (session.columns?.length && selectedColumns.size === 0) {
      selectedColumns = new Set(session.columns.map((_, index) => index));
    }
    await persist();
    renderAll({ rebuildColumns: true });
  }
}

function selectedData() {
  return selectColumns(session, Array.from(selectedColumns).sort((a, b) => a - b));
}

elements['download-button'].addEventListener('click', () => {
  const data = selectedData();
  const csv = serializeDelimited(data.columns, data.rows, {
    separator: session.options.separator,
    protectFormulas: session.options.protectFormulas,
  });
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFilename(session.source?.title);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  elements['copy-status'].textContent = `Downloaded ${data.rows.length.toLocaleString()} rows.`;
});

elements['copy-button'].addEventListener('click', async () => {
  const data = selectedData();
  const text = serializeDelimited(data.columns, data.rows, {
    separator: '\t',
    protectFormulas: session.options.protectFormulas,
  });
  try {
    await navigator.clipboard.writeText(text);
    elements['copy-status'].textContent = `Copied ${data.rows.length.toLocaleString()} rows. Paste directly into your sheet.`;
  } catch {
    elements['copy-status'].textContent = 'Clipboard access failed. Download the CSV instead.';
  }
});

elements['toggle-columns'].addEventListener('click', () => {
  selectedColumns = selectedColumns.size === session.columns.length
    ? new Set()
    : new Set(session.columns.map((_, index) => index));
  renderColumns();
  renderPreview();
  updateActions();
});

elements['cancel-button'].addEventListener('click', () => {
  if (!activeRun) return;
  activeRun.cancelled = true;
  elements['cancel-button'].disabled = true;
  elements['progress-label'].textContent = 'Stopping after the current page…';
});

elements['new-export'].addEventListener('click', () => {
  if (activeRun) activeRun.cancelled = true;
  params.set('session', crypto.randomUUID());
  location.href = `review.html?${params}`;
});

async function initialize() {
  const id = params.get('session');
  const sourceTabId = Number(params.get('sourceTabId'));
  if (!id || !Number.isInteger(sourceTabId)) {
    throw new Error('This review link is incomplete. Start again from the extension popup.');
  }

  const stored = await loadSession(id);
  if (stored) {
    session = stored;
    selectedColumns = new Set(session.columns.map((_, index) => index));
    if (session.status === 'running') {
      session.status = 'interrupted';
      session.warnings = [
        ...(session.warnings ?? []),
        'The review page was reloaded during collection. The rows collected so far are still available.',
      ];
      await persist();
    }
    renderAll({ rebuildColumns: true });
    return;
  }

  const sourceTab = await extension.tabs.get(sourceTabId);
  session = {
    id,
    sourceTabId,
    createdAt: Date.now(),
    source: { title: sourceTab.title, url: sourceTab.url },
    options: {
      followPagination: params.get('followPagination') !== 'false',
      maxPages: Number(params.get('maxPages')) || 20,
      separator: params.get('separator') === ';' ? ';' : ',',
      deduplicate: params.get('deduplicate') !== 'false',
      protectFormulas: params.get('protectFormulas') !== 'false',
    },
    columns: [],
    rows: [],
    pages: 0,
    duplicates: 0,
    warnings: [],
    status: 'running',
  };
  renderAll({ rebuildColumns: true });
  await startExport();
}

initialize().catch((error) => {
  session = { status: 'error', columns: [], rows: [], warnings: [], source: {} };
  session.error = error instanceof Error ? error.message : String(error);
  renderAll({ rebuildColumns: true });
});
