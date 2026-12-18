import test from "node:test";
import assert from "node:assert/strict";
import { asyncHandler, errorHandler } from "./asyncHandler.js";

function fakeRes() {
  return {
    headersSent: false,
    statusCode: 200,
    body: undefined,
    ended: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; },
  };
}

test("asyncHandler transmet une promesse rejetée à next() au lieu de la laisser non gérée", async () => {
  const pgError = Object.assign(new Error('invalid byte sequence for encoding "UTF8": 0x00'), { code: "22021" });
  let received;
  await new Promise((resolve) => {
    asyncHandler(async () => { throw pgError; })({}, fakeRes(), (err) => { received = err; resolve(); });
  });
  assert.equal(received, pgError);
});

test("asyncHandler laisse passer un handler qui réussit sans appeler next()", async () => {
  let nextCalled = false;
  const res = fakeRes();
  await asyncHandler(async (_req, r) => { r.status(201).json({ ok: true }); })({}, res, () => { nextCalled = true; });
  await new Promise((r) => setImmediate(r));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 201);
});

test("errorHandler renvoie un 500 JSON générique, sans détail Postgres", () => {
  const res = fakeRes();
  const err = Object.assign(new Error('relation "chat_messages" does not exist'), { code: "42P01" });
  const original = console.error;
  console.error = () => {};
  try {
    errorHandler(err, { method: "GET", originalUrl: "/conversations" }, res, () => {});
  } finally {
    console.error = original;
  }
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: "Erreur interne du serveur" });
  assert.ok(!JSON.stringify(res.body).includes("chat_messages"));
});

test("errorHandler ferme la connexion si la réponse a déjà commencé (stream SSE)", () => {
  const res = fakeRes();
  res.headersSent = true;
  const original = console.error;
  console.error = () => {};
  try {
    errorHandler(new Error("coupure"), { method: "POST", originalUrl: "/chat" }, res, () => {});
  } finally {
    console.error = original;
  }
  assert.equal(res.ended, true);
  assert.equal(res.body, undefined);
});

test("errorHandler conserve un statut 4xx des erreurs du parseur JSON", () => {
  const res = fakeRes();
  const original = console.error;
  console.error = () => {};
  try {
    errorHandler(Object.assign(new SyntaxError("Unexpected token"), { status: 400 }), { method: "POST", originalUrl: "/chat" }, res, () => {});
  } finally {
    console.error = original;
  }
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: "Requête invalide" });
});
