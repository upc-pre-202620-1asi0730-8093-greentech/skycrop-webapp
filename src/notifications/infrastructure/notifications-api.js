import {CollectionApi} from '../../shared/infrastructure/collection-api.js';
import {readLocalDiagnoses} from '../../diagnoses/infrastructure/local-diagnoses-storage.js';
import {readLocalBillingState} from '../../subscriptions/infrastructure/local-subscriptions-storage.js';

const READ_STORAGE_PREFIX = 'skycrop.local.notifications.read.';

function getStorage() {
    try {
        return typeof globalThis !== 'undefined' && globalThis.localStorage
            ? globalThis.localStorage
            : null;
    } catch {
        return null;
    }
}

function readReadMap(userId) {
    const storage = getStorage();
    if (!storage) return {};

    try {
        const raw = storage.getItem(`${READ_STORAGE_PREFIX}${userId}`);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeReadMap(userId, map) {
    const storage = getStorage();
    if (!storage) return;

    try {
        storage.setItem(`${READ_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
    } catch {
        // Ignore storage quota errors.
    }
}

function isUnsupportedEndpointError(error) {
    const status = error?.response?.status;
    return status === 404 || status === 405;
}

function buildLocalNotifications(userId) {
    const readMap = readReadMap(userId);
    const items = [];

    for (const diag of readLocalDiagnoses()) {
        const id = `local-notif-diag-${diag.id}`;
        const readAt = readMap[id] ?? null;
        const hasAnomalies = Array.isArray(diag.anomalies) && diag.anomalies.length > 0;
        items.push({
            id,
            userId,
            diagnosisId: diag.id,
            plotId: diag.plotId ?? null,
            title: hasAnomalies ? 'Diagnóstico con anomalía detectada' : 'Diagnóstico completado',
            message: diag.observations || 'Se registró un nuevo diagnóstico.',
            createdAt: diag.generatedAt || new Date().toISOString(),
            read: Boolean(readAt),
            readAt,
        });
    }

    const billing = readLocalBillingState();
    for (const payment of billing.payments) {
        const id = `local-notif-pay-${payment.id}`;
        const readAt = readMap[id] ?? null;
        items.push({
            id,
            userId,
            subscriptionId: payment.subscriptionId ?? null,
            title: 'Pago de suscripción registrado',
            message: `Transacción ${payment.externalOrderId || payment.id} (${payment.currency} ${payment.amount}).`,
            createdAt: payment.createdAt || new Date().toISOString(),
            read: Boolean(readAt),
            readAt,
        });
    }

    return items;
}

/** HTTP operations for the active user's notification inbox. */
export class NotificationsApi {
    #api = new CollectionApi();

    async getNotificationsByUserId(userId) {
        try {
            const resources = await this.#api.list('notifications', {userId});

            return resources.filter(
                notification => String(notification.userId) === String(userId),
            );
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                return buildLocalNotifications(userId);
            }
            throw error;
        }
    }

    async markNotificationAsRead(notificationId, readAt, userId = 'guest') {
        if (String(notificationId).startsWith('local-notif-')) {
            const readMap = readReadMap(userId);
            readMap[String(notificationId)] = readAt;
            writeReadMap(userId, readMap);
            return {id: notificationId, read: true, readAt};
        }

        try {
            return await this.#api.patch('notifications', notificationId, {
                read: true,
                readAt,
            });
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                const readMap = readReadMap(userId);
                readMap[String(notificationId)] = readAt;
                writeReadMap(userId, readMap);
                return {id: notificationId, read: true, readAt};
            }
            throw error;
        }
    }
}