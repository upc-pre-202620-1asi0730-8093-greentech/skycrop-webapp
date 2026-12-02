import {defineStore} from 'pinia';
import {ref} from 'vue';
import {SubscriptionsApi} from '../infrastructure/subscriptions-api.js';
import {
  readLocalBillingState,
  writeLocalBillingState,
} from '../infrastructure/local-subscriptions-storage.js';
import {
  SubscriptionPlan,
  isActiveSubscription,
  renewalDate,
} from '../domain/model/subscription-plan.js';

const subscriptionsApi = new SubscriptionsApi();

function upsertRecord(collection, record) {
  if (!record || record.id == null) return collection;
  const exists = collection.some(item => String(item.id) === String(record.id));
  if (!exists) return [...collection, record];
  return collection.map(item => String(item.id) === String(record.id) ? record : item);
}

function mergeRecords(remote, local) {
  const merged = [...remote];
  for (const item of local) {
    if (!merged.some(existing => String(existing.id) === String(item.id))) {
      merged.push(item);
    }
  }
  return merged;
}

/** Coordinates subscription plans, active subscriptions and PayPal Sandbox payments. */
export const useSubscriptionsStore = defineStore('subscriptions', () => {
  const plans = ref([]);
  const subscriptions = ref([]);
  const payments = ref([]);

  async function load() {
    const [catalogue, records, transactions] = await Promise.all([
      subscriptionsApi.getPlans(),
      subscriptionsApi.getSubscriptions(),
      subscriptionsApi.getPayments(),
    ]);

    const local = readLocalBillingState();
    plans.value = catalogue.map(item => new SubscriptionPlan(item));
    subscriptions.value = mergeRecords(records, local.subscriptions);
    payments.value = mergeRecords(transactions, local.payments);
  }

  async function createPayPalOrder(planId) {
    const plan = plans.value.find(
      item => String(item.id) === String(planId),
    );

    if (!plan) {
      throw new Error('billing.planNotFound');
    }

    if (subscriptions.value.some(item => isActiveSubscription(item))) {
      throw new Error('billing.alreadyActive');
    }

    try {
      const order = await subscriptionsApi.createPayPalOrder(plan.id);
      if (!order?.orderId) {
        throw new Error('billing.paypalError');
      }
      return order.orderId;
    } catch (error) {
      const status = error?.response?.status;
      if (status === 409) throw new Error('billing.alreadyActive');
      if (status === 404) throw new Error('billing.planNotFound');
      if (status === 400) throw new Error('billing.invalidPlan');
      throw error;
    }
  }

  async function capturePayPalOrder(orderId) {
    if (!orderId) {
      throw new Error('billing.paypalError');
    }

    try {
      const result = await subscriptionsApi.capturePayPalOrder(orderId);
      if (result?.subscription) {
        subscriptions.value = upsertRecord(subscriptions.value, result.subscription);
      }
      if (result?.payment) {
        payments.value = upsertRecord(payments.value, result.payment);
      }
      return result?.payment;
    } catch (error) {
      const status = error?.response?.status;
      if (status === 409) throw new Error('billing.alreadyActive');
      if (status === 404) throw new Error('billing.paymentNotFound');
      if (status === 400 || status === 422) throw new Error('billing.paypalDeclined');
      throw error;
    }
  }

  function recordClientPayPalPayment(plan, orderId, captureDetails = null) {
    const now = new Date().toISOString();
    const stamp = Date.now();
    const subscription = {
      id: `local-sub-${stamp}`,
      planId: plan.id,
      planName: plan.name,
      status: 'ACTIVE',
      startedAt: now,
      expiresAt: renewalDate(now),
    };
    const captureStatus = String(captureDetails?.status ?? 'COMPLETED').toUpperCase();
    const paymentStatus = captureStatus === 'COMPLETED' || captureStatus === 'APPROVED'
      ? 'APPROVED'
      : 'PENDING';
    const payment = {
      id: `local-pay-${stamp}`,
      subscriptionId: subscription.id,
      amount: plan.price,
      currency: plan.currency,
      status: paymentStatus,
      createdAt: now,
      provider: 'PayPal Sandbox',
      externalOrderId: orderId || captureDetails?.id || '',
    };

    const local = readLocalBillingState();
    const nextLocal = {
      subscriptions: upsertRecord(local.subscriptions, subscription),
      payments: upsertRecord(local.payments, payment),
    };
    writeLocalBillingState(nextLocal);

    subscriptions.value = upsertRecord(subscriptions.value, subscription);
    payments.value = upsertRecord(payments.value, payment);
    return payment;
  }

  async function cancelPayPalOrder(orderId) {
    if (!orderId) return null;
    try {
      const result = await subscriptionsApi.cancelPayPalOrder(orderId);
      if (result?.subscription) {
        subscriptions.value = upsertRecord(subscriptions.value, result.subscription);
      }
      if (result?.payment) {
        payments.value = upsertRecord(payments.value, result.payment);
      }
      return result;
    } catch {
      return null;
    }
  }

  async function cancel(id) {
    const subscription = subscriptions.value.find(
      item => String(item.id) === String(id),
    );

    if (!isActiveSubscription(subscription)) {
      throw new Error('billing.noActive');
    }

    if (String(id).startsWith('local-sub-')) {
      const updated = {...subscription, status: 'CANCELLED'};
      const local = readLocalBillingState();
      writeLocalBillingState({
        ...local,
        subscriptions: upsertRecord(local.subscriptions, updated),
      });
      subscriptions.value = upsertRecord(subscriptions.value, updated);
      return;
    }

    const updated = await subscriptionsApi.cancelSubscription(id);
    subscriptions.value = upsertRecord(subscriptions.value, updated);
  }

  return {
    plans,
    subscriptions,
    payments,
    load,
    createPayPalOrder,
    capturePayPalOrder,
    recordClientPayPalPayment,
    cancelPayPalOrder,
    cancel,
  };
});