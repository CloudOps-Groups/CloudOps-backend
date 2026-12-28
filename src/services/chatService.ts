import { query } from "../config/db";
import { CHAT_SQL } from "../sql/chats";

interface ChatRow {
  id: string;
  title: string;
  provider: string | null;
  model: string | null;
  created_at: string;
  updated_at: string;
}

export async function createChat(
  userId: string,
  title = "New Chat",
  provider?: string,
  model?: string,
) {
  const [data] = await query<ChatRow>(CHAT_SQL, "create", [
    userId,
    title,
    provider ?? null,
    model ?? null,
  ]);

  return data;
}

export async function getUserChats(userId: string) {
  return query<ChatRow>(CHAT_SQL, "listByUser", [userId]);
}

export async function getChat(
  userId: string,
  chatId: string,
) {
  const [data] = await query<ChatRow>(CHAT_SQL, "getById", [
    chatId,
    userId,
  ]);

  return data ?? null;
}

export async function updateChatTitle(
  userId: string,
  chatId: string,
  title: string,
) {
  const trimmedTitle = title.trim();

  if (!trimmedTitle) {
    throw new Error("Chat title cannot be empty");
  }

  const [data] = await query<ChatRow>(CHAT_SQL, "updateTitle", [
    chatId,
    userId,
    trimmedTitle,
    new Date().toISOString(),
  ]);

  if (!data) {
    throw new Error("Chat not found");
  }

  return data;
}

export async function deleteChat(
  userId: string,
  chatId: string,
) {
  await query(CHAT_SQL, "delete", [chatId, userId]);
}
