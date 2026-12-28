// Inscription Keycloak : même flux OAuth qu'une connexion, sur l'écran
// d'inscription. C'est next-auth qui doit démarrer le flux : il crée le
// code_challenge PKCE (exigé par le client educi-frontend) et le state, et
// pose les cookies que /api/auth/callback/keycloak vérifie au retour. Une URL
// construite à la main n'a ni l'un ni l'autre et Keycloak la refuse.
const AUTH_ENDPOINT = "/protocol/openid-connect/auth";
const REGISTRATION_ENDPOINT = "/protocol/openid-connect/registrations";

/** Remplace l'écran de connexion par celui d'inscription, paramètres inchangés. */
export function toRegistrationUrl(authorizationUrl: string): string {
  const url = new URL(authorizationUrl);
  // En cas d'échec, next-auth renvoie l'URL de sa page d'erreur.
  if (!url.pathname.endsWith(AUTH_ENDPOINT)) {
    throw new Error("next-auth n'a pas renvoyé d'URL d'autorisation Keycloak");
  }
  url.pathname = url.pathname.slice(0, -AUTH_ENDPOINT.length) + REGISTRATION_ENDPOINT;
  return url.toString();
}

/** Démarre le flux next-auth et renvoie l'URL du formulaire d'inscription. */
export async function startRegistration(callbackUrl: string): Promise<string> {
  const csrfRes = await fetch("/api/auth/csrf");
  if (!csrfRes.ok) throw new Error(`csrf : HTTP ${csrfRes.status}`);
  const { csrfToken } = await csrfRes.json();

  // Même appel que signIn("keycloak"), qui redirige sans laisser modifier l'URL.
  const res = await fetch("/api/auth/signin/keycloak", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl, json: "true" }),
  });
  if (!res.ok) throw new Error(`signin : HTTP ${res.status}`);
  const { url } = await res.json();
  return toRegistrationUrl(url);
}
