import { emptyAggregate, mergeExtraction } from './data.js';

export const DEFAULT_EXPORT_OPTIONS = {
  followPagination: true,
  maxPages: 20,
  maxRows: 50000,
  timeoutMs: 20000,
  settleMs: 450,
};

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function contentSignature(extraction) {
  return JSON.stringify({
    columns: extraction.columns,
    count: extraction.rows.length,
    first: extraction.rows.slice(0, 2),
    last: extraction.rows.slice(-2),
  });
}

function pageSignature(extraction) {
  return JSON.stringify({ url: extraction.url, content: contentSignature(extraction) });
}

async function waitForNextPage(client, tabId, previous, options, shouldCancel) {
  const deadline = Date.now() + options.timeoutMs;
  const delay = options.sleep ?? sleep;
  let lastError = null;

  while (Date.now() < deadline) {
    if (shouldCancel()) return null;
    await delay(250);
    try {
      const candidate = await client.extract(tabId);
      const changed = candidate.url !== previous.url
        || contentSignature(candidate) !== contentSignature(previous);
      if (changed) {
        await delay(options.settleMs);
        const settled = await client.extract(tabId);
        return settled;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  throw new Error(`The next page did not change within ${Math.round(options.timeoutMs / 1000)} seconds.`);
}

export async function runExport({
  tabId,
  options: suppliedOptions = {},
  client,
  onUpdate = async () => {},
  shouldCancel = () => false,
}) {
  const options = { ...DEFAULT_EXPORT_OPTIONS, ...suppliedOptions };
  options.maxPages = Math.max(1, Math.floor(Number(options.maxPages) || 1));
  let aggregate = emptyAggregate();
  const warnings = [];
  const visited = new Set();
  let cancelled = false;
  let extraction = await client.extract(tabId);

  while (true) {
    if (shouldCancel()) {
      cancelled = true;
      break;
    }

    const signature = pageSignature(extraction);
    if (visited.has(signature)) {
      warnings.push('Pagination returned a page that was already collected. The export stopped to avoid a loop.');
      break;
    }
    visited.add(signature);

    const merged = mergeExtraction(aggregate, extraction, {
      deduplicate: options.deduplicate !== false,
    });
    aggregate = merged.aggregate;
    if (aggregate.rows.length > options.maxRows) {
      aggregate = { ...aggregate, rows: aggregate.rows.slice(0, options.maxRows) };
      warnings.push(`The row limit of ${options.maxRows.toLocaleString()} was reached.`);
      await onUpdate({ ...aggregate, status: 'running' });
      break;
    }
    await onUpdate({ ...aggregate, status: 'running' });

    if (!options.followPagination || !extraction.hasNextPage) break;
    if (aggregate.pages >= options.maxPages) {
      warnings.push(`Stopped at the page limit (${options.maxPages}). Increase it to collect more pages.`);
      break;
    }

    try {
      const previous = extraction;
      const advanced = await client.advance(tabId);
      if (!advanced.found) break;
      const next = await waitForNextPage(client, tabId, previous, options, shouldCancel);
      if (!next) {
        cancelled = true;
        break;
      }
      extraction = next;
    } catch (error) {
      warnings.push(
        `Pagination stopped after ${aggregate.pages} page${aggregate.pages === 1 ? '' : 's'}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      break;
    }
  }

  const result = { ...aggregate, warnings, cancelled, status: cancelled ? 'cancelled' : 'ready' };
  await onUpdate(result);
  return result;
}
