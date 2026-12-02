import {readStoredSession} from '../../iam/infrastructure/token-storage.js';

const STORAGE_PREFIX = 'skycrop.local.billing.';

function getStorage() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function getStorageKey() {
  const userId = readStoredSession()?.user?.id ?? 'guest';
  return `${STORAGE_PREFIX}${userId}`;
}

export function readLocalBillingState() {
  const storage = getStorage();
  if (!storage) return {subscriptions: [], payments: []};

  try {
    const raw = storage.getItem(getStorageKey());
    if (!raw) return {subscriptions: [], payments: []};
    const parsed = JSON.parse(raw);
    return {
      subscriptions: Array.isArray(parsed?.subscriptions) ? parsed.subscriptions : [],
      payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
    };
  } catch {
    return {subscriptions: [], payments: []};
  }
}

export function writeLocalBillingState(state) {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.setItem(
      getStorageKey(),
      JSON.stringify({
        subscriptions: Array.isArray(state?.subscriptions) ? state.subscriptions : [],
        payments: Array.isArray(state?.payments) ? state.payments : [],
      }),
    );
  } catch {
    // Ignore storage quota errors and keep in-memory state.
  }
}
