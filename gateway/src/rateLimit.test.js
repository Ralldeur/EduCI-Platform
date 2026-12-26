import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { chatRateLimits } from "./rateLimit.js";

async function withServer(limits, fn) {
  const app = express();
  // Tient lieu de requireAuth : l'identité vient d'un en-tête de test.
  app.use("/api/chat", (req, _res, next) => {
    req.headers["x-user-id"] = req.headers["x-test-sub"];
    next();
  }, chatRateLimits(limits), (req, res) => res.json({ url: req.url }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const call = (path, sub = "alice", headers = {}) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/chat${path}`, { method: "POST", headers: { "x-test-sub": sub, ...headers } });
  try {
    await fn(call);
  } finally {
    server.close();
  }
}
const statuses = async (n, f) => {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push((await f()).status);
  return out;
};

test("génération : la 6e requête de la minute reçoit un 429 JSON avec Retry-After", async () => {
  await withServer(undefined, async (call) => {
    assert.deepEqual(await statuses(5, () => call("/exercises/generate")), Array(5).fill(200));
    const res = await call("/exercises/generate");
    assert.equal(res.status, 429);
    assert.match(res.headers.get("content-type"), /application\/json/);
    assert.ok(Number(res.headers.get("retry-after")) > 0);
    const body = await res.json();
    assert.match(body.error, /5 générations d'exercices par minute/);
    assert.ok(body.retryAfter > 0 && body.retryAfter <= 60);
  });
});

test("IA : 20 demandes par minute, chat et correction confondus", async () => {
  await withServer(undefined, async (call) => {
    assert.deepEqual(await statuses(15, () => call("/chat")), Array(15).fill(200));
    assert.deepEqual(await statuses(5, () => call("/exercises/correct")), Array(5).fill(200));
    assert.equal((await call("/chat")).status, 429);
  });
});

test("la clé est l'utilisateur, pas l'adresse IP", async () => {
  await withServer(undefined, async (call) => {
    await statuses(6, () => call("/exercises/generate", "alice", { "x-forwarded-for": "10.0.0.1" }));
    assert.equal((await call("/exercises/generate", "alice", { "x-forwarded-for": "10.0.0.2" })).status, 429);
    assert.equal((await call("/exercises/generate", "bob")).status, 200);
  });
});

test("les autres routes n'entament pas le quota IA et gardent leur URL", async () => {
  await withServer(undefined, async (call) => {
    assert.deepEqual(await statuses(30, () => call("/conversations")), Array(30).fill(200));
    const res = await call("/chat");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: "/chat" });
  });
});

test("casse et slash final ne contournent pas la limite", async () => {
  await withServer({ ai: 1, generate: 1, total: 100 }, async (call) => {
    assert.equal((await call("/chat")).status, 200);
    assert.equal((await call("/CHAT")).status, 429);
    assert.equal((await call("/chat/")).status, 429);
  });
});

test("plafond général sur /api/chat", async () => {
  await withServer({ ai: 20, generate: 5, total: 3 }, async (call) => {
    assert.deepEqual(await statuses(4, () => call("/conversations")), [200, 200, 200, 429]);
  });
});
