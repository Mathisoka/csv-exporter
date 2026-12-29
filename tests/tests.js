import { extractPage, findNextPageControl } from '../src/extractor.js';
import {
  emptyAggregate,
  mergeExtraction,
  protectSpreadsheetFormula,
  safeFilename,
  serializeDelimited,
} from '../src/data.js';
import { runExport } from '../src/exporter.js';

const tests = [];
const test = (name, run) => tests.push({ name, run });
function assert(condition, message = 'Assertion failed') {
  if (!condition) throw new Error(message);
}
function equal(actual, expected, message = '') {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right) throw new Error(`${message}\nExpected: ${right}\nActual:   ${left}`);
}
function fixture(html, url = 'https://example.test/catalogue/') {
  return new DOMParser().parseFromString(`<base href="${url}">${html}`, 'text/html');
}
function page(number, hasNext = true) {
  return {
    kind: 'table', columns: ['Name'], rows: [[`Row ${number}A`], [`Row ${number}B`]],
    url: `https://example.test/page/${number}`, title: 'Fixture', hasNextPage: hasNext,
  };
}

test('extracts a semantic HTML table with headers', () => {
  const doc = fixture(`<table><thead><tr><th>Name</th><th>Price</th></tr></thead>
    <tbody><tr><td>Alpha</td><td>£10</td></tr><tr><td>Beta</td><td>£20</td></tr></tbody></table>`);
  const result = extractPage(doc);
  equal(result.kind, 'table');
  equal(result.columns, ['Name', 'Price']);
  equal(result.rows, [['Alpha', '£10'], ['Beta', '£20']]);
});

test('generates headers for a table without th elements', () => {
  const doc = fixture('<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>');
  const result = extractPage(doc);
  equal(result.columns, ['Column 1', 'Column 2']);
  equal(result.rows.length, 2);
});

test('extracts repeated product cards and semantic fields', () => {
  const cards = Array.from({ length: 5 }, (_, index) => `<li class="col"><article class="product_pod">
    <h3><a href="/catalogue/book-${index}.html" title="Book ${index}">Book ${index}</a></h3>
    <p class="price_color">£${10 + index}.50</p><p class="availability">In stock</p>
    <p class="star-rating ${['One', 'Two', 'Three', 'Four', 'Five'][index]}"></p>
    <img src="/media/book-${index}.jpg" alt="Book ${index}"></article></li>`).join('');
  const doc = fixture(`<ol class="row">${cards}</ol>`, 'https://books.toscrape.com/');
  const result = extractPage(doc);
  equal(result.kind, 'list');
  equal(result.rows.length, 5);
  equal(result.columns.slice(0, 4), ['Title', 'Price', 'Availability', 'Rating']);
  equal(result.rows[2][0], 'Book 2');
  equal(result.rows[2][1], '£12.50');
  equal(result.rows[2][3], 'Three');
  equal(result.rows[0][result.columns.indexOf('URL')], 'https://books.toscrape.com/catalogue/book-0.html');
});

test('extracts all 20 products from the real Books to Scrape page', async () => {
  const html = await fetch('fixtures/books-page-1.html').then((response) => response.text());
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = 'https://books.toscrape.com/';
  doc.head.prepend(base);
  const result = extractPage(doc);
  equal(result.kind, 'list');
  equal(result.rows.length, 20);
  equal(result.columns.slice(0, 4), ['Title', 'Price', 'Availability', 'Rating']);
  equal(result.rows[0][0], 'A Light in the Attic');
  equal(result.rows[0][1], '£51.77');
  equal(result.rows[0][3], 'Three');
  assert(result.rows.every((row) => row[result.columns.indexOf('URL')].startsWith('https://books.toscrape.com/')));
  equal(findNextPageControl(doc).href, 'https://books.toscrape.com/catalogue/page-2.html');
});

test('collects different product rows from the second real fixture', async () => {
  const html = await fetch('fixtures/books-page-2.html').then((response) => response.text());
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = 'https://books.toscrape.com/catalogue/page-2.html';
  doc.head.prepend(base);
  const result = extractPage(doc);
  equal(result.rows.length, 20);
  equal(result.rows[0][0], 'In Her Wake');
  equal(result.rows[0][1], '£12.84');
  assert(result.rows.every((row) => row[0] !== 'A Light in the Attic'));
});

test('finds a pagination link and ignores previous', () => {
  const doc = fixture('<nav class="pagination"><a class="previous" href="/page/1">Previous</a><a class="next" href="/page/3">Next</a></nav>');
  const next = findNextPageControl(doc);
  equal(next.href, 'https://example.test/page/3');
});

test('does not follow a disabled next control', () => {
  const doc = fixture('<nav><li class="disabled"><a class="next" href="/page/3">Next</a></li></nav>');
  equal(findNextPageControl(doc), null);
});

