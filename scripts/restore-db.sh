#!/bin/bash
# ============================================================================
# restore-db.sh — Restauration d'une sauvegarde de scripts/backup-db.sh
# Usage :
#   bash scripts/restore-db.sh --verifier FICHIER   essai, ne change rien
#   bash scripts/restore-db.sh FICHIER              restauration réelle
#
# La sauvegarde est d'abord restaurée dans une base à part. La base actuelle
# n'est remplacée que si tout a réussi, et elle est conservée sous le nom
# educi_db_avant_<date> : un échec ne fait donc rien perdre.
#
# Variables facultatives :
#   PG_CONTAINER conteneur Postgres (défaut : educi-postgres)
#   APP_CONTAINERS conteneurs arrêtés pendant l'échange des bases
# ============================================================================

set -euo pipefail

PG_CONTAINER="${PG_CONTAINER:-educi-postgres}"
APP_CONTAINERS="${APP_CONTAINERS-educi-keycloak educi-auth-service educi-chat-service}"
DB_USER="educi_admin"
DB_NAME="educi_db"
STAMP=$(date +%Y%m%d_%H%M%S)
TEMP_DB="${DB_NAME}_essai_$STAMP"
OLD_DB="${DB_NAME}_avant_$STAMP"

VERIFY=0
if [[ "${1:-}" == "--verifier" ]]; then VERIFY=1; shift; fi
FILE="${1:-}"
if [[ -z "$FILE" || ! -f "$FILE" ]]; then
    echo "Usage : bash scripts/restore-db.sh [--verifier] FICHIER.dump" >&2
    exit 1
fi

sql() { docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -qAtc "$1"; }

STOPPED=""
cleanup() {
    sql "DROP DATABASE IF EXISTS $TEMP_DB" || true
    # shellcheck disable=SC2086 # liste de conteneurs séparés par des espaces
    if [[ -n "$STOPPED" ]]; then docker start $STOPPED >/dev/null; fi
}
trap cleanup EXIT

echo "🔍 Restauration dans une base d'essai..."
sql "CREATE DATABASE $TEMP_DB"
docker exec -i "$PG_CONTAINER" pg_restore -U "$DB_USER" -d "$TEMP_DB" --exit-on-error --single-transaction < "$FILE"
TABLES=$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$TEMP_DB" -qAtc \
    "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
if [[ "$TABLES" -eq 0 ]]; then
    echo "❌ La sauvegarde ne contient aucune table : rien n'a été changé" >&2
    exit 1
fi
echo "   ✅ Sauvegarde valide ($TABLES tables)"

if [[ $VERIFY -eq 1 ]]; then
    echo "✅ Essai terminé, la base actuelle n'a pas été touchée"
    exit 0
fi

echo "⚠️  La base actuelle va être remplacée par : $FILE"
echo "   Tout ce qui a été ajouté depuis cette sauvegarde disparaîtra de l'application."
read -r -p "   Taper RESTAURER pour continuer : " ANSWER
if [[ "$ANSWER" != "RESTAURER" ]]; then
    echo "Annulé, rien n'a été changé"
    exit 1
fi

STOPPED="$APP_CONTAINERS"
# shellcheck disable=SC2086
if [[ -n "$STOPPED" ]]; then docker stop $STOPPED >/dev/null; fi

# Les deux renommages passent ensemble ou pas du tout.
sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$DB_NAME', '$TEMP_DB')" >/dev/null
sql "BEGIN; ALTER DATABASE $DB_NAME RENAME TO $OLD_DB; ALTER DATABASE $TEMP_DB RENAME TO $DB_NAME; COMMIT"

echo "✅ Base restaurée. L'ancienne est conservée sous le nom $OLD_DB."
echo "   Une fois l'application vérifiée, la supprimer avec :"
echo "   docker exec $PG_CONTAINER psql -U $DB_USER -d postgres -c 'DROP DATABASE $OLD_DB'"
