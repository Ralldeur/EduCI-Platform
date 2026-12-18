// Historique envoyé à l'IA pour un nouveau tour de chat.
//
// On veut les N messages les PLUS RÉCENTS, dans l'ordre chronologique.
// Un simple "ORDER BY created_at ASC LIMIT N" renvoie les N PREMIERS
// messages de la conversation : au-delà de N messages, l'IA ne voyait donc
// plus que le début de l'échange et jamais les derniers tours (I11).
// On prend les N derniers (DESC), puis on les remet dans l'ordre (reverse).
// L'index (conversation_id, created_at) de db.js couvre les deux sens.
export const HISTORY_LIMIT = 20;

export async function loadRecentHistory(db, conversationId, limit = HISTORY_LIMIT) {
  const result = await db.query(
    `SELECT role, content FROM chat_messages
     WHERE conversation_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [conversationId, limit]
  );
  return result.rows.reverse();
}