test('serializes CSV with quotes, delimiters and line breaks', () => {
  const csv = serializeDelimited(['Name', 'Note'], [['Doe, Jane', 'He said "hello"'], ['Multi', 'line\nvalue']]);
  equal(csv, 'Name,Note\r\n"Doe, Jane","He said ""hello"""\r\nMulti,"line\nvalue"\r\n');
});

test('neutralizes spreadsheet formula injection by default', () => {
  equal(protectSpreadsheetFormula('=HYPERLINK("https://bad.test")'), "'=HYPERLINK(\"https://bad.test\")");
  equal(protectSpreadsheetFormula('  @SUM(A1:A2)'), "'  @SUM(A1:A2)");
  equal(protectSpreadsheetFormula('Regular text'), 'Regular text');
  const csv = serializeDelimited(['Value'], [['=1+1']]);
  equal(csv, "Value\r\n'=1+1\r\n");
});

test('merges reordered columns and removes duplicates', () => {
  let aggregate = emptyAggregate();
  aggregate = mergeExtraction(aggregate, { columns: ['Name', 'Price'], rows: [['A', '10']] }).aggregate;
  const merged = mergeExtraction(aggregate, {
    columns: ['Price', 'Name', 'Stock'], rows: [['10', 'A', ''], ['20', 'B', 'No']],
  });
  equal(merged.aggregate.columns, ['Name', 'Price', 'Stock']);
  equal(merged.aggregate.rows, [['A', '10', ''], ['B', '20', 'No']]);
  equal(merged.aggregate.duplicates, 1);
});

test('keeps duplicates when deduplication is disabled', () => {
  let aggregate = emptyAggregate();
  aggregate = mergeExtraction(aggregate, { columns: ['Name'], rows: [['A']] }).aggregate;
  aggregate = mergeExtraction(aggregate, { columns: ['Name'], rows: [['A']] }, { deduplicate: false }).aggregate;
  equal(aggregate.rows, [['A'], ['A']]);
});

test('collects all pages through the pagination controller', async () => {
  let current = 0;
  const pages = [page(1), page(2), page(3, false)];
  const client = {
    extract: async () => pages[current],
    advance: async () => { current += 1; return { found: true }; },
  };
  const result = await runExport({ tabId: 1, client, options: { settleMs: 1, timeoutMs: 100, sleep: async () => {} } });
  equal(result.status, 'ready');
  equal(result.pages, 3);
  equal(result.rows.length, 6);
  equal(result.warnings, []);
});

test('honors the maximum page limit and returns collected data', async () => {
  let current = 0;
  const pages = [page(1), page(2), page(3)];
  const client = {
    extract: async () => pages[current],
    advance: async () => { current += 1; return { found: true }; },
  };
  const result = await runExport({
    tabId: 1, client, options: { maxPages: 2, settleMs: 1, timeoutMs: 100, sleep: async () => {} },
  });
  equal(result.pages, 2);
  equal(result.rows.length, 4);
  assert(result.warnings[0].includes('page limit'));
});

test('can be cancelled without losing collected rows', async () => {
  let current = 0;
  let cancel = false;
  const pages = [page(1), page(2)];
  const client = {
    extract: async () => pages[current],
    advance: async () => { current += 1; return { found: true }; },
  };
  const result = await runExport({
    tabId: 1, client, shouldCancel: () => cancel,
    onUpdate: async () => { cancel = true; },
    options: { settleMs: 1, timeoutMs: 30, sleep: async () => {} },
  });
  equal(result.status, 'cancelled');
  equal(result.rows.length, 2);
});

test('creates safe portable filenames', () => {
  const name = safeFilename('Livres été / catalogue : 2026');
  assert(/^[a-z0-9_-]+-\d{4}-\d{2}-\d{2}\.csv$/.test(name), name);
  assert(!name.includes('é') && !name.includes('/'));
});

const results = document.getElementById('results');
const summary = document.getElementById('summary');
let passed = 0;
const failures = [];

for (const { name, run } of tests) {
  const item = document.createElement('li');
  try {
    await run();
    passed += 1;
    item.className = 'pass';
    item.textContent = `PASS · ${name}`;
  } catch (error) {
    failures.push({ name, error: String(error), stack: error.stack });
    item.className = 'fail';
    item.textContent = `FAIL · ${name}`;
    const detail = document.createElement('pre');
    detail.textContent = `${error.message || error}\n${error.stack || ''}`;
    item.append(detail);
  }
  results.append(item);
}

summary.className = failures.length ? 'fail' : 'pass';
summary.textContent = `${passed}/${tests.length} tests passed${failures.length ? ` · ${failures.length} failed` : ''}`;
globalThis.testResults = { passed, total: tests.length, failures };
