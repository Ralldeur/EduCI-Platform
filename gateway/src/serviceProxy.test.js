import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readInternalToken, serviceProxy } from "./serviceProxy.js";

const TOKEN = "t".repeat(40);
const listen = (app) => new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });

test("le proxy ajoute le secret et écrase celui du client", async () => {
  const service = await listen(express().use((req, res) => res.json({ token: req.headers["x-internal-token"], url: req.url })));
  const gateway = await listen(
    express().use("/api/chat", serviceProxy(`http://127.0.0.1:${service.address().port}`, TOKEN))
  );
  try {
    const url = `http://127.0.0.1:${gateway.address().port}/api/chat/conversations?x=1`;
    for (const headers of [{}, { "X-Internal-Token": "valeur-du-client" }]) {
      const res = await fetch(url, { headers });
      assert.deepEqual(await res.json(), { token: TOKEN, url: "/conversations?x=1" });
    }
  } finally {
    for (const s of [gateway, service]) { s.closeAllConnections(); s.close(); }
  }
});

test("le gateway refuse de démarrer sans secret suffisant", () => {
  assert.throws(() => readInternalToken({}), /INTERNAL_SERVICE_TOKEN/);
  assert.throws(() => readInternalToken({ INTERNAL_SERVICE_TOKEN: "court" }), /trop court/);
});
