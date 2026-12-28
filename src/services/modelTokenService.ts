import { query } from "../config/db";
import { MODEL_TOKEN_SQL } from "../sql/modelTokens";
import {
  encryptSecret,
  decryptSecret,
} from "./encryption";

export async function saveModelToken(
  userId: string,
  provider: string,
  token: string,
) {
  const encryptedToken = encryptSecret(token);

  const [data] = await query<{
    id: string;
    provider: string;
    is_configured: boolean;
  }>(MODEL_TOKEN_SQL, "save", [
    userId,
    provider,
    encryptedToken,
    new Date().toISOString(),
  ]);

  return data;
}

export async function getModelToken(
  userId: string,
  provider: string,
): Promise<string | null> {
  const [data] = await query<{
    encrypted_token: string;
  }>(MODEL_TOKEN_SQL, "get", [userId, provider]);

  if (!data) {
    return null;
  }

  return decryptSecret(data.encrypted_token);
}
