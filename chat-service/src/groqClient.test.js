import test from "node:test";
import assert from "node:assert/strict";
import { computeMaxTokens, MODEL_MAX_OUTPUT_TOKENS } from "./groqClient.js";

const messages = [{ role: "user", content: "Bonjour" }];

test("maxTokens ne dépasse jamais le plafond du serveur", () => {
  const cap = computeMaxTokens(messages, 1e9);
  assert.ok(cap <= MODEL_MAX_OUTPUT_TOKENS);
  assert.ok(computeMaxTokens(messages, 100000) <= MODEL_MAX_OUTPUT_TOKENS);
  assert.ok(computeMaxTokens(messages, Infinity) <= MODEL_MAX_OUTPUT_TOKENS);
  assert.equal(computeMaxTokens(messages, 3000), 3000);
});

test("une valeur invalide retombe sur la valeur par défaut", () => {
  for (const bad of [NaN, -5, 0, "beaucoup", undefined, null]) {
    assert.equal(computeMaxTokens(messages, bad), 6000);
  }
});
