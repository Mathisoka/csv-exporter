const DEFAULT_MAX_ROWS = 5000;
const IGNORED_TEXT_ELEMENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const NEXT_TEXT = /^(next|next page|next ›|suivant|suivante|page suivante|›|»|→)$/i;
const PREVIOUS_TEXT = /^(previous|prev|back|précédent|précédente|‹|«|←)$/i;

export function cleanText(value) {
  return String(value ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isHidden(element) {
  for (let current = element; current?.nodeType === 1; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return true;
    const style = current.style;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
  }
  return false;
}

function elementText(element) {
  if (!element) return '';
  let text = '';
  const walker = element.ownerDocument.createTreeWalker(
    element,
    globalThis.NodeFilter?.SHOW_TEXT ?? 4,
    {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || IGNORED_TEXT_ELEMENTS.has(parent.tagName)) {
          return globalThis.NodeFilter?.FILTER_REJECT ?? 2;
        }
        return globalThis.NodeFilter?.FILTER_ACCEPT ?? 1;
      },
    },
  );

  const parts = [];
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
  text = cleanText(parts.join(' '));
  if (text) return text;

  const image = element.matches?.('img[alt]') ? element : element.querySelector?.('img[alt]');
  return cleanText(image?.getAttribute('alt'));
}

