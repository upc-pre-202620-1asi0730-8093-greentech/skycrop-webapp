import {CollectionApi} from '../../shared/infrastructure/collection-api.js';

const PROFILE_STORAGE_PREFIX = 'skycrop.local.profile.';
const TWO_FACTOR_STORAGE_PREFIX = 'skycrop.local.twoFactor.';

function getStorage() {
    try {
        return typeof globalThis !== 'undefined' && globalThis.localStorage
            ? globalThis.localStorage
            : null;
    } catch {
        return null;
    }
}

function readLocalProfile(userId) {
    const storage = getStorage();
    if (!storage) return null;

    try {
        const raw = storage.getItem(`${PROFILE_STORAGE_PREFIX}${userId}`);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function writeLocalProfile(userId, profile) {
    const storage = getStorage();
    if (!storage) return profile;

    try {
        storage.setItem(`${PROFILE_STORAGE_PREFIX}${userId}`, JSON.stringify(profile));
    } catch {
        // Ignore storage quota errors and keep in-memory state.
    }
    return profile;
}

function readLocalTwoFactor(userId) {
    const storage = getStorage();
    if (!storage) return null;

    try {
        const raw = storage.getItem(`${TWO_FACTOR_STORAGE_PREFIX}${userId}`);
        return raw === null ? null : raw === 'true';
    } catch {
        return null;
    }
}

function writeLocalTwoFactor(userId, enabled) {
    const storage = getStorage();
    if (!storage) return;

    try {
        storage.setItem(`${TWO_FACTOR_STORAGE_PREFIX}${userId}`, String(Boolean(enabled)));
    } catch {
        // Ignore storage quota errors.
    }
}

function isUnsupportedEndpointError(error) {
    const status = error?.response?.status;
    return status === 404 || status === 405;
}

/** HTTP operations used by profile and preferences views. */
export class ProfilesApi {
    #api = new CollectionApi();

    async getProfileByUserId(userId) {
        try {
            const profiles = await this.#api.list('userProfiles', {userId});

            return profiles.find(
                profile => String(profile.userId) === String(userId),
            ) ?? readLocalProfile(userId);
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                return readLocalProfile(userId);
            }
            throw error;
        }
    }

    async createProfile(resource) {
        try {
            return await this.#api.create('userProfiles', resource);
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                const local = {
                    id: `local-profile-${resource.userId}`,
                    ...resource,
                };
                return writeLocalProfile(resource.userId, local);
            }
            throw error;
        }
    }

    async updateProfile(profileId, resource) {
        if (String(profileId).startsWith('local-profile-')) {
            return writeLocalProfile(resource.userId, {id: profileId, ...resource});
        }

        try {
            return await this.#api.patch('userProfiles', profileId, resource);
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                return writeLocalProfile(resource.userId, {id: profileId, ...resource});
            }
            throw error;
        }
    }

    async getTwoFactorEnabled(userId) {
        const local = readLocalTwoFactor(userId);
        if (local !== null) return local;

        try {
            const {data} = await this.#api.http.get(`/users/${encodeURIComponent(userId)}`);
            return Boolean(data?.twoFactorEnabled);
        } catch {
            return false;
        }
    }

    async updateTwoFactorEnabled(userId, enabled) {
        writeLocalTwoFactor(userId, enabled);

        try {
            await this.#api.patch('users', userId, {
                twoFactorEnabled: Boolean(enabled),
            });
        } catch (error) {
            if (isUnsupportedEndpointError(error)) {
                return;
            }
            throw error;
        }
    }
}