import {defineStore} from 'pinia';
import {ref} from 'vue';
import {SubscriptionsApi} from '../infrastructure/subscriptions-api.js';
import {
  SubscriptionPlan,
  isActiveSubscription,
} from '../domain/model/subscription-plan.js';

const subscriptionsApi = new SubscriptionsApi();

function upsertRecord(collection, record) {
  if (!record || record.id == null) return collection;
  const exists = collection.some(item => String(item.id) === String(record.id));
  if (!exists) return [...collection, record];
  return collection.map(item => String(item.id) === String(record.id) ? record : item);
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

    plans.value = catalogue.map(item => new SubscriptionPlan(item));
    subscriptions.value = records;
    payments.value = transactions;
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
    cancelPayPalOrder,
    cancel,
  };
});