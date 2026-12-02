const STORAGE_KEY = 'skycrop.local.diagnoses';

function getStorage() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function readLocalDiagnoses() {
  const storage = getStorage();
  if (!storage) return [];

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function findLocalDiagnosisById(id) {
  return readLocalDiagnoses().find((item) => String(item.id) === String(id)) ?? null;
}

export function saveLocalDiagnosis(resource) {
  const storage = getStorage();
  const existing = readLocalDiagnoses().filter((item) => String(item.id) !== String(resource.id));
  const updated = [resource, ...existing];

  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors and keep in-memory state.
    }
  }

  return resource;
}
