import {defineStore} from 'pinia';
import {ref} from 'vue';
import {EmailAddress} from '../domain/model/email-address.js';
import {IamApi} from '../infrastructure/iam-api.js';
import {readStoredSession, writeStoredSession} from '../infrastructure/token-storage.js';

const iamApi = new IamApi();
const sessionTtlMs = 8 * 60 * 60 * 1000;
const publicUser = (user) => ({id: user.id, name: user.name, email: user.email});

export const useSessionStore = defineStore('session', () => {
  const user = ref(null);
  const token = ref(null);
  const challenge = ref(null);
  const expiresAt = ref(0);

  const saved = readStoredSession();
  if (saved) {
    user.value = publicUser(saved.user);
    token.value = saved.token;
    expiresAt.value = saved.expiresAt;
  }

  function setSession(resource) {
    if (resource?.id != null && resource?.token) {
      user.value = publicUser(resource);
      token.value = resource.token;
      expiresAt.value = Date.now() + sessionTtlMs;
      writeStoredSession({user: user.value, token: token.value, expiresAt: expiresAt.value});
    } else {
      user.value = null;
      token.value = null;
      expiresAt.value = 0;
      writeStoredSession(null);
    }
  }

  function logout() {
    setSession(null);
    challenge.value = null;
  }

  function isSignedIn() {
    if ((user.value || token.value) && expiresAt.value <= Date.now()) {
      logout();
    }
    return Boolean(user.value && token.value);
  }

  async function register({name, email, password, acceptedTerms}) {
    const normalizedEmail = new EmailAddress(email).value;
    const trimmedName = String(name ?? '').trim();
    if (!trimmedName || !password || password.length < 8 || !acceptedTerms) {
      throw new Error('account.invalidRegistration');
    }

    try {
      const authenticated = await iamApi.signUp({
        name: trimmedName,
        email: normalizedEmail,
        password
      });
      setSession(authenticated);
    } catch (error) {
      const status = error?.response?.status;
      if (status === 409) throw new Error('account.duplicateEmail');
      if (status === 400) throw new Error('account.invalidRegistration');
      throw error;
    }
  }

  async function login({email, password}) {
    const normalizedEmail = new EmailAddress(email).value;
    if (!password) throw new Error('account.invalidCredentials');

    try {
      const authenticated = await iamApi.signIn({
        email: normalizedEmail,
        password
      });
      setSession(authenticated);
      return true;
    } catch (error) {
      const status = error?.response?.status;
      if (status === 400 || status === 401) throw new Error('account.invalidCredentials');
      throw error;
    }
  }

  async function requestRecovery(email) {
    new EmailAddress(email);
    throw new Error('account.recoveryUnavailable');
  }

  async function verifyChallenge() {
    challenge.value = null;
    throw new Error('account.recoveryUnavailable');
  }

  async function updateName(name) {
    const trimmedName = String(name ?? '').trim();
    if (!trimmedName || !user.value || !token.value) {
      throw new Error('account.invalidRegistration');
    }
    user.value = {...user.value, name: trimmedName};
    writeStoredSession({user: user.value, token: token.value, expiresAt: expiresAt.value});
  }

  return {user, token, challenge, isSignedIn, register, login, logout, requestRecovery, verifyChallenge, updateName};
});
