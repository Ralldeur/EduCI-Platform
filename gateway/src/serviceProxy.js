import { createProxyMiddleware } from "http-proxy-middleware";

const MIN_LENGTH = 32;

/** Secret partagé avec les services internes (I8) ; refus de démarrer sans lui. */
export function readInternalToken(env = process.env) {
  const token = env.INTERNAL_SERVICE_TOKEN ?? "";
  if (token.length < MIN_LENGTH) {
    throw new Error(`INTERNAL_SERVICE_TOKEN absent ou trop court (${MIN_LENGTH} caractères minimum), voir .env.example`);
  }
  return token;
}

/**
 * Proxy vers un service interne. `headers` remplace un x-internal-token
 * éventuellement envoyé par le client.
 */
export function serviceProxy(target, internalToken) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    headers: { "x-internal-token": internalToken },
  });
}
