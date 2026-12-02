<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {useI18n} from 'vue-i18n';
import {useRoute, useRouter} from 'vue-router';
import {useSubscriptionsStore} from '../../application/subscriptions.store.js';
import {isActiveSubscription} from '../../domain/model/subscription-plan.js';
import {isPayPalConfigured, loadPayPalSdk} from '../../infrastructure/paypal-gateway.js';
import RequestStatus from '../../../shared/presentation/components/request-status.vue';

const store = useSubscriptionsStore();
const {t, n, d, locale} = useI18n();
const route = useRoute();
const router = useRouter();
const busy = ref(false);
const error = ref('');
const success = ref('');

function resolveErrorKey(failure, fallback = 'workspace.requestError') {
  return /^(account|workspace|billing)\.[a-zA-Z]+$/.test(failure?.message)
    ? failure.message
    : fallback;
}

async function run(action, successKey = '') {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    const result = await action();
    success.value = successKey;
    return result;
  } catch (failure) {
    error.value = resolveErrorKey(failure);
  } finally {
    busy.value = false;
  }
}

const loaded = ref(false);
const confirmed = ref(false);
const cancelId = ref(null);
const paypalLoading = ref(false);
const paypalContainerRef = ref(null);
const paypalConfigured = isPayPalConfigured();

let paypalButtonsInstance = null;
let paypalActions = null;
let activeOrderId = null;
let usedClientSideOrder = false;
let renderToken = 0;

const selected = computed(() => store.plans.find(plan => String(plan.id) === String(route.params.planId)));
const active = computed(() => store.subscriptions.find(item => isActiveSubscription(item)));
const result = computed(() => store.payments.find(item => String(item.id) === String(route.params.paymentId)));
const checkout = computed(() => route.name === 'subscription-checkout');
const resultPage = computed(() => route.name === 'payment-result');

async function load() {
  await run(async () => {
    await store.load();
    loaded.value = true;
  });
}

function cleanupPayPal() {
  renderToken += 1;
  paypalActions = null;
  usedClientSideOrder = false;
  if (paypalButtonsInstance && typeof paypalButtonsInstance.close === 'function') {
    try {
      paypalButtonsInstance.close();
    } catch {
      /* Ignore teardown failures on unmounted nodes. */
    }
  }
  paypalButtonsInstance = null;
  if (paypalContainerRef.value) {
    paypalContainerRef.value.innerHTML = '';
  }
}

async function renderPayPalButtons() {
  if (!checkout.value || !loaded.value || !selected.value || active.value || !paypalConfigured) {
    cleanupPayPal();
    return;
  }

  await nextTick();
  if (!paypalContainerRef.value) return;

  cleanupPayPal();
  const token = ++renderToken;
  paypalLoading.value = true;
  error.value = '';

  try {
    const paypal = await loadPayPalSdk({
      currency: selected.value.currency,
      locale: locale.value,
    });

    if (token !== renderToken || !paypalContainerRef.value) return;

    const buttons = paypal.Buttons({
      style: {
        layout: 'vertical',
        color: 'gold',
        shape: 'rect',
        label: 'paypal',
      },
      onInit(_data, actions) {
        paypalActions = actions;
        if (!confirmed.value) {
          actions.disable();
        }
      },
      onClick(_data, actions) {
        if (!confirmed.value) {
          error.value = 'billing.confirmRequired';
          return actions.reject();
        }
        error.value = '';
        return actions.resolve();
      },
      async createOrder(_data, actions) {
        error.value = '';
        success.value = '';
        busy.value = true;
        usedClientSideOrder = false;
        try {
          const orderId = await store.createPayPalOrder(selected.value.id);
          activeOrderId = orderId;
          return orderId;
        } catch (failure) {
          const businessErrors = ['billing.alreadyActive', 'billing.planNotFound', 'billing.invalidPlan'];
          if (businessErrors.includes(failure?.message)) {
            busy.value = false;
            error.value = resolveErrorKey(failure);
            throw failure;
          }

          try {
            usedClientSideOrder = true;
            const orderId = await actions.order.create({
              intent: 'CAPTURE',
              purchase_units: [
                {
                  reference_id: String(selected.value.id),
                  description: `SkyCrop - ${selected.value.name}`,
                  amount: {
                    currency_code: selected.value.currency,
                    value: Number(selected.value.price).toFixed(2),
                  },
                },
              ],
            });
            activeOrderId = orderId;
            return orderId;
          } catch (clientFailure) {
            usedClientSideOrder = false;
            busy.value = false;
            error.value = resolveErrorKey(clientFailure, 'billing.paypalError');
            throw clientFailure;
          }
        }
      },
      async onApprove(data, actions) {
        error.value = '';
        success.value = '';
        busy.value = true;
        try {
          let payment;
          if (usedClientSideOrder) {
            const details = await actions.order.capture();
            payment = store.recordClientPayPalPayment(selected.value, data.orderID, details);
          } else {
            payment = await store.capturePayPalOrder(data.orderID);
          }
          activeOrderId = null;
          usedClientSideOrder = false;
          if (payment?.id != null) {
            await router.push(`/subscriptions/payments/${payment.id}`);
          }
        } catch (failure) {
          error.value = resolveErrorKey(failure, 'billing.paypalDeclined');
        } finally {
          busy.value = false;
        }
      },
      async onCancel(data) {
        const orderId = data?.orderID ?? activeOrderId;
        const wasClientSide = usedClientSideOrder;
        activeOrderId = null;
        usedClientSideOrder = false;
        if (!wasClientSide) {
          await store.cancelPayPalOrder(orderId);
        }
        error.value = 'billing.paypalCancelled';
        busy.value = false;
      },
      onError() {
        usedClientSideOrder = false;
        if (!error.value) {
          error.value = 'billing.paypalError';
        }
        busy.value = false;
      },
    });

    if (!buttons.isEligible()) {
      throw new Error('billing.paypalLoadError');
    }

    paypalButtonsInstance = buttons;
    await buttons.render(paypalContainerRef.value);
  } catch (failure) {
    if (token === renderToken) {
      error.value = resolveErrorKey(failure, 'billing.paypalLoadError');
    }
  } finally {
    if (token === renderToken) {
      paypalLoading.value = false;
    }
  }
}

