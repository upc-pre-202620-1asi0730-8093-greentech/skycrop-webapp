const storageKey = 'skycrop-session';

export function readStoredSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (saved?.user?.id != null && saved?.token && saved.expiresAt > Date.now()) {
      return saved;
    }
    if (saved) sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage may be disabled. */
  }
  return null;
}

export function writeStoredSession(session) {
  try {
    if (session?.user && session?.token) {
      sessionStorage.setItem(storageKey, JSON.stringify(session));
    } else {
      sessionStorage.removeItem(storageKey);
    }
  } catch {
    /* Private browsing can reject persistence. */
  }
}

export function getAuthToken() {
  return readStoredSession()?.token ?? null;
}
