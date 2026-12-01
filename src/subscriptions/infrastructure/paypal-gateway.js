import {loadScript} from '@paypal/paypal-js';

export function getPayPalClientId() {
  return String(import.meta.env.VITE_PAYPAL_CLIENT_ID ?? '').trim();
}

export function isPayPalConfigured() {
  return getPayPalClientId().length > 0;
}

export function resolvePayPalLocale(locale) {
  return String(locale ?? '').toLowerCase().startsWith('es') ? 'es_ES' : 'en_US';
}

export async function loadPayPalSdk({currency = 'USD', locale = 'en'} = {}) {
  const clientId = getPayPalClientId();
  if (!clientId) {
    throw new Error('billing.paypalNotConfigured');
  }

  const paypal = await loadScript({
    clientId,
    currency: String(currency || 'USD').toUpperCase(),
    intent: 'capture',
    components: 'buttons',
    locale: resolvePayPalLocale(locale),
  });

  if (!paypal?.Buttons) {
    throw new Error('billing.paypalLoadError');
  }

  return paypal;
}
