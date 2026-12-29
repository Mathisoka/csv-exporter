export function emptyAggregate() {
  return { columns: [], rows: [], pages: 0, duplicates: 0 };
}

function normalizedRowKey(row) {
  return JSON.stringify(row.map((value) => String(value ?? '').trim()));
}

export function mergeExtraction(aggregate, extraction, { deduplicate = true } = {}) {
  const columns = [...aggregate.columns];
  const columnLookup = new Map(
    columns.map((label, index) => [label.trim().toLocaleLowerCase(), index]),
  );
  const sourceIndexes = extraction.columns.map((label) => {
    const key = label.trim().toLocaleLowerCase();
    if (columnLookup.has(key)) return columnLookup.get(key);
    const index = columns.length;
    columns.push(label);
    columnLookup.set(key, index);
    return index;
  });

  const rows = aggregate.rows.map((row) => {
    const copy = [...row];
    while (copy.length < columns.length) copy.push('');
    return copy;
  });
  const seen = new Set(rows.map(normalizedRowKey));
  let duplicates = 0;
  let added = 0;

  for (const sourceRow of extraction.rows) {
    const row = Array(columns.length).fill('');
    sourceIndexes.forEach((targetIndex, sourceIndex) => {
      row[targetIndex] = String(sourceRow[sourceIndex] ?? '');
    });
    const key = normalizedRowKey(row);
    if (deduplicate && seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    rows.push(row);
    added += 1;
  }

  return {
    aggregate: { columns, rows, pages: aggregate.pages + 1, duplicates: aggregate.duplicates + duplicates },
    added,
    duplicates,
  };
}

export function selectColumns(aggregate, selectedIndexes) {
  const indexes = selectedIndexes.filter(
    (index) => Number.isInteger(index) && index >= 0 && index < aggregate.columns.length,
  );
  return {
    columns: indexes.map((index) => aggregate.columns[index]),
    rows: aggregate.rows.map((row) => indexes.map((index) => row[index] ?? '')),
  };
}

export function protectSpreadsheetFormula(value) {
  const text = String(value ?? '');
  return /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
}

function escapeCell(value, separator, protectFormulas) {
  let text = String(value ?? '');
  if (protectFormulas) text = protectSpreadsheetFormula(text);
  const escaped = text.replace(/"/g, '""');
  const needsQuotes = escaped.includes('"')
    || escaped.includes(separator)
    || /[\r\n]/.test(escaped)
    || /^\s|\s$/.test(escaped);
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function serializeDelimited(
  columns,
  rows,
  { separator = ',', protectFormulas = true } = {},
) {
  if (![',', ';', '\t'].includes(separator)) throw new Error('Unsupported delimiter.');
  const lines = [columns.map((value) => escapeCell(value, separator, protectFormulas)).join(separator)];
  for (const row of rows) {
    lines.push(row.map((value) => escapeCell(value, separator, protectFormulas)).join(separator));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function safeFilename(title, extension = 'csv') {
  const base = String(title || 'web-export')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .toLowerCase() || 'web-export';
  const date = new Date().toISOString().slice(0, 10);
  return `${base}-${date}.${extension}`;
}
