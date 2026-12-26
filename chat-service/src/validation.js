import { CURRICULUM, normalizeGradeLevel } from "./curriculum.js";

// Validation des entrées qui finissent dans un prompt (payant) ou en base
// (I13). Les listes sont fermées : mode, matière et niveau sont recopiés
// dans le prompt système, un texte libre y serait une injection directe.
export const ALLOWED_MODES = ["CHAT", "EXERCISE", "CORRECTION", "QUIZ", "REVISION"];
export const ALLOWED_SUBJECTS = Object.keys(CURRICULUM);
export const ALLOWED_GRADE_LEVELS = [
  "CP1", "CP2", "CE1", "CE2", "CM1", "CM2",
  "6EME", "5EME", "4EME", "3EME", "2NDE", "1ERE", "TLE",
];

export const DEFAULT_EXERCISE_COUNT = 3;
export const MAX_EXERCISE_COUNT = 10;

// Taille de l'image décodée. Le frontend envoie un JPEG d'au plus
// 1600 x 1600 px, qualité 0,85 (imageCompress.ts) : 1,8 Mo mesurés dans le
// pire cas (bruit aléatoire), environ 1 Mo pour une page de texte dense.
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
// Corps JSON des deux routes qui acceptent une photo : 3 Mo d'image font
// 4 Mo en base64, plus le texte. Les autres routes n'ont que du texte.
export const PHOTO_BODY_LIMIT = "5mb";
export const TEXT_BODY_LIMIT = "100kb";

// publicMessage : renvoyé tel quel au client par errorHandler.
export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.publicMessage = message;
  }
}

const isEmpty = (value) => value === undefined || value === null || value === "";

export function parseMode(value) {
  if (!ALLOWED_MODES.includes(value)) {
    throw new ValidationError(`Mode invalide. Valeurs acceptées : ${ALLOWED_MODES.join(", ")}`);
  }
  return value;
}

/** Slug de la matière, ou null si absente. */
export function parseSubject(value) {
  if (isEmpty(value)) return null;
  const slug = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!ALLOWED_SUBJECTS.includes(slug)) {
    throw new ValidationError(`Matière invalide. Valeurs acceptées : ${ALLOWED_SUBJECTS.join(", ")}`);
  }
  return slug;
}

/**
 * Code du niveau ("TLE", "6EME"...), ou null si absent. Les libellés connus
 * ("Terminale D", attribut Keycloak en texte libre) sont acceptés, mais c'est
 * toujours le code qui est renvoyé : normalizeGradeLevel ne regarde que le
 * début du texte, garder l'original laisserait passer la suite.
 */
export function parseGradeLevel(value) {
  if (isEmpty(value)) return null;
  const code = typeof value === "string" ? normalizeGradeLevel(value) : "";
  if (!ALLOWED_GRADE_LEVELS.includes(code)) {
    throw new ValidationError(`Niveau invalide. Valeurs acceptées : ${ALLOWED_GRADE_LEVELS.join(", ")}`);
  }
  return code;
}

export function parseExerciseCount(value) {
  if (isEmpty(value)) return DEFAULT_EXERCISE_COUNT;
  const count = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(count) || count < 1 || count > MAX_EXERCISE_COUNT) {
    throw new ValidationError(`Le nombre d'exercices doit être un entier entre 1 et ${MAX_EXERCISE_COUNT}`);
  }
  return count;
}

/**
 * Data URL d'une photo, ou null si absente. Une URL http(s) est refusée :
 * elle serait téléchargée par Groq pour le compte de l'appelant.
 */
export function parseImage(value) {
  if (isEmpty(value)) return null;
  const header = typeof value === "string" ? value.match(/^data:image\/(?:png|jpeg|webp);base64,/) : null;
  if (!header) {
    throw new ValidationError("Photo invalide : seuls les formats PNG, JPEG et WebP encodés en base64 sont acceptés");
  }
  const base64 = value.slice(header[0].length);
  const unpadded = base64.replace(/={1,2}$/, "");
  if (!unpadded || /[^A-Za-z0-9+/]/.test(unpadded)) {
    throw new ValidationError("Photo invalide : encodage base64 incorrect");
  }
  if (Math.floor((unpadded.length * 3) / 4) > MAX_IMAGE_BYTES) {
    throw new ValidationError(`Photo trop volumineuse : ${MAX_IMAGE_BYTES / 1024 / 1024} Mo maximum`, 413);
  }
  return value;
}
