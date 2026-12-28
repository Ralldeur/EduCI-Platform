#!/bin/bash
# ============================================================================
# backup-db.sh — Sauvegarde des bases Postgres d'EduCI
# Usage : bash scripts/backup-db.sh
#
# Un fichier par base, avec la même date :
#   keycloak_db_<date>.dump  comptes et realm Keycloak
#   educi_db_<date>.dump     conversations et profils
# Ne contient PAS l'index des cours (volume qdrant_data) : en cas de perte,
# recharger les cours via /admin/lessons.
#
# Variables facultatives :
#   BACKUP_DIR   dossier des sauvegardes (défaut : /opt/educi-backups)
#   KEEP_DAYS    ancienneté maximale, en jours (défaut : 14)
#   PG_CONTAINER conteneur Postgres (défaut : educi-postgres)
#
# Les fichiers contiennent des données personnelles et des empreintes de mots
# de passe : accès réservé au propriétaire, jamais dans le dépôt git.
# Restauration : scripts/restore-db.sh
# ============================================================================

set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/opt/educi-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
PG_CONTAINER="${PG_CONTAINER:-educi-postgres}"
DB_USER="educi_admin"

if [[ ! "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]]; then
    echo "❌ KEEP_DAYS doit être un nombre de jours supérieur à 0" >&2
    exit 1
fi

# keycloak_db est absente tant que les bases ne sont pas séparées (I15).
DATABASES=$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -qAtc \
    "SELECT datname FROM pg_database WHERE datname IN ('educi_db', 'keycloak_db') ORDER BY 1")
if [[ "$DATABASES" != *educi_db* ]]; then
    echo "❌ Base educi_db introuvable" >&2
    exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y-%m-%d_%H%M%S)

# Écriture sous un nom provisoire (.partiel) : un fichier .dump est toujours
# complet. Un .partiel laissé par un échec part avec le ménage plus bas.
for DB in $DATABASES; do
    PARTIAL="$BACKUP_DIR/${DB}_$STAMP.dump.partiel"
    docker exec "$PG_CONTAINER" pg_dump -U "$DB_USER" -d "$DB" -Fc > "$PARTIAL"

    # Relecture : l'archive doit être lisible et contenir des données.
    TABLES=$(docker exec -i "$PG_CONTAINER" pg_restore --list < "$PARTIAL" | grep -c ' TABLE DATA ' || true)
    if [[ "$TABLES" -eq 0 ]]; then
        echo "❌ Sauvegarde de $DB illisible ou vide : $PARTIAL est inutilisable" >&2
        exit 1
    fi
done

for DB in $DATABASES; do
    FILE="$BACKUP_DIR/${DB}_$STAMP.dump"
    mv "$FILE.partiel" "$FILE"
    echo "✅ Sauvegarde : $FILE ($(du -h "$FILE" | cut -f1))"
done

# Ménage : seulement après une sauvegarde réussie, donc il en reste toujours une.
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'educi_db_*.dump*' -o -name 'keycloak_db_*.dump*' \) \
    -mtime "+$KEEP_DAYS" -print -delete | sed 's/^/🗑️  Ancienne sauvegarde supprimée : /'
