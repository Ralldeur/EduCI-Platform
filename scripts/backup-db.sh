#!/bin/bash
# ============================================================================
# backup-db.sh — Sauvegarde de la base Postgres d'EduCI
# Usage : bash scripts/backup-db.sh
#
# Contient les comptes et le realm Keycloak ET les conversations (même base,
# educi_db). Ne contient PAS l'index des cours (volume qdrant_data) : en cas
# de perte, recharger les cours via /admin/lessons.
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
DB_NAME="educi_db"

if [[ ! "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]]; then
    echo "❌ KEEP_DAYS doit être un nombre de jours supérieur à 0" >&2
    exit 1
fi

mkdir -p "$BACKUP_DIR"
FILE="$BACKUP_DIR/educi_db_$(date +%Y-%m-%d_%H%M%S).dump"
PARTIAL="$FILE.partiel"
trap 'rm -f "$PARTIAL"' EXIT

# Écriture sous un nom provisoire : un fichier .dump est toujours complet.
docker exec "$PG_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$PARTIAL"

# Relecture : l'archive doit être lisible et contenir des données.
TABLES=$(docker exec -i "$PG_CONTAINER" pg_restore --list < "$PARTIAL" | grep -c ' TABLE DATA ' || true)
if [[ "$TABLES" -eq 0 ]]; then
    echo "❌ Sauvegarde illisible ou vide : rien n'a été conservé" >&2
    exit 1
fi
mv "$PARTIAL" "$FILE"
echo "✅ Sauvegarde : $FILE ($(du -h "$FILE" | cut -f1), $TABLES tables)"

# Ménage : seulement après une sauvegarde réussie, donc il en reste toujours une.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'educi_db_*.dump' -mtime "+$KEEP_DAYS" -print -delete \
    | sed 's/^/🗑️  Ancienne sauvegarde supprimée : /'
