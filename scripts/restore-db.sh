#!/bin/bash
# ============================================================================
# restore-db.sh — Restauration d'une sauvegarde de scripts/backup-db.sh
# Usage :
#   bash scripts/restore-db.sh --verifier FICHIER   essai, ne change rien
#   bash scripts/restore-db.sh FICHIER              restauration réelle
#
# La base à remplacer est reconnue au contenu du fichier : keycloak_db
# (comptes) ou educi_db (conversations). Un fichier d'avant la séparation des
# bases (I15) contient les deux : il est réparti entre elles. C'est aussi la
# façon de séparer une ancienne base, voir keycloak/README.md.
#
# La sauvegarde est d'abord restaurée dans une base à part. La base actuelle
# n'est remplacée que si tout a réussi, et elle est conservée sous le nom
# <base>_avant_<date> : un échec ne fait donc rien perdre.
#
# Variables facultatives :
#   PG_CONTAINER conteneur Postgres (défaut : educi-postgres)
#   APP_CONTAINERS conteneurs arrêtés pendant l'échange des bases
# ============================================================================

set -euo pipefail

PG_CONTAINER="${PG_CONTAINER:-educi-postgres}"
APP_CONTAINERS="${APP_CONTAINERS-educi-keycloak educi-auth-service educi-chat-service}"
DB_USER="educi_admin"
STAMP=$(date +%Y%m%d_%H%M%S)
# Tables de l'application dans un fichier d'avant la séparation ; toutes les
# autres sont à Keycloak. Liste figée : ne pas y ajouter les tables créées
# après, elles n'existent dans aucun de ces fichiers.
OLD_APP_TABLES="'auth_user_profiles', 'chat_conversations', 'chat_messages'"

VERIFY=0
if [[ "${1:-}" == "--verifier" ]]; then VERIFY=1; shift; fi
FILE="${1:-}"
if [[ -z "$FILE" || ! -f "$FILE" ]]; then
    echo "Usage : bash scripts/restore-db.sh [--verifier] FICHIER.dump" >&2
    exit 1
fi

sql_in() { docker exec -e PGOPTIONS="-c client_min_messages=warning" "$PG_CONTAINER" psql -U "$DB_USER" -d "$1" -v ON_ERROR_STOP=1 -qAtc "$2"; }
sql() { sql_in postgres "$1"; }
owner_of() { if [[ "$1" == "keycloak_db" ]]; then echo keycloak_user; else echo educi_app; fi; }

CONTENT=$(docker exec -i "$PG_CONTAINER" pg_restore --list < "$FILE")
TARGETS=()
if grep -q ' TABLE public user_entity ' <<< "$CONTENT"; then TARGETS+=(keycloak_db); fi
if grep -q ' TABLE public chat_conversations ' <<< "$CONTENT"; then TARGETS+=(educi_db); fi
if [[ ${#TARGETS[@]} -eq 0 ]]; then
    echo "❌ Ce fichier ne contient ni les comptes ni les conversations d'EduCI" >&2
    exit 1
fi
echo "📦 Contenu reconnu : ${TARGETS[*]}"

STOPPED=""
cleanup() {
    for db in "${TARGETS[@]}"; do sql "DROP DATABASE IF EXISTS ${db}_essai_$STAMP" || true; done
    # shellcheck disable=SC2086 # liste de conteneurs séparés par des espaces
    if [[ -n "$STOPPED" ]]; then docker start $STOPPED >/dev/null; fi
}
trap cleanup EXIT

echo "🔍 Restauration dans une base d'essai..."
for db in "${TARGETS[@]}"; do
    temp="${db}_essai_$STAMP"
    owner=$(owner_of "$db")
    # Sans mot de passe ni droit de connexion : postgres-init.sh les donne.
    sql "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$owner') THEN CREATE ROLE $owner NOLOGIN; END IF; END \$\$"
    sql "CREATE DATABASE $temp OWNER $owner"
    sql "REVOKE ALL ON DATABASE $temp FROM PUBLIC"
    docker exec -i "$PG_CONTAINER" pg_restore -U "$DB_USER" -d "$temp" --no-owner --no-acl --role="$owner" \
        --exit-on-error --single-transaction < "$FILE"
    if [[ ${#TARGETS[@]} -eq 2 ]]; then
        # Fichier d'avant la séparation : ne garder que les tables de cette base.
        if [[ "$db" == "keycloak_db" ]]; then drop="IN"; else drop="NOT IN"; fi
        sql_in "$temp" "DO \$\$ DECLARE t text; BEGIN
            FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename $drop ($OLD_APP_TABLES)
            LOOP EXECUTE format('DROP TABLE public.%I CASCADE', t); END LOOP; END \$\$"
    fi
    count=$(sql_in "$temp" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
    if [[ "$count" -eq 0 ]]; then
        echo "❌ Aucune table pour $db : rien n'a été changé" >&2
        exit 1
    fi
    echo "   ✅ $db : $count tables"
done

if [[ $VERIFY -eq 1 ]]; then
    echo "✅ Essai terminé, les bases actuelles n'ont pas été touchées"
    exit 0
fi

echo "⚠️  Contenu remplacé par celui de la sauvegarde : ${TARGETS[*]}"
echo "   Tout ce qui y a été ajouté depuis disparaîtra de l'application."
read -r -p "   Taper RESTAURER pour continuer : " ANSWER
if [[ "$ANSWER" != "RESTAURER" ]]; then
    echo "Annulé, rien n'a été changé"
    exit 1
fi

STOPPED="$APP_CONTAINERS"
# shellcheck disable=SC2086
if [[ -n "$STOPPED" ]]; then docker stop $STOPPED >/dev/null; fi

# Première séparation : keycloak_db n'existe pas encore.
SPLIT=0
if [[ "$(sql "SELECT count(*) FROM pg_database WHERE datname = 'keycloak_db'")" -eq 0 ]]; then SPLIT=1; fi

# Tous les renommages passent ensemble ou pas du tout.
SWAP="BEGIN;"
KEPT=()
for db in "${TARGETS[@]}"; do
    sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$db', '${db}_essai_$STAMP')" >/dev/null
    if [[ "$(sql "SELECT count(*) FROM pg_database WHERE datname = '$db'")" -eq 1 ]]; then
        # L'ancienne base ne doit rester lisible que par educi_admin.
        old="${db}_avant_$STAMP"
        SWAP+=" ALTER DATABASE $db RENAME TO $old; ALTER DATABASE $old OWNER TO $DB_USER;"
        SWAP+=" REVOKE ALL ON DATABASE $old FROM PUBLIC;"
        KEPT+=("$old")
    fi
    SWAP+=" ALTER DATABASE ${db}_essai_$STAMP RENAME TO $db;"
done
sql "$SWAP COMMIT"

echo "✅ Restauré : ${TARGETS[*]}"
if [[ $SPLIT -eq 1 ]]; then
    # Les conteneurs existants visent encore l'ancienne base commune : les
    # relancer tels quels ferait créer à Keycloak un realm neuf.
    STOPPED=""
    echo "➡️  Bases séparées. Recréer maintenant les services : docker compose up -d"
    echo "   (en production, avec les deux fichiers -f habituels)"
fi
for old in "${KEPT[@]}"; do
    echo "   Ancienne base conservée. Une fois l'application vérifiée, la supprimer avec :"
    echo "   docker exec $PG_CONTAINER psql -U $DB_USER -d postgres -c 'DROP DATABASE $old'"
done
