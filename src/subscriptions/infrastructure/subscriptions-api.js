import {BaseApi} from '../../shared/infrastructure/base-api.js';

const plansPath = import.meta.env.VITE_SKYCROP_SUBSCRIPTION_PLANS_ENDPOINT_PATH || '/subscription-plans';
const subscriptionsPath = import.meta.env.VITE_SKYCROP_SUBSCRIPTIONS_ENDPOINT_PATH || '/subscriptions';
const paymentsPath = import.meta.env.VITE_SKYCROP_PAYMENTS_ENDPOINT_PATH || '/payments';

/** HTTP operations for subscription plans, subscriptions and PayPal payments. */
export class SubscriptionsApi extends BaseApi {
  async getPlans() {
    const {data} = await this.http.get(plansPath);
    return Array.isArray(data) ? data : [];
  }

  async getSubscriptions() {
    const {data} = await this.http.get(subscriptionsPath);
    return Array.isArray(data) ? data : [];
  }

  async getPayments() {
    const {data} = await this.http.get(paymentsPath);
    return Array.isArray(data) ? data : [];
  }

  async createPayPalOrder(planId) {
    const {data} = await this.http.post(`${paymentsPath}/paypal/orders`, {planId});
    return data;
  }

  async capturePayPalOrder(orderId) {
    const {data} = await this.http.post(
      `${paymentsPath}/paypal/orders/${encodeURIComponent(orderId)}/capture`,
    );
    return data;
  }

  async cancelPayPalOrder(orderId) {
    const {data} = await this.http.post(
      `${paymentsPath}/paypal/orders/${encodeURIComponent(orderId)}/cancel`,
    );
    return data;
  }

  async cancelSubscription(subscriptionId) {
    const {data} = await this.http.post(
      `${subscriptionsPath}/${encodeURIComponent(subscriptionId)}/cancel`,
    );
    return data;
  }
}