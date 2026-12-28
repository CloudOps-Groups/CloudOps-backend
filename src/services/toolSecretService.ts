import { query } from "../config/db";
import { TOOL_SECRET_SQL } from "../sql/toolSecrets";
import {
  encryptSecret,
  decryptSecret,
} from "./encryption";

export async function saveToolSecret(
  userId: string,
  toolId: string,
  credentials: string,
) {
  const encryptedCredentials = encryptSecret(credentials);

  const [data] = await query<{
    id: string;
    tool_id: string;
    is_configured: boolean;
  }>(TOOL_SECRET_SQL, "save", [
    userId,
    toolId,
    encryptedCredentials,
    new Date().toISOString(),
  ]);

  return data;
}

export async function getToolSecret(
  userId: string,
  toolId: string,
): Promise<string | null> {
  const [data] = await query<{
    encrypted_credentials: string;
  }>(TOOL_SECRET_SQL, "get", [userId, toolId]);

  if (!data) {
    return null;
  }

  return decryptSecret(data.encrypted_credentials);
}
