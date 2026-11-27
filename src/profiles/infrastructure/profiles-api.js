import {CollectionApi} from '../../shared/infrastructure/collection-api.js';

/** HTTP operations used by profile and preferences views. */
export class ProfilesApi {
    #api = new CollectionApi();

    async getProfileByUserId(userId) {
        const profiles = await this.#api.list('userProfiles', {userId});

        return profiles.find(
            profile => String(profile.userId) === String(userId),
        ) ?? null;
    }

    async createProfile(resource) {
        return this.#api.create('userProfiles', resource);
    }

    async updateProfile(profileId, resource) {
        return this.#api.patch('userProfiles', profileId, resource);
    }

    async getTwoFactorEnabled(userId) {
        try {
            const {data} = await this.#api.http.get(`/users/${encodeURIComponent(userId)}`);
            return Boolean(data?.twoFactorEnabled);
        } catch {
            return false;
        }
    }

    async updateTwoFactorEnabled(userId, enabled) {
        try {
            await this.#api.patch('users', userId, {
                twoFactorEnabled: Boolean(enabled),
            });
        } catch (error) {
            if (error?.response?.status === 404 || error?.response?.status === 405) {
                return;
            }
            throw error;
        }
    }
}