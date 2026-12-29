import {
  getCachedCredential,
  setCachedCredential,
} from "./credentialCache";
import { getModelToken } from "./modelTokenService";
import {
  getUserToolConnections,
} from "./toolConnectionService";
import {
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
    throw new Error(
      provider === "ollama"
        ? "No Ollama HTTPS base URL configured"
        : `No API key configured for provider: ${provider}`,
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
  const connections =
    await getUserToolConnections(userId);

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

  return credentials;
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

  const [
    credential,
    toolCredentials,
    context,
  ] = await Promise.all([
    getProviderCredential(userId, selectedProvider),
    getToolCredentials(userId),
    chatId
      ? retrieveContext(userId, chatId, message)
      : Promise.resolve([]),
  ]);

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

  const [credential, toolCredentials, context] = await Promise.all([
    getProviderCredential(userId, selectedProvider),
    getToolCredentials(userId),
    chatId
      ? retrieveContext(userId, chatId, symptom)
      : Promise.resolve([]),
  ]);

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
