import test from "node:test";
import assert from "node:assert/strict";
import { HISTORY_LIMIT, loadRecentHistory } from "./history.js";

// Faux client pg qui exécute réellement le tri et la limite demandés par la
// requête SQL (ORDER BY created_at ASC|DESC, LIMIT $2) sur une table en
// mémoire : le test vérifie donc le résultat obtenu, pas seulement le texte
// de la requête.
function fakeDb(messages) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      const [conversationId, limit] = params;
      const desc = /ORDER BY created_at DESC/i.test(sql);
      const limitMatch = sql.match(/LIMIT (\d+|\$2)/i);
      assert.ok(limitMatch, "la requête doit avoir un LIMIT");
      const n = limitMatch[1] === "$2" ? limit : Number(limitMatch[1]);
      const rows = messages
        .filter((m) => m.conversation_id === conversationId)
        .sort((a, b) => (desc ? b.created_at - a.created_at : a.created_at - b.created_at))
        .slice(0, n)
        .map(({ role, content }) => ({ role, content }));
      return { rows };
    },
  };
}

// 25 messages alternés user/assistant, msg-1 le plus ancien, msg-25 le plus récent.
function conversation(count, id = "conv-1") {
  return Array.from({ length: count }, (_, i) => ({
    conversation_id: id,
    role: i % 2 === 0 ? "user" : "assistant",
    content: `msg-${i + 1}`,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
  }));
}

test("garde les 20 DERNIERS messages d'une conversation de 25, en ordre chronologique", async () => {
  const db = fakeDb(conversation(25));
  const history = await loadRecentHistory(db, "conv-1");

  assert.equal(HISTORY_LIMIT, 20);
  assert.equal(history.length, 20);
  // Les 5 plus anciens sont écartés, les plus récents sont gardés.
  assert.deepEqual(
    history.map((m) => m.content),
    Array.from({ length: 20 }, (_, i) => `msg-${i + 6}`)
  );
  assert.equal(history.at(-1).content, "msg-25", "le dernier tour doit être le plus récent");
  assert.equal(history[0].role, "assistant", "msg-6 est une réponse de l'IA");
});

test("l'ancienne requête (ASC LIMIT 20) perdait les derniers tours — régression I11", async () => {
  const db = fakeDb(conversation(25));
  const old = await db.query(
    `SELECT role, content FROM chat_messages
     WHERE conversation_id = $1
     ORDER BY created_at ASC
     LIMIT 20`,
    ["conv-1"]
  );
  assert.equal(old.rows.at(-1).content, "msg-20");
  assert.ok(!old.rows.some((m) => m.content === "msg-25"));
});

test("conversation plus courte que la limite : tout l'historique, dans l'ordre", async () => {
  const db = fakeDb([...conversation(3), ...conversation(4, "autre-conv")]);
  const history = await loadRecentHistory(db, "conv-1");
  assert.deepEqual(history.map((m) => m.content), ["msg-1", "msg-2", "msg-3"]);
});

test("conversation vide : historique vide", async () => {
  const history = await loadRecentHistory(fakeDb([]), "conv-1");
  assert.deepEqual(history, []);
});

test("la requête est paramétrée (pas de concaténation) et triée DESC", async () => {
  const db = fakeDb(conversation(2));
  await loadRecentHistory(db, "conv-1", 5);
  const { sql, params } = db.calls[0];
  assert.match(sql, /ORDER BY created_at DESC/);
  assert.match(sql, /LIMIT \$2/);
  assert.deepEqual(params, ["conv-1", 5]);
});
