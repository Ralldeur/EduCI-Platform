import test from "node:test";
import assert from "node:assert/strict";
import { assertRegistrationUrl, startRegistration } from "./registration";

const AUTH = "http://keycloak.test/realms/educi/protocol/openid-connect/auth";

test("demande l'écran d'inscription à next-auth et suit son URL", async (t) => {
  const url = `${AUTH}?client_id=educi-frontend&code_challenge_method=S256&state=abc&prompt=create`;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    calls.push(input);
    return Response.json(input === "/api/auth/csrf" ? { csrfToken: "c" } : { url });
  });
  assert.equal(await startRegistration("/chat"), url);
  assert.deepEqual(calls, ["/api/auth/csrf", "/api/auth/signin/keycloak?prompt=create"]);
});

test("refuse la page d'erreur de next-auth et l'écran de connexion simple", () => {
  assert.throws(() => assertRegistrationUrl("http://localhost:3000/api/auth/error?error=OAuthSignin"));
  assert.throws(() => assertRegistrationUrl(`${AUTH}?client_id=educi-frontend`));
});
