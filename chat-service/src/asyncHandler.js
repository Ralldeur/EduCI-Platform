// Express 4 n'attrape pas les promesses rejetées : une exception dans un
// handler async (erreur Postgres, réseau...) devenait un "unhandledRejection"
// et Node 20 arrête alors le processus — le service redémarrait et toutes
// les requêtes en cours étaient coupées (I12). asyncHandler transmet l'erreur
// à next(), donc au middleware errorHandler ci-dessous.
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Dernier middleware de l'application : journalise l'erreur complète côté
// serveur, mais ne renvoie au client qu'un JSON générique (aucun message
// Postgres, nom de table ni stack trace).
export function errorHandler(err, req, res, _next) {
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  console.error(`[erreur] ${req.method} ${req.originalUrl} -> ${status}:`, err);
  if (res.headersSent) {
    // Réponse déjà commencée (ex. stream SSE de /chat) : on ne peut plus
    // changer le statut, on ferme proprement la connexion.
    return res.end();
  }
  // publicMessage : message écrit pour l'utilisateur (voir validation.js).
  res.status(status).json({
    error: status === 500 ? "Erreur interne du serveur" : (err.publicMessage ?? "Requête invalide"),
  });
}
