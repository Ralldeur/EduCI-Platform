import { createRemoteJWKSet, jwtVerify } from "jose";

const ISSUER = process.env.KEYCLOAK_ISSUER || "http://localhost:8080/realms/educi";
const JWKS_URL = process.env.KEYCLOAK_JWKS || "http://keycloak:8080/realms/educi/protocol/openid-connect/certs";

// Seuls les tokens UTILISATEUR émis pour le frontend sont acceptés (I7).
// Sans ces deux contrôles, n'importe quel token signé par le realm passait :
// par exemple un token client_credentials du compte de service
// educi-admin-service (aud realm-management/account) était accepté et
// traité comme un utilisateur. Ce compte de service ne parle qu'à l'API
// Admin de Keycloak, jamais au gateway (voir frontend/src/lib/keycloakAdmin.ts).
//   - aud : ajoutée par le mapper "educi-backend-audience" du client
//           educi-frontend (keycloak/realm-*.json) ;
//   - azp : le client qui a obtenu le token doit être educi-frontend.
export const AUDIENCE = "educi-backend";
export const ALLOWED_AZP = "educi-frontend";

// Le JWKS est mis en cache et rafraîchi automatiquement par `jose`.
const jwks = createRemoteJWKSet(new URL(JWKS_URL));

/**
 * Vérifie le JWT Bearer, puis attache l'identité de l'utilisateur en headers
 * internes (x-user-id, x-user-email, x-user-roles, x-user-firstname) transmis
 * aux services en aval. Ceux-ci font confiance à ces headers car ils ne sont
 * accessibles qu'à l'intérieur du réseau Docker (jamais exposés au client).
 */
export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Token manquant" });
  }

  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: AUDIENCE });
    if (payload.azp !== ALLOWED_AZP) {
      console.error(`[gateway] JWT refusé : azp=${payload.azp} (attendu ${ALLOWED_AZP})`);
      return res.status(401).json({ error: "Token invalide ou expiré" });
    }

    req.headers["x-user-id"] = payload.sub;
    req.headers["x-user-email"] = payload.email || "";
    req.headers["x-user-roles"] = (payload.realm_access?.roles || []).join(",");
    // Claim standard du scope OIDC "profile" (voir realm-export.json,
    // defaultClientScopes du client educi-frontend) — utilisé par
    // chat-service (promptBuilder.js) pour que l'IA s'adresse à l'élève par
    // son prénom. encodeURIComponent : les headers HTTP doivent rester en
    // ASCII, or given_name peut contenir des accents ("Élève") ; chat-service
    // le décode symétriquement (voir identity() dans src/index.js).
    req.headers["x-user-firstname"] = encodeURIComponent(payload.given_name || "");

    next();
  } catch (err) {
    console.error("[gateway] JWT invalide:", err.message);
    return res.status(401).json({ error: "Token invalide ou expiré" });
  }
}
