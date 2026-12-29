import { advanceToNextPage, extractPage } from './extractor.js';

export async function handleMessage(message) {
  switch (message?.type) {
    case 'oce:ping':
      return { ok: true };
    case 'oce:extract':
      return { ok: true, data: extractPage(document, message.options) };
    case 'oce:next':
      return { ok: true, data: advanceToNextPage(document) };
    default:
      return { ok: false, error: `Unknown message: ${message?.type ?? 'none'}` };
  }
}
