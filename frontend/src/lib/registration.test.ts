import test from "node:test";
import assert from "node:assert/strict";
import { toRegistrationUrl } from "./registration";

test("ouvre l'écran d'inscription en gardant PKCE et state", () => {
  const url = new URL(
    toRegistrationUrl(
      "http://keycloak.test/realms/educi/protocol/openid-connect/auth?client_id=educi-frontend" +
        "&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fapi%2Fauth%2Fcallback%2Fkeycloak" +
        "&state=abc&code_challenge=xyz&code_challenge_method=S256"
    )
  );
  assert.equal(url.pathname, "/realms/educi/protocol/openid-connect/registrations");
  assert.equal(url.searchParams.get("code_challenge"), "xyz");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("state"), "abc");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "http://localhost:3000/api/auth/callback/keycloak"
  );
});

test("refuse une URL qui n'est pas celle de Keycloak (page d'erreur next-auth)", () => {
  assert.throws(() => toRegistrationUrl("http://localhost:3000/api/auth/error?error=OAuthSignin"));
});