function uniqueLabels(labels) {
  const seen = new Map();
  return labels.map((label, index) => {
    const base = cleanText(label) || `Column ${index + 1}`;
    const count = (seen.get(base.toLocaleLowerCase()) ?? 0) + 1;
    seen.set(base.toLocaleLowerCase(), count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function boundedSpan(cell, attribute, maximum) {
  const parsed = Number.parseInt(cell.getAttribute(attribute) ?? '1', 10);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(1, parsed)) : 1;
}

function tableMatrix(table) {
  const sourceRows = Array.from(table.querySelectorAll('tr')).filter(
    (row) => row.closest('table') === table && !isHidden(row),
  );
  const matrix = [];
  const metadata = [];

  sourceRows.forEach((row, rowIndex) => {
    matrix[rowIndex] ??= [];
    let columnIndex = 0;
    const cells = Array.from(row.children).filter((cell) => /^(TD|TH)$/.test(cell.tagName));

    for (const cell of cells) {
      while (matrix[rowIndex][columnIndex] !== undefined) columnIndex += 1;
      const colSpan = boundedSpan(cell, 'colspan', 100);
      const rowSpan = boundedSpan(cell, 'rowspan', sourceRows.length);
      const value = elementText(cell);

      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        const targetRow = rowIndex + rowOffset;
        if (targetRow >= sourceRows.length) break;
        matrix[targetRow] ??= [];
        for (let columnOffset = 0; columnOffset < colSpan; columnOffset += 1) {
          matrix[targetRow][columnIndex + columnOffset] =
            rowOffset === 0 && columnOffset === 0 ? value : '';
        }
      }
      columnIndex += colSpan;
    }

    metadata.push({
      inHead: Boolean(row.closest('thead')),
      inFoot: Boolean(row.closest('tfoot')),
      hasHeaderCell: cells.some((cell) => cell.tagName === 'TH'),
    });
  });

  return { matrix, metadata };
}

function extractTable(table) {
  if (isHidden(table)) return null;
  const { matrix, metadata } = tableMatrix(table);
  if (matrix.length < 2) return null;

  const columnCount = Math.max(0, ...matrix.map((row) => row.length));
  if (columnCount < 2) return null;

  let headerIndexes = metadata
    .map((meta, index) => (meta.inHead ? index : -1))
    .filter((index) => index >= 0);
  if (headerIndexes.length === 0) {
    const firstHeader = metadata.findIndex((meta) => meta.hasHeaderCell);
    if (firstHeader >= 0 && firstHeader < 3) headerIndexes = [firstHeader];
  }

  const headerSet = new Set(headerIndexes);
  const labels = Array.from({ length: columnCount }, (_, columnIndex) => {
    const parts = headerIndexes
      .map((rowIndex) => matrix[rowIndex]?.[columnIndex])
      .filter(Boolean)
      .filter((value, index, values) => values.indexOf(value) === index);
    return parts.join(' / ') || `Column ${columnIndex + 1}`;
  });

  const rows = matrix
    .map((row, index) => ({ row, index }))
    .filter(({ index }) => !headerSet.has(index) && !metadata[index]?.inFoot)
    .map(({ row }) => Array.from({ length: columnCount }, (_, index) => row[index] ?? ''))
    .filter((row) => row.some(Boolean));

  if (rows.length < 1) return null;
  const hasSemanticHeader = headerIndexes.length > 0;
  return {
    kind: 'table',
    columns: uniqueLabels(labels),
    rows,
    score: rows.length * columnCount * 2 + (hasSemanticHeader ? 30 : 0),
  };
}

function absoluteUrl(element, attribute, document) {
  const raw = element?.getAttribute(attribute);
  if (!raw) return '';
  try {
    return new URL(raw, document.baseURI).href;
  } catch {
    return raw;
  }
}

function semanticValue(element, kind) {
  if (!element) return '';
  const content = element.getAttribute('content');
  if (content) return cleanText(content);
  if (kind === 'date' && element.getAttribute('datetime')) {
    return cleanText(element.getAttribute('datetime'));
  }
  if (kind === 'rating') {
    const explicit = element.getAttribute('data-rating') || element.getAttribute('aria-label');
    if (explicit) return cleanText(explicit);
    const text = elementText(element);
    if (text) return text;
    const ignored = new Set(['rating', 'ratings', 'star', 'stars', 'star-rating', 'review', 'reviews']);
    const state = Array.from(element.classList).find(
      (className) => !ignored.has(className.toLocaleLowerCase()),
    );
    if (state) return cleanText(state);
  }
  return elementText(element);
}

const LIST_FIELDS = [
  {
    label: 'Title',
    selector: '[itemprop="name"], h1, h2, h3, h4, h5, h6, [class*="title" i], [class*="name" i]',
  },
  {
    label: 'Price',
    selector: '[itemprop="price"], [class*="price" i], [class*="amount" i]',
  },
  {
    label: 'Availability',
    selector: '[itemprop="availability"], [class*="availability" i], [class*="stock" i], [class*="inventory" i]',
  },
  {
    label: 'Rating',
    selector: '[itemprop="ratingValue"], [class*="rating" i], [class*="stars" i]',
    kind: 'rating',
  },
  { label: 'Date', selector: 'time[datetime], time, [class*="date" i]', kind: 'date' },
  { label: 'Author', selector: '[itemprop="author"], [rel="author"], [class*="author" i]' },
  {
    label: 'Location',
    selector: '[itemprop="address"], [class*="location" i], [class*="address" i]',
  },
  {
    label: 'Description',
    selector: '[itemprop="description"], [class*="description" i], [class*="summary" i]',
  },
];

function findVisible(item, selector) {
  const matches = Array.from(item.querySelectorAll(selector)).filter((element) => !isHidden(element));
  // Prefer the most specific match: .price_color instead of a wrapping .product_price.
  return matches.find((element) => !matches.some(
    (other) => other !== element && element.contains(other),
  )) ?? null;
}

function extractListItem(item, document) {
  const values = new Map();
  let titleElement = null;

  for (const field of LIST_FIELDS) {
    const element = findVisible(item, field.selector);
    const titledLink = field.label === 'Title'
      ? element?.querySelector('a[title]') ?? (element?.matches('a[title]') ? element : null)
      : null;
    const value = cleanText(titledLink?.getAttribute('title')) || semanticValue(element, field.kind);
    if (value) values.set(field.label, value);
    if (field.label === 'Title') titleElement = element;
  }

  const link = titleElement?.closest('a[href]')
    ?? titleElement?.querySelector('a[href]')
    ?? findVisible(item, 'a[href]');
  const url = absoluteUrl(link, 'href', document);
  if (url) values.set('URL', url);

  const image = findVisible(item, 'img[src], img[data-src]');
  const imageUrl = absoluteUrl(image, image?.hasAttribute('src') ? 'src' : 'data-src', document);
  if (imageUrl) values.set('Image', imageUrl);

  const meaningfulFields = Array.from(values.keys()).filter(
    (key) => !['Title', 'URL', 'Image'].includes(key),
  );
  if (!values.has('Title') || meaningfulFields.length === 0) {
    const text = elementText(item);
    if (text) values.set('Text', text);
  }

  return values;
}

function childGroupKey(element) {
  const classes = Array.from(element.classList)
    .filter((name) => !/^(active|selected|odd|even|first|last|hidden)$/i.test(name))
    .sort();
  return `${element.tagName}.${classes.join('.')}`;
}

function extractListGroup(items, document) {
  const visibleItems = items.filter((item) => !isHidden(item) && elementText(item));
  if (visibleItems.length < 3) return null;

  const itemValues = visibleItems.map((item) => extractListItem(item, document));
  const preferredOrder = [
    ...LIST_FIELDS.map((field) => field.label),
    'URL',
    'Image',
    'Text',
  ];
  const columns = preferredOrder.filter((label) => {
    const count = itemValues.filter((values) => values.has(label)).length;
    return count >= Math.min(2, visibleItems.length);
  });
  if (columns.length === 0) return null;

  const rows = itemValues.map((values) => columns.map((column) => values.get(column) ?? ''));
  const filledCells = rows.flat().filter(Boolean).length;
  const density = filledCells / (rows.length * columns.length);
  return {
    kind: 'list',
    columns: uniqueLabels(columns),
    rows,
    // Rich records beat long but shallow navigation lists (often just text + URL).
    score: rows.length * columns.length * (columns.length + 1) + Math.round(density * 20),
  };
}

function extractRepeatedLists(document) {
  const candidates = [];
  const containers = Array.from(
    document.body?.querySelectorAll('ul, ol, div, section, main, article') ?? [],
  ).slice(0, 4000);

  for (const container of containers) {
    if (container.closest('table')) continue;
    const groups = new Map();
    for (const child of Array.from(container.children)) {
      const key = childGroupKey(child);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(child);
    }
    for (const items of groups.values()) {
      if (items.length < 3) continue;
      const candidate = extractListGroup(items, document);
      if (candidate) candidates.push(candidate);
    }
  }
  return candidates;
}

function controlText(control) {
  if (control.matches('input')) return cleanText(control.value);
  return cleanText(
    control.getAttribute('aria-label')
      || control.getAttribute('title')
      || elementText(control),
  );
}

function isDisabled(control) {
  return Boolean(
    control.disabled
      || control.getAttribute('aria-disabled') === 'true'
      || /\bdisabled\b/i.test(control.className)
      || control.closest('li.disabled, [aria-disabled="true"]'),
  );
}

export function findNextPageControl(document) {
  const headLink = document.querySelector('head link[rel~="next" i][href]');
  const candidates = Array.from(
    document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"]'),
  ).filter((control) => !isHidden(control) && !isDisabled(control));

  let best = null;
  for (const control of candidates) {
    const text = controlText(control);
    const aria = cleanText(control.getAttribute('aria-label'));
    const rel = cleanText(control.getAttribute('rel'));
    const classAndId = `${control.className} ${control.id}`;
    let score = 0;

    if (/\bnext\b/i.test(rel)) score += 120;
    if (/\bnext\b|\bsuivant/i.test(aria)) score += 100;
    if (NEXT_TEXT.test(text)) score += 90;
    if (/\bnext\b|\bsuivant/i.test(classAndId)) score += 55;
    if (control.closest('[class*="pagination" i], nav')) score += 20;
    if (PREVIOUS_TEXT.test(text) || /\b(prev|previous|back)\b/i.test(classAndId)) score -= 150;
    if (/next/i.test(text) && text.length > 40) score -= 40;

    if (score > best?.score || (score > 0 && !best)) {
      best = { control, score };
    }
  }

  if (headLink && (!best || best.score < 100)) {
    return { href: absoluteUrl(headLink, 'href', document), control: null };
  }
  if (!best || best.score < 55) return null;
  return {
    control: best.control,
    href: best.control.matches('a[href]')
      ? absoluteUrl(best.control, 'href', document)
      : '',
  };
}

export function advanceToNextPage(document) {
  const next = findNextPageControl(document);
  if (!next) return { found: false, clicked: false };

  if (next.control) {
    next.control.click();
  } else if (next.href) {
    document.location.assign(next.href);
  } else {
    return { found: false, clicked: false };
  }
  return { found: true, clicked: true };
}

export function extractPage(document, { maxRows = DEFAULT_MAX_ROWS } = {}) {
  const candidates = [];
  for (const table of Array.from(document.querySelectorAll('table')).slice(0, 500)) {
    const candidate = extractTable(table);
    if (candidate) candidates.push(candidate);
  }
  candidates.push(...extractRepeatedLists(document));
  candidates.sort((left, right) => right.score - left.score);

  const best = candidates[0] ?? { kind: 'empty', columns: [], rows: [] };
  const hasNextPage = Boolean(findNextPageControl(document));
  return {
    kind: best.kind,
    columns: best.columns,
    rows: best.rows.slice(0, maxRows),
    truncated: best.rows.length > maxRows,
    url: document.location?.href ?? document.baseURI,
    title: cleanText(document.title),
    hasNextPage,
  };
}
