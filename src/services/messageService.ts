import { query } from "../config/db";
import { MESSAGE_SQL } from "../sql/messages";

interface MessageRow {
  id: string;
  chat_id: string;
  role: string;
  content: string;
  created_at: string;
}

export async function addMessage(
  chatId: string,
  role: string,
  content: string,
) {
  const [data] = await query<MessageRow>(MESSAGE_SQL, "add", [
    chatId,
    role,
    content,
  ]);

  return data;
}

export async function getChatMessages(
  chatId: string,
) {
  return query<MessageRow>(MESSAGE_SQL, "listByChat", [
    chatId,
  ]);
}
