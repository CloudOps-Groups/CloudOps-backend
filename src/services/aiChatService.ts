import {
  getCachedCredential,
  setCachedCredential,
} from "./credentialCache";
import { getModelToken } from "./modelTokenService";
import {
  getUserToolConnections,
} from "./toolConnectionService";
import {
  listCustomToolConnections,
} from "./customToolConnectionService";
import {
  listCustomToolIntegrations,
} from "./customToolIntegrationService";
import { refreshOAuthTokenIfNeeded } from "./customToolOAuthService";
import {
  AIProviderError,
  generateChatTitle,
  sendToAIServer,
  type AIChatRequest,
  type RCARequest,
} from "./aiServerService";
import {
  retrieveContext,
} from "./contextRetrievalService";
import { logger } from "../lib/logger";


async function getProviderCredential(
  userId: string,
  provider: string,
): Promise<string | null> {
  const cachedCredential = getCachedCredential(
    userId,
    provider,
  );

  if (cachedCredential) {
    return cachedCredential;
  }

  const apiKey = await getModelToken(
    userId,
    provider,
  );

  if (!apiKey) {
    throw new AIProviderError(
      provider === "ollama"
        ? "No Ollama HTTPS base URL configured. Add it in Settings."
        : `No API key configured for provider: ${provider}. Add it in Settings.`,
      400,
    );
  }

  setCachedCredential(
    userId,
    provider,
    apiKey,
  );

  return apiKey;
}

async function getToolCredentials(
  userId: string,
) {
  const [connections, customConnections, customIntegrations] =
    await Promise.all([
      getUserToolConnections(userId),
      listCustomToolConnections(userId),
      listCustomToolIntegrations(userId),
    ]);

  const credentials: Record<
    string,
    Record<string, unknown>
  > = {};

  for (const connection of connections) {
    if (!connection.providerId) {
      continue;
    }

    credentials[connection.providerId] =
      connection.credentials;
  }

  const customIntegrationById = new Map(
    customIntegrations.map((integration) => [integration.id, integration]),
  );

  for (const connection of customConnections) {
    if (!connection.providerId) {
      continue;
    }

    const integration = customIntegrationById.get(
      connection.customIntegrationId,
    );

    if (!integration || !integration.isEnabled) {
      continue;
    }

    let creds = connection.credentials;
    if (integration.authType === "oauth") {
      try {
        creds = await refreshOAuthTokenIfNeeded({
          userId,
          integration,
          credentials: connection.credentials,
        });
      } catch {
        // Keep existing credentials; request may fail and user can reconnect.
      }
    }

    credentials[connection.providerId] = {
      __custom_mcp__: true,
      name: integration.name,
      description: integration.description,
      mcp_url: integration.mcpUrl,
      auth_type: integration.authType,
      auth_config: integration.authConfig,
      credentials: creds,
    };
  }

  return credentials;
}

async function tryGetProviderCredential(userId: string, provider: string): Promise<string | null> {
  try {
    return await getProviderCredential(userId, provider);
  } catch {
    return null;
  }
}

export async function prepareAIChatRequest(
  userId: string,
  message: string,
  provider?: string,
  model?: string,
  tools?: string[],
  chatId?: string,
): Promise<AIChatRequest> {
  const selectedProvider = provider ?? "ollama";

  const embeddingApiKeyPromise = selectedProvider === "gemini"
    ? getProviderCredential(userId, "gemini")
    : tryGetProviderCredential(userId, "gemini");

  const [
    credential,
    toolCredentials,
    embeddingApiKey,
  ] = await Promise.all([
    getProviderCredential(userId, selectedProvider),
    getToolCredentials(userId),
    embeddingApiKeyPromise,
  ]);

  let context: any[] = [];
  if (chatId && embeddingApiKey) {
    try {
      context = await retrieveContext(userId, chatId, message, embeddingApiKey);
    } catch (error) {
      logger.warn("Context retrieval skipped", { userId, chatId, error: error instanceof Error ? error.message : String(error) });
      context = [];
    }
  }

  logger.info("AI chat request", {
    userId,
    chatId: chatId ?? null,
    provider: selectedProvider,
    model: model ?? null,
    messageLength: message.length,
    contextCount: context.length,
    toolCount: Array.isArray(tools) ? tools.length : 0,
    connectedToolCount: Object.keys(toolCredentials).length,
  });

  return {
    userId,
    message,
    provider: selectedProvider,
    model,
    apiKey: selectedProvider === "ollama"
      ? undefined
      : credential ?? undefined,
    ollamaBaseUrl: selectedProvider === "ollama"
      ? credential ?? undefined
      : undefined,
    toolCredentials,
    context,
  };
}

export async function sendAIChat(
  userId: string,
  message: string,
  provider?: string,
  model?: string,
  tools?: string[],
  chatId?: string,
) {
  return sendToAIServer(
    await prepareAIChatRequest(
      userId,
      message,
      provider,
      model,
      tools,
      chatId,
    ),
  );
}

export async function generateAIChatTitle(
  userId: string,
  message: string,
  provider?: string,
  model?: string,
) {
  const selectedProvider = provider ?? "ollama";

  const credential = await getProviderCredential(
    userId,
    selectedProvider,
  );

  return generateChatTitle({
    userId,
    message,
    provider: selectedProvider,
    model,
    apiKey: selectedProvider === "ollama"
      ? undefined
      : credential ?? undefined,
    ollamaBaseUrl: selectedProvider === "ollama"
      ? credential ?? undefined
      : undefined,
  });
}

export async function prepareRCARequest(
  userId: string,
  symptom: string,
  provider?: string,
  model?: string,
  chatId?: string,
  service?: string,
  startedAt?: string,
  lookbackMinutes?: number,
): Promise<RCARequest> {
  const selectedProvider = provider ?? "ollama";

  const embeddingApiKeyPromise = selectedProvider === "gemini"
    ? getProviderCredential(userId, "gemini")
    : tryGetProviderCredential(userId, "gemini");

  const [credential, toolCredentials, embeddingApiKey] = await Promise.all([
    getProviderCredential(userId, selectedProvider),
    getToolCredentials(userId),
    embeddingApiKeyPromise,
  ]);

  let context: any[] = [];
  if (chatId && embeddingApiKey) {
    try {
      context = await retrieveContext(userId, chatId, symptom, embeddingApiKey);
    } catch (error) {
      logger.warn("Context retrieval skipped", { userId, chatId, error: error instanceof Error ? error.message : String(error) });
      context = [];
    }
  }

  logger.info("RCA request", {
    userId,
    chatId: chatId ?? null,
    provider: selectedProvider,
    model: model ?? null,
    service: service ?? null,
    lookbackMinutes: lookbackMinutes ?? 60,
    symptomLength: symptom.length,
    contextCount: context.length,
    connectedToolCount: Object.keys(toolCredentials).length,
  });

  return {
    userId,
    symptom,
    service,
    startedAt,
    lookbackMinutes,
    provider: selectedProvider,
    model,
    apiKey: selectedProvider === "ollama" ? undefined : credential ?? undefined,
    ollamaBaseUrl: selectedProvider === "ollama" ? credential ?? undefined : undefined,
    toolCredentials,
    context,
  };
}
