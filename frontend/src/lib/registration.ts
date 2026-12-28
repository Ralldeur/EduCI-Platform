// Inscription Keycloak : même flux OAuth qu'une connexion, avec prompt=create
// (Keycloak ouvre alors son écran d'inscription). C'est next-auth qui doit
// démarrer le flux : il crée le code_challenge PKCE (exigé par le client
// educi-frontend) et le state, et pose les cookies que
// /api/auth/callback/keycloak vérifie au retour.

/** Vérifie que next-auth renvoie bien vers l'écran d'inscription Keycloak. */
export function assertRegistrationUrl(authorizationUrl: string): string {
  const url = new URL(authorizationUrl);
  // En cas d'échec, next-auth renvoie l'URL de sa page d'erreur.
  if (
    !url.pathname.endsWith("/protocol/openid-connect/auth") ||
    url.searchParams.get("prompt") !== "create"
  ) {
    throw new Error("next-auth n'a pas renvoyé l'URL d'inscription Keycloak");
  }
  return authorizationUrl;
}

/** Démarre le flux next-auth et renvoie l'URL du formulaire d'inscription. */
export async function startRegistration(callbackUrl: string): Promise<string> {
  const csrfRes = await fetch("/api/auth/csrf");
  if (!csrfRes.ok) throw new Error(`csrf : HTTP ${csrfRes.status}`);
  const { csrfToken } = await csrfRes.json();

  // Même appel que signIn("keycloak", …, { prompt: "create" }), mais une
  // erreur remonte ici au lieu de rediriger vers la page de connexion.
  const res = await fetch("/api/auth/signin/keycloak?prompt=create", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl, json: "true" }),
  });
  if (!res.ok) throw new Error(`signin : HTTP ${res.status}`);
  const { url } = await res.json();
  return assertRegistrationUrl(url);
}
