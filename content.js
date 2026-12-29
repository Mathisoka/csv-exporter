/* Content-script bootstrap. The extraction engine is loaded as an ES module. */
(() => {
  if (globalThis.__oneClickCsvExporterLoaded) return;
  globalThis.__oneClickCsvExporterLoaded = true;

  const isFirefox = Boolean(globalThis.browser?.runtime);
  const extension = globalThis.browser ?? globalThis.chrome;
  let apiPromise;

  const loadApi = () => {
    apiPromise ??= import(extension.runtime.getURL('src/content-api.js'));
    return apiPromise;
  };

  const handle = async (message) => {
    try {
      const api = await loadApi();
      return await api.handleMessage(message);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };

  if (isFirefox) {
    extension.runtime.onMessage.addListener((message) => {
      if (!message?.type?.startsWith('oce:')) return undefined;
      return handle(message);
    });
    return;
  }

  extension.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message?.type?.startsWith('oce:')) return false;
    handle(message).then(sendResponse);
    return true;
  });
})();
