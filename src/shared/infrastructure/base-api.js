import axios from "axios";
import {getAuthToken} from "../../iam/infrastructure/token-storage.js";

const platformUrl = import.meta.env.VITE_SKYCROP_API_URL;

export class BaseApi {
    #http;

    constructor() {
        this.#http = axios.create({
            baseURL: platformUrl,
            headers: {
                'Content-Type': 'application/json'
            }
        });

        this.#http.interceptors.request.use((config) => {
            const token = getAuthToken();
            if (token && !config.headers?.Authorization) {
                config.headers = config.headers ?? {};
                config.headers.Authorization = `Bearer ${token}`;
            }
            return config;
        });
    }

    get http() {
        return this.#http;
    }
}
