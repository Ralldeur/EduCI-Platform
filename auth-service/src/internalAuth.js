import { createHash, timingSafeEqual } from "node:crypto";

// Secret partagé entre le gateway et les services internes (I8). Sans lui,
// tout conteneur du réseau pourrait appeler ce service avec un en-tête
// x-user-roles forgé. Copie identique dans auth-service et chat-service (pas
// de paquet partagé) ; l'équivalent Python est dans ml-service/app/main.py.
export const INTERNAL_TOKEN_HEADER = "x-internal-token";
const MIN_LENGTH = 32;

/** Lit le secret ; refuse de démarrer s'il manque ou s'il est trop court. */
export function readInternalToken(env = process.env) {
  const token = env.INTERNAL_SERVICE_TOKEN ?? "";
  if (token.length < MIN_LENGTH) {
    throw new Error(`INTERNAL_SERVICE_TOKEN absent ou trop court (${MIN_LENGTH} caractères minimum), voir .env.example`);
  }
  return token;
}

// Condensés de même longueur : timingSafeEqual l'exige, et la longueur du
// secret ne fuit pas non plus.
const digest = (value) => createHash("sha256").update(value).digest();

export function requireInternalToken(token) {
  const expected = digest(token);
  return (req, res, next) => {
    const received = req.headers[INTERNAL_TOKEN_HEADER];
    if (typeof received !== "string" || !timingSafeEqual(digest(received), expected)) {
      return res.status(401).json({ error: "Appel interne non autorisé" });
    }
    next();
  };
}
