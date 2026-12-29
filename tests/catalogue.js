import { extractPage } from '../src/extractor.js';
import { runExport } from '../src/exporter.js';
import { serializeDelimited } from '../src/data.js';

const resultElement = document.getElementById('result');
const details = document.getElementById('details');

try {
  const documents = [];
  for (let number = 1; number <= 50; number += 1) {
    const response = await fetch(`../artifacts/catalogue/page-${number}.html`);
    if (!response.ok) throw new Error(`Missing page ${number}. Run scripts/download_demo.py first.`);
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    const base = doc.createElement('base');
    base.href = number === 1
      ? 'https://books.toscrape.com/'
      : `https://books.toscrape.com/catalogue/page-${number}.html`;
    doc.head.prepend(base);
    documents.push(doc);
    resultElement.textContent = `Loaded ${number}/50 pages…`;
  }

  let current = 0;
  const client = {
    extract: async () => extractPage(documents[current]),
    advance: async () => {
      if (current >= documents.length - 1) return { found: false };
      current += 1;
      return { found: true, clicked: true };
    },
  };
  const started = performance.now();
  const result = await runExport({
    tabId: 1,
    client,
    options: { maxPages: 50, sleep: async () => {}, settleMs: 0 },
  });
  const csv = serializeDelimited(result.columns, result.rows);
  const elapsed = Math.round(performance.now() - started);
  const assertions = [
    [result.status === 'ready', `status = ${result.status}`],
    [result.pages === 50, `pages = ${result.pages}`],
    [result.rows.length === 1000, `rows = ${result.rows.length}`],
    [result.columns.length === 6, `columns = ${result.columns.length}`],
    [result.duplicates === 0, `duplicates = ${result.duplicates}`],
    [new Set(result.rows.map((row) => row[4])).size === 1000, 'product URLs are unique'],
    [result.warnings.length === 0, `warnings = ${result.warnings.join('; ')}`],
  ];
  const failed = assertions.filter(([passed]) => !passed);
  details.textContent = [
    ...assertions.map(([passed, label]) => `${passed ? 'PASS' : 'FAIL'} · ${label}`),
    `CSV size: ${(new Blob([csv]).size / 1024).toFixed(1)} KiB`,
    `Extraction and merge time: ${elapsed} ms`,
    `First title: ${result.rows[0]?.[0]}`,
    `Last title: ${result.rows.at(-1)?.[0]}`,
  ].join('\n');
  resultElement.className = failed.length ? 'fail' : 'pass';
  resultElement.textContent = failed.length
    ? `FULL CATALOGUE TEST FAILED · ${failed.length} assertion${failed.length === 1 ? '' : 's'}`
    : 'FULL CATALOGUE TEST PASSED · 1,000 rows / 50 pages / 6 columns';
  document.title = failed.length ? 'FULL TEST FAILED' : 'FULL TEST PASSED';
} catch (error) {
  resultElement.className = 'fail';
  resultElement.textContent = `FULL CATALOGUE TEST FAILED · ${error.message}`;
  details.textContent = error.stack;
  document.title = 'FULL TEST FAILED';
}
