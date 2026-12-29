# CloudOps Backend

TypeScript/Express REST API that connects the CloudOps web app to Supabase (authentication, database, vector search) and `CloudOps-ai-server` (LLM inference, embeddings, and MCP tool execution).

**Quick navigation:** [1. Project Overview](#1-project-overview) · [2. High-Level Architecture](#2-high-level-architecture) · [3. Low-Level Design](#3-low-level-design) ([API Reference](#api-endpoints-reference)) · [4. Setup and Development](#4-setup-and-development)

---

## 1. Project Overview

**CloudOps Backend** is the secure middle tier of the CloudOps platform. The browser never holds decryption keys, never talks to the AI server directly, and never queries Supabase application tables directly—this service acts as the single API gateway enforcing authentication, protecting user credentials, persisting conversations, and coordinating AI requests.

### What It Does

- **Verifies user identity**: Checks the Supabase Bearer JWT on every protected route via [`requireAuth`](src/middleware/auth.ts).
- **Protects credentials at rest**: Encrypts LLM provider API keys, Ollama public HTTPS URLs, and DevOps tool credentials using AES-256-GCM before storing them in Supabase. Secrets are never sent back to the frontend.
- **Stores chats and conversation memory**: Manages chat threads and messages in PostgreSQL, generates vector embeddings (via the AI server) when messages are saved, and retrieves relevant past chunks via pgvector before sending a new prompt.
- **Coordinates the AI server**: Supplies per-request decrypted keys, connected tool credentials, and retrieved conversation context to `CloudOps-ai-server`, and proxies model discovery and title generation requests.
- **Reduces latency with caching**: Keeps decrypted provider credentials and discovered model lists in memory for 15 minutes per user/provider to avoid redundant database reads and upstream API calls.

### Technology Stack

| Layer | Technology |
| --- | --- |
| Runtime & Language | Node.js, TypeScript (`ES2022` / `NodeNext`, `strict: true`, builds to `dist/`) |
| HTTP Framework | Express 5 (`express@^5.2.1`), `cors`, `dotenv` |
| Auth, DB & Vector Search | `@supabase/supabase-js@^2.115.0` (Supabase Auth, PostgreSQL, pgvector RPC) |
| Crypto & Transport | Node.js `crypto` (AES-256-GCM), `node:net` (`isIP`), `node:http` / `node:https`, global `fetch` |
| Development Tooling | `tsx` (`tsx watch src/server.ts`) and `typescript` (`tsc`) |

### Responsibility Boundaries

| Handled by `CloudOps-backend` | Handled by `CloudOps-ai-server` |
| --- | --- |
| Supabase JWT verification & per-user scoping | LLM provider SDKs & message format translation |
| AES-256-GCM encryption/decryption at rest | Model capability filtering & live provider discovery |
| PostgreSQL / pgvector storage & similarity search | Dynamic MCP connections & 3-stage tool selection |
| 15-minute credential & model-list caching | Tool-calling execution loop & connection cleanup |
| Chat/message CRUD & HTTP request timeouts | Vector embedding generation (`/api/context/embed`) |

---

## 2. High-Level Architecture

Users sign in directly with Supabase Auth from `CloudOps-frontend` and pass the resulting JWT to this backend. All application data and encrypted secrets live in Supabase, while LLM inference, embeddings, and MCP tool calls run inside `CloudOps-ai-server`.

```text
+-----------------------+
|   CloudOps-frontend   |
|   (Next.js / React)   |
+-----------+-----------+
            |  HTTPS + Authorization: Bearer <Supabase JWT>
            v
+-------------------------------------------------------+
|                   CloudOps-backend                    |
|              (Express 5 / TypeScript)                 |
|                                                       |
|  +---------------+  +---------------+  +-----------+  |
|  | Auth & CORS   |  | API Routes &  |  | In-Memory |  |
|  | (requireAuth) |  | Services      |  | Caches    |  |
|  +---------------+  +-------+-------+  | (15m TTL) |  |
|                             |          +-----------+  |
|                             v                         |
|                    +-----------------+                |
|                    | AES-256-GCM     |                |
|                    | Secret Crypto   |                |
|                    +-----------------+                |
+---------------+------------------------+--------------+
                |                        |
   Service-role |                        | Server-to-server HTTP/HTTPS
   Supabase SDK |                        | (decrypted keys + tool creds
                v                        |  + pre-retrieved context)
+-------------------------------+        v
|  Supabase                     |  +-------------------------+
|  - Auth (getUser JWT verify)  |  |   CloudOps-ai-server    |
|  - PostgreSQL tables          |  |   (FastAPI / Python)    |
|  - pgvector match RPC         |  +------------+------------+
+-------------------------------+               |
                                                v
                                   LLM Providers & Remote MCP
                                   (GitHub, Jenkins, Kubernetes)
```

### How Services Work Together

- **Authentication**: The backend has no login, signup, password, or OAuth endpoints. It trusts Supabase Auth to issue tokens and calls `supabase.auth.getUser(token)` on each protected request.
- **Data ownership & isolation**: The backend connects using `SUPABASE_SERVICE_ROLE_KEY`, which bypasses PostgreSQL Row-Level Security (RLS). Every route and service query explicitly filters by `req.userId`.
- **Integration config & credentials**: Available integrations (and the dynamic form fields they require) are defined in Supabase's `tool_integrations` table. User-submitted credentials are validated against that schema, encrypted, and saved in `tool_connections`.
- **Backend ↔ AI server contract**: All communication is plain, **non-streaming** JSON over HTTP/HTTPS. The backend sends the user's ID, prompt, selected provider/model, decrypted credentials (`api_key` or `ollama_base_url`), connected `tool_credentials` keyed by `provider_id`, and pre-retrieved `context` chunks.

---

## 3. Low-Level Design

### 3.1 Internal Architecture and Request Lifecycle

#### Chat Forwarding (`POST /api/chat`)

```text
Client
  |  POST /api/chat  (Bearer JWT, { message, chatId?, provider?, model?, tools? })
  v
src/server.ts  (CORS -> express.json -> aiRouter)
  |
  v
src/middleware/auth.ts :: requireAuth()
  |  supabase.auth.getUser(token) -> sets req.userId (or 401)
  v
src/api/ai.ts
  |  Checks non-empty string `message` (400 if invalid)
  v
src/services/aiChatService.ts :: sendAIChat()
  |
  +--> getProviderCredential(userId, provider ?? "ollama")
  |      1. Check credentialCache (15m TTL)
  |      2. On miss: modelTokenService.getModelToken()
  |         -> Supabase `model_api_tokens` -> decryptSecret() -> cache it
  |
  +--> getToolCredentials(userId)
  |      -> toolConnectionService.getUserToolConnections()
  |      -> Supabase `tool_connections` join `tool_integrations`
  |      -> decryptSecret() + JSON.parse() for each connected integration
  |
  +--> (if chatId is provided)
  |      contextRetrievalService.retrieveContext(userId, chatId, message)
  |        -> Fetch user's Gemini key (returns [] silently if not set)
  |        -> POST ${AI_SERVER_URL}/api/context/embed (60s timeout)
  |        -> Supabase RPC `match_context_chunks` (top 5 matches)
  |
  v
src/services/aiServerService.ts :: sendToAIServer()
  |  node:http / node:https POST ${AI_SERVER_URL}/api/chat (45m timeout)
  |  Adds snake_case fields: api_key, ollama_base_url, tool_credentials
  v
200 OK { response: "..." }
(AIProviderError preserves upstream HTTP status; other errors return 502)
```

Key flow notes:
1. Decrypted provider keys are cached for 15 minutes; tool connection credentials are fetched and decrypted fresh on every chat request.
2. Context retrieval runs only when `chatId` is passed **and** the user has a Gemini API key configured.
3. `POST /api/chat` accepts a `tools` array in the body, but `sendAIChat()` currently ignores it and forwards all connected tool credentials to the AI server (where stage-1 selection chooses which tools to use).

#### Message Saving & Vector Indexing (`POST /api/chats/:chatId/messages`)

```text
Client
  |  POST /api/chats/:chatId/messages  (Bearer JWT, { role, content })
  v
requireAuth() -> src/api/chats.ts
  |  Verifies chat exists & belongs to req.userId (404 otherwise)
  v
src/services/messageService.ts :: addMessage(chatId, role, content)
  |  INSERT into Supabase `messages`
  v
src/services/contextEmbeddingOrchestrator.ts :: createMessageContext()
  |  1. Fetch user's Gemini key (failure is logged and skipped)
  |  2. POST ${AI_SERVER_URL}/api/context/embed (60s timeout)
  |  3. UPSERT into Supabase `context_chunks` (chunk_index = 0)
  v
201 Created { message }
```

> **Note:** Saving a message also indexes it with Gemini embeddings. If embedding fails (for example, no Gemini API key is configured), the failure is logged as a warning and the endpoint still returns `201` with the saved message; that message simply has no context embedding.

#### Provider Token & Model Discovery Lifecycle

```text
Save / Update Token:  POST /api/model-tokens/:provider  { token }
  |  requireAuth() -> if provider == "ollama", validate public HTTPS URL
  v
  modelTokenService.saveModelToken() -> encryptSecret() -> UPSERT `model_api_tokens`
  |
  +--> invalidateCachedCredential(userId, provider)
  +--> invalidateCachedModels(userId, provider)
  v
  201 Created { id, provider, isConfigured }

Discover Models:      GET /api/models/:provider
  |  requireAuth() -> modelService.getAvailableModels(userId, provider)
  v
  1. Check modelCache (15m TTL) -> return { provider, models, cached: true }
  2. On miss: getProviderCredential() (credentialCache -> DB)
  3. fetch GET ${AI_SERVER_URL}/api/models/${provider}
     - Ollama: X-Ollama-Base-Url: <url>
     - Others: Authorization: Bearer <apiKey>
  4. Save result in modelCache -> return { ..., cached: false }
```

#### Tool Integration Lifecycle (`POST` / `PUT` / `DELETE /api/tools/:providerId/connect`)

```text
Client
  |  POST or PUT /api/tools/:providerId/connect  { credentials, connectionName? }
  v
requireAuth() -> src/api/tools.ts
  |  Lookup integration ID in `tool_integrations` by provider_id (404 if missing)
  v
toolConnectionService.validateToolConnectionCredentials(integrationId, credentials)
  |  Ensures integration is enabled and all required schema fields are non-empty
  v
  POST   -> encryptSecret(JSON.stringify(credentials)) -> INSERT -> 201 { connection }
  PUT    -> encryptSecret(JSON.stringify(credentials)) -> UPDATE (status="connected") -> 200 (or 404)
  DELETE -> DELETE from `tool_connections` -> 200 { success: true, providerId }
```

---

### 3.2 Repository Structure

```text
CloudOps-backend/
|
+-- src/
|   +-- server.ts                              # App bootstrap, CORS, /health, route mounting
|   |
|   +-- config/
|   |   +-- env.ts                             # Environment variable loading & defaults
|   |   +-- supabase.ts                        # Service-role Supabase client singleton
|   |
|   +-- middleware/
|   |   +-- auth.ts                            # Bearer JWT verification (requireAuth)
|   |
|   +-- api/
|   |   +-- ai.ts                              # POST /api/chat
|   |   +-- auth.ts                            # GET /api/auth/me
|   |   +-- chats.ts                           # Chats, AI titles & message routes
|   |   +-- models.ts                          # Provider list & model discovery routes
|   |   +-- modelTokens.ts                     # Encrypted LLM token CRUD + Ollama URL check
|   |   +-- tools.ts                           # Schema-driven integration connection routes
|   |   +-- toolSecrets.ts                     # Legacy generic tool secrets routes
|   |
|   +-- services/
|       +-- aiChatService.ts                   # Orchestrates chat & title generation
|       +-- aiServerService.ts                 # HTTP/HTTPS client to AI server (45m timeout)
|       +-- chatService.ts                     # Supabase CRUD for `chats`
|       +-- messageService.ts                  # Supabase CRUD for `messages`
|       +-- contextEmbeddingOrchestrator.ts    # Fetches Gemini key -> embeds -> saves chunk
|       +-- contextEmbeddingService.ts         # HTTP/HTTPS client for /api/context/embed (60s)
|       +-- contextRetrievalService.ts         # Embeds query -> pgvector similarity search
|       +-- contextService.ts                  # Upsert & RPC search on `context_chunks`
|       +-- encryption.ts                      # AES-256-GCM encrypt/decrypt helpers
|       +-- credentialCache.ts                 # 15m in-memory cache for decrypted keys
|       +-- modelCache.ts                      # 15m in-memory cache for model lists
|       +-- modelService.ts                    # Cached/live model discovery
|       +-- modelTokenService.ts               # Encrypted CRUD for `model_api_tokens`
|       +-- providerService.ts                 # Proxies GET /api/providers
|       +-- toolConnectionService.ts           # Schema validation & encrypted `tool_connections`
|       +-- toolSecretService.ts               # Legacy encrypted CRUD for `tool_secrets`
|
+-- .env.example
+-- package.json
+-- tsconfig.json
+-- README.md
```

*No SQL migrations or automated test files are stored in this repository; Supabase tables and RPCs are managed externally.*

---

### 3.3 Folder-by-Folder and File-by-File Explanation

#### Entry Point & `src/config/`

- **[`src/server.ts`](src/server.ts)**: Initializes Express, enables single-origin CORS (`env.frontendUrl`) and `express.json()`, serves `GET /health` (queries `users` with `limit(1)` to verify DB reachability), mounts all 7 routers, and listens on `env.port`.
- **[`src/config/env.ts`](src/config/env.ts)**: Loads `.env` via `dotenv/config` and exports `env` with defaults for `port` (`8080`), `frontendUrl` (`http://localhost:3000`), and `aiServerUrl` (`http://localhost:8000`). Uses non-null assertions for `supabaseUrl`, `supabaseServiceRoleKey`, and `secretEncryptionKey` without validating them at startup.
- **[`src/config/supabase.ts`](src/config/supabase.ts)**: Exports the shared Supabase client created with the service-role key.

#### `src/middleware/`

- **[`src/middleware/auth.ts`](src/middleware/auth.ts)**: Defines `AuthenticatedRequest` (`req.userId?: string`) and `requireAuth()`. Validates `Authorization: Bearer <token>` against `supabase.auth.getUser(token)`, attaches `user.id`, and returns `401` if missing or invalid.

#### `src/api/` (Express Routers)

Every router below requires `requireAuth` on all endpoints.

- **[`src/api/ai.ts`](src/api/ai.ts)** (`/api`): `POST /api/chat` validates `message`, delegates to `sendAIChat()`, relays `AIProviderError.status`, and returns `502` (`"AI server unavailable"`) for other errors. `POST /api/chat/stream` shares the same auth, rate limit, validation, and error mapping, but pipes the AI server's SSE response and aborts the upstream request when the client disconnects.
- **[`src/api/auth.ts`](src/api/auth.ts)** (`/api/auth`): `GET /api/auth/me` returns `{ id: req.userId }`.
- **[`src/api/chats.ts`](src/api/chats.ts)** (`/api/chats`): Manages chat CRUD, AI title generation (`POST /:chatId/title`), and message listing/creation (`/:chatId/messages`). Message routes confirm the chat belongs to `req.userId`. `POST /:chatId/messages` checks `role` and `content` are non-empty strings (without restricting `role` to an enum) and synchronously calls `createMessageContext()`.
- **[`src/api/models.ts`](src/api/models.ts)** (`/api/models`): Proxies provider metadata (`GET /`) and returns cached or live models (`GET /:provider`).
- **[`src/api/modelTokens.ts`](src/api/modelTokens.ts)** (`/api/model-tokens`): Manages encrypted LLM provider credentials. Enforces `isValidOllamaBaseUrl()` for `provider === "ollama"` (HTTPS only, public hostname, no IPs/localhost/paths/credentials/query strings/custom ports) and invalidates both `credentialCache` and `modelCache` on every `POST` or `DELETE`.
- **[`src/api/tools.ts`](src/api/tools.ts)** (`/api/tools`): Lists enabled integrations merged with the user's connection status (`GET /integrations`), lists connected records (`GET /connections`), and handles `POST` / `PUT` / `DELETE /:providerId/connect`. Credentials are validated against `connection_schema` and stripped from all responses.
- **[`src/api/toolSecrets.ts`](src/api/toolSecrets.ts)** (`/api/tool-secrets`): Legacy generic encrypted-string secret endpoints (`GET /`, `POST /:toolId`, `DELETE /:toolId`). New integrations should use `/api/tools/*`.

#### `src/services/` (Business Logic)

**Encryption & Caching**
- **[`src/services/encryption.ts`](src/services/encryption.ts)**: `encryptSecret(value)` / `decryptSecret(value)` using `aes-256-gcm` with a random 12-byte IV and base64 `SECRET_ENCRYPTION_KEY`. Stored format: `<iv>.<authTag>.<ciphertext>` (base64).
- **[`src/services/credentialCache.ts`](src/services/credentialCache.ts)** & **[`src/services/modelCache.ts`](src/services/modelCache.ts)**: Process-local `Map` caches keyed by `${userId}:${provider}` with a 15-minute TTL. Export `get*`, `set*`, and `invalidate*` helpers.

**Credentials & Tool Connections**
- **[`src/services/modelTokenService.ts`](src/services/modelTokenService.ts)**: `saveModelToken()` (encrypts and upserts on `user_id,provider`) and `getModelToken()` (reads and decrypts from `model_api_tokens`).
- **[`src/services/toolConnectionService.ts`](src/services/toolConnectionService.ts)**: Manages `tool_connections` joined with `tool_integrations(provider_id)`. Functions: `createToolConnection()`, `updateToolConnection()` (updates only `status = "connected"` rows), `getToolConnection()`, `getUserToolConnections()` (decrypts and JSON-parses credentials), `deleteToolConnection()`, and `validateToolConnectionCredentials()` (checks `is_enabled` and required fields in `connection_schema.fields`).
- **[`src/services/toolSecretService.ts`](src/services/toolSecretService.ts)**: Legacy `saveToolSecret()` / `getToolSecret()` for `tool_secrets`.

**AI Server Integration**
- **[`src/services/providerService.ts`](src/services/providerService.ts)**: `getAIProviders()` calls `GET ${env.aiServerUrl}/api/providers` via `fetch`.
- **[`src/services/modelService.ts`](src/services/modelService.ts)**: `getAvailableModels(userId, provider)` checks `modelCache`, resolves the credential (`credentialCache` → DB), fetches `GET ${env.aiServerUrl}/api/models/${provider}` (passing `X-Ollama-Base-Url` for Ollama or `Authorization: Bearer <token>` otherwise), checks `result.error`, and caches the result.
- **[`src/services/aiChatService.ts`](src/services/aiChatService.ts)**: `sendAIChat()` resolves the provider credential (defaults to `"ollama"`), loads all connected tool credentials, retrieves context if `chatId` is present, and forwards to `sendToAIServer()`. `generateAIChatTitle()` resolves the credential and calls `generateChatTitle()`. *(Note: `getProviderCredential()` is duplicated identically in `aiChatService.ts` and `modelService.ts`.)*
- **[`src/services/aiServerService.ts`](src/services/aiServerService.ts)**: Exports `AIProviderError`, `sendToAIServer()`, and `generateChatTitle()`. Uses Node's `node:http` / `node:https` directly with a **45-minute timeout** (`AI_REQUEST_TIMEOUT_MS`) instead of `fetch` so slow local/Ollama models and multi-round tool calls do not abort prematurely. Spreads `request` and adds snake_case fields (`api_key`, `ollama_base_url`, `tool_credentials`).

**Chats, Messages & Context Memory**
- **[`src/services/chatService.ts`](src/services/chatService.ts)** & **[`src/services/messageService.ts`](src/services/messageService.ts)**: Supabase CRUD helpers for `chats` (`updated_at DESC`) and `messages` (`created_at ASC`).
- **[`src/services/contextEmbeddingService.ts`](src/services/contextEmbeddingService.ts)**: Calls `POST ${env.aiServerUrl}/api/context/embed` via `node:http` / `node:https` with a **60-second timeout** and returns the embedding `number[]`.
- **[`src/services/contextService.ts`](src/services/contextService.ts)**: `saveContextChunk()` upserts into `context_chunks` (`onConflict: "source_type,source_id,chunk_index"`); `searchContext()` calls Supabase RPC `match_context_chunks(query_embedding, match_user_id, match_chat_id, match_count)`.
- **[`src/services/contextEmbeddingOrchestrator.ts`](src/services/contextEmbeddingOrchestrator.ts)**: `createMessageContext()` fetches the user's Gemini key (throws if absent; the message route logs and continues), generates an embedding, and stores it with `source_type: "message"`.
- **[`src/services/contextRetrievalService.ts`](src/services/contextRetrievalService.ts)**: `retrieveContext()` fetches the user's Gemini key (returns `[]` if absent), embeds the query, and runs `searchContext(..., limit = 5)`.

---

### 3.4 Important Implementation Details

#### API Endpoints Reference

All endpoints except `GET /health` require `Authorization: Bearer <supabase-jwt>`.

| Method & Path | Request Body | Success Response | Notable Notes |
| --- | --- | --- | --- |
| `GET /health` | — | `200 { status: "ok", supabase: true }` | `500` if Supabase query fails; no auth required |
| `GET /api/auth/me` | — | `200 { id }` | Returns authenticated user's ID |
| `GET /api/models/` | — | `200 { providers: [...] }` | Proxied from AI server |
| `GET /api/models/:provider` | — | `200 { provider, models, cached }` | Cached 15 minutes per user/provider |
| `GET /api/model-tokens/` | — | `200 [{ provider, isConfigured }]` | **Raw array** (not wrapped in an object) |
| `POST /api/model-tokens/:provider` | `{ token }` | `201 { id, provider, isConfigured }` | Strict HTTPS URL check for `ollama`; clears caches |
| `DELETE /api/model-tokens/:provider` | — | `200 { success: true, provider }` | Clears credential & model caches |
| `GET /api/tools/integrations` | — | `200 { integrations: [...] }` | Merges enabled catalog with user connection status |
| `GET /api/tools/connections` | — | `200 { connections: [...] }` | Connected records only; credentials stripped |
| `POST /api/tools/:providerId/connect` | `{ credentials, connectionName? }` | `201 { connection }` | Validates against `connection_schema` |
| `PUT /api/tools/:providerId/connect` | `{ credentials }` | `200 { connection }` | Replaces credentials on `connected` row (`404` if none) |
| `DELETE /api/tools/:providerId/connect` | — | `200 { success: true, providerId }` | Deletes user's connection |
| `GET /api/tool-secrets/` | — | `200 { tools: [...] }` | Legacy endpoint |
| `POST /api/tool-secrets/:toolId` | `{ credentials }` *(string)* | `201 { id, toolId, isConfigured }` | Legacy endpoint |
| `DELETE /api/tool-secrets/:toolId` | — | `200 { success: true, toolId }` | Legacy endpoint |
| `GET /api/chats/` | — | `200 { chats: [...] }` | Ordered by `updated_at DESC` |
| `POST /api/chats/` | `{ title?, provider?, model? }` | `201 { chat }` | `title` defaults to `"New Chat"` |
| `GET /api/chats/:chatId` | — | `200 { chat }` | `404` if missing or owned by another user |
| `PATCH /api/chats/:chatId` | `{ title }` | `200 { chat }` | Trims title; rejects empty string |
| `DELETE /api/chats/:chatId` | — | `200 { success: true, chatId }` | Deletes chat owned by user |
| `POST /api/chats/:chatId/title` | `{ message, provider?, model? }` | `200 { chat }` | Generates & persists chat title via AI server |
| `GET /api/chats/:chatId/messages` | — | `200 { messages: [...] }` | Ordered by `created_at ASC` |
| `POST /api/chats/:chatId/messages` | `{ role, content }` | `201 { message }` | Embeds with Gemini when configured; embedding failures are logged and ignored |
| `POST /api/chat` | `{ message, chatId?, provider?, model?, tools? }` | `200 { response }` | `tools` currently ignored; 45m upstream timeout |
| `POST /api/chat/stream` | same as `/api/chat` | `200 text/event-stream` | Streams `token`, `tool_start`, `tool_result`, `done`, `error` events from the AI server; client disconnect aborts upstream |

**Example — Send a chat message:**

```http
POST /api/chat
Authorization: Bearer <supabase-jwt>
Content-Type: application/json

{
  "message": "List failing pods in production",
  "chatId": "<chat-uuid>",
  "provider": "openai",
  "model": "gpt-4.1-mini"
}
```

**Example — Connect Jenkins:**

```http
POST /api/tools/jenkins/connect
Authorization: Bearer <supabase-jwt>
Content-Type: application/json

{
  "connectionName": "Default",
  "credentials": {
    "jenkins_url": "https://jenkins.example.com",
    "username": "ci-user",
    "api_token": "<token>"
  }
}
```

#### Authentication, Security & Known Limitations

- **RLS bypass**: Because the backend uses `SUPABASE_SERVICE_ROLE_KEY`, every new query **must** filter by `req.userId`.
- **Encryption key sensitivity**: Changing `SECRET_ENCRYPTION_KEY` makes all previously encrypted `model_api_tokens`, `tool_connections`, and `tool_secrets` unreadable until users re-save them.
- **Process-local caching**: `credentialCache` and `modelCache` live in memory. In multi-instance deployments, cache invalidation on one replica will not clear other replicas.
- **Single CORS origin**: Only `env.frontendUrl` is allowed.
- **Startup validation**: Missing or invalid `SUPABASE_*` or `SECRET_ENCRYPTION_KEY` values are not caught at startup; they fail on the first request that uses them.
- **Error-status quirks**:
  - `POST /api/chat` returns `502 "AI server unavailable"` for any error that is not an `AIProviderError` (including missing provider API keys).
  - `src/api/tools.ts` returns `500` even when `validateToolConnectionCredentials()` throws a missing-field validation error.
- **Context metadata quirk**: `POST /api/chats/:chatId/messages` does not pass `metadata: { role }` into `createMessageContext()`, so stored chunks currently have empty `{}` metadata.

#### Database Architecture

Schema objects expected in Supabase (no migrations live in this repo):

| Object | Type | Key Columns / Signature |
| --- | --- | --- |
| `users` | Table | `id` (queried by `GET /health`) |
| `model_api_tokens` | Table | `user_id`, `provider`, `encrypted_token`, `is_configured`, `updated_at` (unique: `user_id,provider`) |
| `tool_integrations` | Table | `id`, `provider_id`, `name`, `description`, `source_type`, `connection_schema`, `is_enabled` |
| `tool_connections` | Table | `id`, `user_id`, `integration_id`, `connection_name`, `encrypted_credentials`, `metadata`, `status`, `created_at`, `updated_at` |
| `tool_secrets` | Table | `id`, `user_id`, `tool_id`, `encrypted_credentials`, `is_configured`, `updated_at` (unique: `user_id,tool_id`, legacy) |
| `chats` | Table | `id`, `user_id`, `title`, `provider`, `model`, `created_at`, `updated_at` |
| `messages` | Table | `id`, `chat_id`, `role`, `content`, `created_at` |
| `context_chunks` | Table | `id`, `user_id`, `chat_id`, `source_type`, `source_id`, `chunk_index`, `content`, `embedding`, `metadata`, `created_at` (unique: `source_type,source_id,chunk_index`) |
| `match_context_chunks` | RPC | `(query_embedding, match_user_id, match_chat_id, match_count)` |

#### Extensibility Guide

- **Add an API endpoint**: Add a router in `src/api/`, protect it with `requireAuth`, scope queries by `req.userId`, keep business logic in `src/services/`, and mount it in `src/server.ts`.
- **Add a DevOps integration**: Insert a row into Supabase's `tool_integrations` table with `is_enabled: true` and a `connection_schema` (`{ "fields": [...] }`). Because `src/api/tools.ts` and `toolConnectionService.ts` are schema-driven, no backend code change is needed—pair it with the matching integration package in `CloudOps-ai-server`.
- **Extend AI-server calls**: Add a typed helper in `src/services/aiServerService.ts` (reusing `postJson` for long timeouts), wire credentials through `aiChatService.ts` or `modelService.ts`, and expose the route in `src/api/`.
- **Update database schema**: Apply changes directly in Supabase, then update the corresponding queries in `src/services/`.

---

## 4. Setup and Development

### Prerequisites

- **Node.js** 18+ (LTS recommended; uses global `fetch` and `node:net`) and `npm`
- **Supabase project** with Auth, PostgreSQL, `pgvector`, the tables listed in [Database Architecture](#database-architecture), and the `match_context_chunks` RPC
- **`CloudOps-ai-server`** running locally (default `http://localhost:8000`) or remotely

### Quick Start

```bash
# 1. Clone and install dependencies
git clone <repository-url>
cd CloudOps-backend
npm install

# 2. Configure environment variables
cp .env.example .env
# Edit .env using the table below

# 3. Start the development server (auto-reloads on changes)
npm run dev
```

The API will be available at `http://localhost:8080` (default `PORT`).

### Environment Variables

| Variable | Purpose | Required | Example / Notes |
| --- | --- | --- | --- |
| `PORT` | Port Express listens on | No | `8080` (default in `src/config/env.ts`) |
| `FRONTEND_URL` | Allowed CORS origin | No | `http://localhost:3000` (default) |
| `AI_SERVER_URL` | Base URL for `CloudOps-ai-server` | No | `http://localhost:8000` (default) |
| `SUPABASE_URL` | Supabase project URL | Yes | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role secret key | Yes | `<supabase-service-role-key>` (keep server-side only) |
| `SECRET_ENCRYPTION_KEY` | Base64-encoded 32-byte AES-256-GCM key | Yes | Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |

### Available Scripts

From `package.json`:

| Command | Action |
| --- | --- |
| `npm run dev` | Starts dev server with `tsx watch src/server.ts` |
| `npm run build` | Compiles TypeScript to `dist/` using `tsc` |
| `npm start` | Runs compiled production build (`node dist/server.js`) |
| `npm test` | Placeholder only (no automated tests configured; exits `1`) |

### Verify It Works

```bash
# Confirm server & Supabase connection (no auth needed)
curl http://localhost:8080/health
# Expected: {"status":"ok","supabase":true}

# Confirm JWT auth works (obtain access_token from Supabase Auth / frontend)
curl -H "Authorization: Bearer <supabase-jwt>" http://localhost:8080/api/auth/me
# Expected: {"id":"<user-uuid>"}
```

### Troubleshooting

| Symptom | Likely Cause & Fix |
| --- | --- |
| `GET /health` returns `500` (`supabase: false`) | Check `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and verify the `users` table exists. |
| Saving tokens or tool credentials returns `500` | `SECRET_ENCRYPTION_KEY` is missing or does not decode to exactly 32 bytes. |
| Existing saved keys fail to decrypt | `SECRET_ENCRYPTION_KEY` changed—restore the original key or ask users to re-save credentials. |
| `POST /api/chats/:chatId/messages` succeeds without context | User has no **Gemini** API key saved; `createMessageContext()` failure is logged as a warning. |
| `POST /api/model-tokens/ollama` returns `400` | Ollama requires a public `https://` hostname only (no `localhost`, IP addresses, paths, query strings, credentials, or custom ports). |
| `POST /api/chat` returns `502` | Either `CloudOps-ai-server` is unreachable/failed, or the selected provider has no saved API key. Check backend stdout logs. |
| Old model list or credentials still used | Updating/deleting a token clears cache automatically; otherwise entries expire after 15 minutes (or on server restart). |