watch(confirmed, (isConfirmed) => {
  if (!paypalActions) return;
  if (isConfirmed) {
    if (error.value === 'billing.confirmRequired') error.value = '';
    paypalActions.enable();
  } else {
    paypalActions.disable();
  }
});

watch(
  [checkout, loaded, () => selected.value?.id, () => Boolean(active.value), locale],
  ([isCheckout]) => {
    if (!isCheckout) {
      confirmed.value = false;
      cleanupPayPal();
      return;
    }
    renderPayPalButtons();
  },
);

onMounted(load);
onBeforeUnmount(cleanupPayPal);

async function cancel() {
  await run(async () => {
    await store.cancel(cancelId.value);
    cancelId.value = null;
  }, 'billing.cancelled');
}

function paymentTimestamp(payment) {
  const timestamp = Date.parse(payment.createdAt);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function paymentDate(payment) {
  const timestamp = paymentTimestamp(payment);

  if (timestamp === null) return t('billing.unavailable');

  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

function paymentPlan(payment) {
  const subscription = store.subscriptions.find(
    item => payment.subscriptionId != null &&
      String(item.id) === String(payment.subscriptionId),
  );

  return subscription?.planName || t('billing.unavailable');
}

const paymentHistory = computed(() =>
  [...store.payments].sort(
    (first, second) =>
      (paymentTimestamp(second) ?? -Infinity) -
      (paymentTimestamp(first) ?? -Infinity),
  ),
);
</script>
<template>
  <section class="plots-page account-page">
    <h1>{{ t(checkout ? 'billing.acquire' : resultPage ? 'billing.paymentResult' : 'navigation.subscriptions') }}</h1>
    <request-status :busy="busy" :error="error" :success="success" />
    <pv-button v-if="error && !checkout" :label="t('workspace.retry')" @click="load" :disabled="busy" />
    <template v-if="loaded">
      <template v-if="resultPage">
        <article v-if="result" class="account-card profile-card">
          <h2>{{ t(`billing.${result.status}`) }}</h2>

          <dl class="payment-details">
            <div>
              <dt>{{ t('billing.amount') }}</dt>
              <dd class="payment-amount">
                {{ n(result.amount, {
                style: 'currency',
                currency: result.currency,
              }) }}
              </dd>
            </div>

            <div>
              <dt>{{ t('billing.transactionDate') }}</dt>
              <dd>{{ paymentDate(result) }}</dd>
            </div>

            <div>
              <dt>{{ t('billing.plan') }}</dt>
              <dd>{{ paymentPlan(result) }}</dd>
            </div>

            <div>
              <dt>{{ t('billing.reference') }}</dt>
              <dd>{{ result.id }}</dd>
            </div>

            <div>
              <dt>{{ t('billing.subscriptionReference') }}</dt>
              <dd>{{ result.subscriptionId ?? t('billing.unavailable') }}</dd>
            </div>

            <div v-if="result.provider">
              <dt>{{ t('billing.provider') }}</dt>
              <dd>{{ result.provider }}</dd>
            </div>

            <div v-if="result.externalOrderId">
              <dt>{{ t('billing.externalOrderId') }}</dt>
              <dd>{{ result.externalOrderId }}</dd>
            </div>
          </dl>

          <p>{{ t('billing.paymentRecordHint') }}</p>
        </article>
        <p v-else class="empty-state">{{ t('billing.paymentNotFound') }}</p>
      </template>
      <template v-else-if="checkout">
        <div v-if="selected && !active" class="billing-grid">
          <article class="account-card">
            <h2>{{ t('billing.details') }}</h2>
            <h3>{{ selected.name }}</h3>
            <ul>
              <li v-for="feature in selected.features" :key="feature">{{ feature }}</li>
            </ul>
            <p>{{ t('billing.monthlyPrice') }}: {{ n(selected.price, {style: 'currency', currency: selected.currency}) }}</p>
          </article>
          <section class="account-card" aria-labelledby="paypal-checkout-heading">
            <h2 id="paypal-checkout-heading">{{ t('billing.payment') }}</h2>
            <p class="paypal-checkout-hint">{{ t('billing.paypalHint') }}</p>
            <label class="check-field">
              <input v-model="confirmed" type="checkbox" :disabled="busy">
              <span>{{ t('billing.confirmPayment') }}</span>
            </label>
            <p v-if="!paypalConfigured" class="error-message">{{ t('billing.paypalNotConfigured') }}</p>
            <template v-else>
              <p v-if="paypalLoading" role="status">{{ t('billing.paypalLoading') }}</p>
              <div
                ref="paypalContainerRef"
                class="paypal-buttons-container"
                :class="{'paypal-buttons-disabled': !confirmed || busy}"
              />
            </template>
          </section>
        </div>
        <p v-else class="empty-state">{{ t(active ? 'billing.alreadyActive' : 'billing.planNotFound') }}</p>
      </template>
      <template v-else>
        <article v-if="active" class="account-card profile-card">
          <h2>{{ t('billing.current') }}</h2>
          <p>{{ active.planName }}</p>
          <p>{{ t('billing.expires') }}: {{ d(new Date(active.expiresAt)) }}</p>
          <pv-button :label="t('billing.cancel')" @click="cancelId = active.id" :disabled="busy" />
        </article>
        <p v-else>{{ t('billing.noActive') }}</p>
        <div v-if="cancelId != null" class="empty-state" role="group" :aria-label="t('billing.cancel')">
          <p>{{ t('billing.cancelConfirm') }}</p>
          <div class="form-actions">
            <pv-button :label="t('workspace.keep')" @click="cancelId = null" :disabled="busy" />
            <pv-button :label="t('billing.cancel')" @click="cancel" :disabled="busy" />
          </div>
        </div>
        <h2>{{ t('billing.plans') }}</h2>
        <div v-if="store.plans.length" class="plot-grid">
          <article
            v-for="plan in store.plans"
            :key="plan.id"
            class="account-card subscription-plan-card"
          >
            <h3>{{ plan.name }}</h3>

            <div>
              <p class="subscription-plan-price">
                {{ n(plan.price, {
                style: 'currency',
                currency: plan.currency,
              }) }}
              </p>
              <span>{{ t('billing.monthlyPrice') }}</span>
            </div>

            <ul class="subscription-plan-features">
              <li v-for="feature in plan.features" :key="feature">
                {{ feature }}
              </li>
            </ul>

            <router-link
              v-if="!active"
              class="action-link"
              :to="`/subscriptions/checkout/${plan.id}`"
            >
              <span>{{ t('billing.choose') }}</span>
              <i class="pi pi-arrow-right" aria-hidden="true"></i>
            </router-link>
          </article>
        </div>
        <p v-else class="empty-state">{{ t('billing.noPlans') }}</p>
        <h2>{{ t('billing.history') }}</h2>
        <ul v-if="paymentHistory.length" class="activity-list payment-history">
          <li v-for="payment in paymentHistory" :key="payment.id">
            <div class="payment-history-information">
              <div class="payment-history-heading">
                <h3>{{ paymentPlan(payment) }}</h3>
                <span class="payment-status">{{ t(`billing.${payment.status}`) }}</span>
              </div>
              <p><strong>{{ t('billing.reference') }}:</strong>{{ payment.id }}</p>
              <p><i class="pi pi-calendar" aria-hidden="true"></i>{{ paymentDate(payment) }}</p>
            </div>
            <div class="payment-history-actions">
              <strong class="payment-amount">{{ n(payment.amount, {style: 'currency', currency: payment.currency}) }}</strong>
              <router-link
                class="action-link"
                :to="`/subscriptions/payments/${payment.id}`"
                :aria-label="`${t('billing.viewTransaction')}: ${payment.id}`"
              >
                <span>{{ t('billing.viewTransaction') }}</span>
                <i class="pi pi-arrow-right" aria-hidden="true"></i>
              </router-link>
            </div>
          </li>
        </ul>
        <p v-else>{{ t('billing.noPayments') }}</p>
      </template>
      <router-link
        v-if="checkout || resultPage"
        class="action-link"
        to="/subscriptions"
      >
        <i class="pi pi-arrow-left" aria-hidden="true"></i>
        <span>{{ t('navigation.subscriptions') }}</span>
      </router-link>
    </template>
  </section>
</template>
