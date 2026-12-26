import express from "express";
import { rateLimit } from "express-rate-limit";

const WINDOW_MS = 60_000;

// Limites par utilisateur et par minute (I13). Seules les routes qui
// appellent le LLM (payant) ont une limite serrée ; "total" couvre tout
// /api/chat (listes, chargement de conversations...) et reste au-dessus
// d'une navigation normale.
export const CHAT_LIMITS = { ai: 20, generate: 5, total: 120 };

function perUser(limit, error) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    // x-user-id = "sub" du JWT, posé par requireAuth APRÈS vérification (une
    // valeur envoyée par le client est écrasée). Pas l'IP : toutes les
    // requêtes arrivent du serveur Next.js, donc de la même adresse.
    keyGenerator: (req) => String(req.headers["x-user-id"]),
    standardHeaders: "draft-7", // RateLimit-* et Retry-After
    legacyHeaders: false,
    handler: (_req, res) => {
      const retryAfter = Number(res.getHeader("Retry-After")) || WINDOW_MS / 1000;
      res.status(429).json({ error: `${error} Réessaie dans ${retryAfter} s.`, retryAfter });
    },
  });
}

/**
 * Limiteurs à monter sur /api/chat, après requireAuth.
 * Compteurs en mémoire : valables pour UNE instance du gateway (le cas
 * aujourd'hui) et remis à zéro à son redémarrage. Avec plusieurs instances,
 * il faudrait un stockage partagé (Redis).
 */
export function chatRateLimits(limits = CHAT_LIMITS) {
  const router = express.Router();
  router.use(perUser(limits.total, "Trop de requêtes en une minute."));
  router.use(
    "/exercises/generate",
    perUser(limits.generate, `Limite atteinte : ${limits.generate} générations d'exercices par minute.`)
  );
  router.use(
    ["/chat", "/exercises/correct"],
    perUser(limits.ai, `Limite atteinte : ${limits.ai} demandes à l'IA par minute.`)
  );
  return router;
}
