const extension = globalThis.browser ?? globalThis.chrome;
const storage = extension.storage.session ?? extension.storage.local;
const prefix = 'csv-exporter:session:';

export async function saveSession(session) {
  const updated = { ...session, updatedAt: Date.now() };
  await storage.set({ [`${prefix}${session.id}`]: updated });
  return updated;
}

export async function loadSession(id) {
  const key = `${prefix}${id}`;
  const result = await storage.get(key);
  return result[key] ?? null;
}

export async function removeSession(id) {
  await storage.remove(`${prefix}${id}`);
}
