"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AIProviderError = void 0;
exports.sendToAIServer = sendToAIServer;
exports.generateChatTitle = generateChatTitle;
const node_http_1 = __importDefault(require("node:http"));
const node_https_1 = __importDefault(require("node:https"));
const env_1 = require("../config/env");
const AI_REQUEST_TIMEOUT_MS = 45 * 60 * 1000;
class AIProviderError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.name = "AIProviderError";
        this.status = status;
    }
}
exports.AIProviderError = AIProviderError;
function postJson(urlString, payload) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlString);
        const data = JSON.stringify(payload);
        const isHttps = url.protocol === "https:";
        const transport = isHttps ? node_https_1.default : node_http_1.default;
        const request = transport.request({
            hostname: url.hostname,
            port: url.port ||
                (isHttps ? 443 : 80),
            path: `${url.pathname}${url.search}`,
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(data),
            },
        }, (response) => {
            let responseData = "";
            response.setEncoding("utf8");
            response.on("data", (chunk) => {
                responseData += chunk;
            });
            response.on("end", () => {
                let parsed = null;
                try {
                    parsed = responseData
                        ? JSON.parse(responseData)
                        : null;
                }
                catch {
                    parsed = null;
                }
                const status = response.statusCode ?? 500;
                if (status < 200 || status >= 300) {
                    reject(new AIProviderError(parsed?.detail ||
                        parsed?.error ||
                        `AI server returned status ${status}`, status));
                    return;
                }
                resolve(parsed);
            });
        });
        /**
         * Allow the AI server up to 45 minutes
         * to respond.
         *
         * This is a real Node HTTP request timeout,
         * not fetch's AbortSignal timeout.
         */
        request.setTimeout(AI_REQUEST_TIMEOUT_MS, () => {
            request.destroy(new Error("AI server request timed out after 45 minutes"));
        });
        request.on("error", (error) => {
            reject(error);
        });
        request.write(data);
        request.end();
    });
}
async function sendToAIServer(request) {
    return postJson(`${env_1.env.aiServerUrl}/api/chat`, {
        ...request,
        api_key: request.apiKey,
        ollama_base_url: request.ollamaBaseUrl,
        tool_credentials: request.toolCredentials,
    });
}
async function generateChatTitle(request) {
    return postJson(`${env_1.env.aiServerUrl}/api/title`, {
        ...request,
        api_key: request.apiKey,
        ollama_base_url: request.ollamaBaseUrl,
    });
}
