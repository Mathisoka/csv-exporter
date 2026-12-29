const extension = globalThis.browser ?? globalThis.chrome;

export function getExtensionApi() {
  return extension;
}

export async function getActiveSourceTab() {
  const tabs = await extension.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab?.id) throw new Error('No active tab was found.');
  return tab;
}

function assertSupportedUrl(url = '') {
  if (/^(chrome|edge|about|devtools|moz-extension|chrome-extension):/i.test(url)) {
    throw new Error('Browser internal pages cannot be exported. Open a regular web page and try again.');
  }
  if (/^https:\/\/(chrome\.google\.com\/webstore|addons\.mozilla\.org)/i.test(url)) {
    throw new Error('The browser add-on store blocks extensions. Try the exporter on another page.');
  }
}

function friendlyInjectionError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (/cannot access|missing host permission|permission|denied|not allowed/i.test(message)) {
    return new Error(
      'The exporter cannot access this page. If it is a local file, allow file URL access in the extension settings. Pagination across different domains is not supported.',
    );
  }
  return new Error(`The page could not be read: ${message}`);
}

async function sendMessage(tabId, message) {
  const response = await extension.tabs.sendMessage(tabId, message);
  if (!response?.ok) throw new Error(response?.error || 'The page did not respond.');
  return response.data ?? response;
}

async function ping(tabId) {
  return sendMessage(tabId, { type: 'oce:ping' });
}

async function ensureContentScript(tabId) {
  const tab = await extension.tabs.get(tabId);
  assertSupportedUrl(tab.url);
  try {
    await ping(tabId);
    return;
  } catch {
    // The script is not present yet, or the page has just navigated.
  }

  try {
    await extension.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await ping(tabId);
  } catch (error) {
    throw friendlyInjectionError(error);
  }
}

export async function extractFromTab(tabId) {
  await ensureContentScript(tabId);
  return sendMessage(tabId, { type: 'oce:extract' });
}

export async function advanceToNextPage(tabId) {
  await ensureContentScript(tabId);
  return sendMessage(tabId, { type: 'oce:next' });
}
