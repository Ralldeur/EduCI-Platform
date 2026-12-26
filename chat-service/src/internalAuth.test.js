import test from "node:test";
import assert from "node:assert/strict";
import { readInternalToken, requireInternalToken } from "./internalAuth.js";

const TOKEN = "t".repeat(40);

function run(headers) {
  let status = null;
  let passed = false;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  requireInternalToken(TOKEN)({ headers }, res, () => { passed = true; });
  return { status, passed };
}

test("le bon secret passe", () => {
  assert.deepEqual(run({ "x-internal-token": TOKEN }), { status: null, passed: true });
});

test("secret absent, faux ou tronqué : 401, même avec un rôle admin forgé", () => {
  for (const value of [undefined, "", "faux", TOKEN.slice(1), `${TOKEN}t`, [TOKEN]]) {
    const headers = { "x-user-id": "x", "x-user-roles": "ROLE_ADMIN", "x-internal-token": value };
    assert.deepEqual(run(headers), { status: 401, passed: false });
  }
});

test("le service refuse de démarrer sans secret suffisant", () => {
  assert.throws(() => readInternalToken({}), /INTERNAL_SERVICE_TOKEN/);
  assert.throws(() => readInternalToken({ INTERNAL_SERVICE_TOKEN: "court" }), /trop court/);
  assert.equal(readInternalToken({ INTERNAL_SERVICE_TOKEN: TOKEN }), TOKEN);
});
