import {BaseApi} from '../../shared/infrastructure/base-api.js';

const authBasePath = import.meta.env.VITE_SKYCROP_AUTH_ENDPOINT_PATH || '/authentication';
const usersBasePath = import.meta.env.VITE_SKYCROP_USERS_ENDPOINT_PATH || '/users';

export class IamApi extends BaseApi {
  async signUp({name, email, password}) {
    const {data} = await this.http.post(`${authBasePath}/sign-up`, {name, email, password});
    return data;
  }

  async signIn({email, password}) {
    const {data} = await this.http.post(`${authBasePath}/sign-in`, {email, password});
    return data;
  }

  async getCurrentUser() {
    const {data} = await this.http.get(`${usersBasePath}/me`);
    return data;
  }

  async getUserById(id) {
    const {data} = await this.http.get(`${usersBasePath}/${encodeURIComponent(id)}`);
    return data;
  }
}
