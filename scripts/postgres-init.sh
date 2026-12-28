#!/bin/sh
# ============================================================================
# postgres-init.sh — Comptes et bases Postgres (I15)
# Lancé par le service docker "postgres-init" à chaque `docker compose up`,
# avant keycloak, auth-service et chat-service. Rejouable sans risque.
#
#   keycloak_db  propriétaire keycloak_user  (comptes, realm)
#   educi_db     propriétaire educi_app      (conversations, profils)
#
# Aucun des deux comptes ne peut se connecter à la base de l'autre.
# educi_admin (super-utilisateur) ne sert plus qu'ici et aux sauvegardes.
# Les mots de passe sont réappliqués à chaque passage : pour en changer,
# modifier .env puis `docker compose up -d`.
# ============================================================================
set -eu

for v in KEYCLOAK_DB_PASSWORD APP_DB_PASSWORD; do
  eval "value=\${$v:-}"
  if [ -z "$value" ]; then echo "❌ [postgres-init] $v est vide"; exit 1; fi
done

# Une base d'avant la séparation contient encore les tables de Keycloak.
# Continuer lui ferait créer un realm neuf dans une base vide : tous les
# comptes sembleraient perdus.
OLD=$(psql -d educi_db -v ON_ERROR_STOP=1 -qAtc "SELECT to_regclass('public.user_entity') IS NOT NULL")
if [ "$OLD" != "f" ]; then
  echo "❌ [postgres-init] educi_db contient encore les tables de Keycloak."
  echo "   Séparer les bases d'abord : voir « Séparer une ancienne base » dans keycloak/README.md"
  exit 1
fi

psql -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
\getenv keycloak_password KEYCLOAK_DB_PASSWORD
\getenv app_password APP_DB_PASSWORD

SELECT 'CREATE ROLE keycloak_user' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'keycloak_user') \gexec
SELECT 'CREATE ROLE educi_app' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'educi_app') \gexec
ALTER ROLE keycloak_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'keycloak_password';
ALTER ROLE educi_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_password';

SELECT 'CREATE DATABASE keycloak_db OWNER keycloak_user' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'keycloak_db') \gexec
ALTER DATABASE keycloak_db OWNER TO keycloak_user;
ALTER DATABASE educi_db OWNER TO educi_app;

-- Par défaut, tout compte peut se connecter à toute base.
REVOKE ALL ON DATABASE keycloak_db, educi_db, postgres, template1 FROM PUBLIC;
SQL
echo "✅ [postgres-init] keycloak_db (keycloak_user) et educi_db (educi_app) prêtes."
