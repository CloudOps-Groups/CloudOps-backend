import http from "node:http";
import https from "node:https";

import { env } from "../config/env";

const AI_REQUEST_TIMEOUT_MS = 240 * 1000;

export interface AIChatRequest {
  userId: string;
  message: string;
  provider?: string;
  model?: string;
  apiKey?: string;
  ollamaBaseUrl?: string;
  toolCredentials?: Record<string, Record<string, unknown>>;
  context?: Array<{
    content: string;
    similarity: number;
  }>;
}

export interface RCARequest {
  userId: string;
  symptom: string;
  service?: string;
  startedAt?: string;
  lookbackMinutes?: number;
  provider?: string;
  model?: string;
  apiKey?: string;
  ollamaBaseUrl?: string;
  toolCredentials?: Record<string, Record<string, unknown>>;
  context?: Array<{
    content: string;
    similarity: number;
  }>;
}

export interface AIChatResponse {
  response: string;
}

export interface AIStreamResponse {
  statusCode: number;
  contentType: string | null;
  stream: http.IncomingMessage;
}

export interface AIStreamOptions {
  signal?: AbortSignal;
  baseUrl?: string;
}

export class AIProviderError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AIProviderError";
    this.status = status;
  }
}

function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

function openUpstreamStream(
  path: string,
  request: Record<string, unknown>,
  options: AIStreamOptions = {},
): Promise<AIStreamResponse> {
  return new Promise((resolve, reject) => {
    const baseUrl = (
      options.baseUrl ?? env.aiServerUrl
    ).replace(/\/+$/, "");
    const url = new URL(`${baseUrl}${path}`);
    const data = JSON.stringify(request);
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? https : http;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    };

    const upstreamRequest = transport.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "Content-Length": Buffer.byteLength(data),
        },
      },
      (response) => {
        const status = response.statusCode ?? 500;

        if (status < 200 || status >= 300) {
          let responseData = "";
          response.setEncoding("utf8");
          response.on("data", (chunk) => {
            responseData += chunk;
          });
          response.on("end", () => {
            let parsed: any = null;
            try {
              parsed = responseData ? JSON.parse(responseData) : null;
            } catch {
              parsed = null;
            }

            fail(
              new AIProviderError(
                parsed?.detail ||
                  parsed?.error ||
                  `AI server returned status ${status}`,
                status,
              ),
            );
          });
          response.on("error", (error) => fail(error));
          return;
        }

        if (settled) {
          response.destroy();
          return;
        }

        settled = true;
        resolve({
          statusCode: status,
          contentType: response.headers["content-type"] ?? null,
          stream: response,
        });
      },
    );

    const abort = () => {
      upstreamRequest.destroy(createAbortError());
    };

    upstreamRequest.on("error", (error) => fail(error));

    if (options.signal) {
      if (options.signal.aborted) {
        fail(createAbortError());
        upstreamRequest.destroy();
        return;
      }
      options.signal.addEventListener("abort", abort, { once: true });
    }

    upstreamRequest.on("close", () => {
      options.signal?.removeEventListener("abort", abort);
    });

    upstreamRequest.setTimeout(AI_REQUEST_TIMEOUT_MS, () => {
      upstreamRequest.destroy(
        new Error("AI server request timed out after 45 minutes"),
      );
    });

    upstreamRequest.write(data);
    upstreamRequest.end();
  });
}

export function openAIChatStream(
  request: AIChatRequest,
  options: AIStreamOptions = {},
): Promise<AIStreamResponse> {
  return openUpstreamStream(
    "/api/chat/stream",
    {
      ...request,
      api_key: request.apiKey,
      ollama_base_url: request.ollamaBaseUrl,
      tool_credentials: request.toolCredentials,
    },
    options,
  );
}

export function openRCAStream(
  request: RCARequest,
  options: AIStreamOptions = {},
): Promise<AIStreamResponse> {
  return openUpstreamStream(
    "/api/rca/stream",
    {
      ...request,
      api_key: request.apiKey,
      ollama_base_url: request.ollamaBaseUrl,
      tool_credentials: request.toolCredentials,
    },
    options,
  );
}

function postJson<T>(
  urlString: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const data = JSON.stringify(payload);
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? https : http;

    const request = transport.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(data),
        },
      },
      (response) => {
        let responseData = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          responseData += chunk;
        });
        response.on("end", () => {
          let parsed: any = null;
          try {
            parsed = responseData ? JSON.parse(responseData) : null;
          } catch {
            parsed = null;
          }

          const status = response.statusCode ?? 500;

          if (status < 200 || status >= 300) {
            const detail = parsed?.detail ?? parsed?.error;
            let message = `AI server returned status ${status}`;
            if (typeof detail === "string" && detail.trim()) {
              message = detail;
            } else if (Array.isArray(detail)) {
              message = detail
                .map((d: any) => (typeof d?.msg === "string" ? d.msg : JSON.stringify(d)))
                .join("; ") || message;
            } else if (detail && typeof detail === "object") {
              message = JSON.stringify(detail);
            }
            reject(new AIProviderError(message, status));
            return;
          }

          resolve(parsed as T);
        });
      },
    );

    request.setTimeout(AI_REQUEST_TIMEOUT_MS, () => {
      request.destroy(
        new Error("AI server request timed out after 45 minutes"),
      );
    });

    request.on("error", (error) => {
      reject(error);
    });

    request.write(data);
    request.end();
  });
}

export async function sendToAIServer(
  request: AIChatRequest,
): Promise<AIChatResponse> {
  return postJson<AIChatResponse>(
    `${env.aiServerUrl}/api/chat`,
    {
      ...request,
      api_key: request.apiKey,
      ollama_base_url: request.ollamaBaseUrl,
      tool_credentials: request.toolCredentials,
    },
  );
}

export async function generateChatTitle(
  request: AIChatRequest,
): Promise<{ title: string }> {
  return postJson<{ title: string }>(
    `${env.aiServerUrl}/api/title`,
    {
      ...request,
      api_key: request.apiKey,
      ollama_base_url: request.ollamaBaseUrl,
    },
  );
}

export async function testMCPConnection(request: {
  mcpUrl: string;
  authType: string;
  authConfig?: Record<string, unknown>;
  credentials?: Record<string, unknown>;
}): Promise<{ ok: boolean; toolCount: number; tools: string[] }> {
  return postJson(`${env.aiServerUrl}/api/tools/mcp/test`, {
    mcp_url: request.mcpUrl,
    auth_type: request.authType,
    auth_config: request.authConfig ?? {},
    credentials: request.credentials ?? {},
  });
}
