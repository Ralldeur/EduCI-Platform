#!/bin/sh
# ============================================================================
# Aligne un Keycloak DÉJÀ EN SERVICE sur keycloak/realm-*.json (idempotent).
#
# Pourquoi : --import-realm ne réimporte jamais un realm qui existe déjà
# ("Realm 'educi' already exists. Import skipped."). Une modification de
# realm-export.json / realm-prod.json ne touche donc que les installations
# NEUVES ; ce script applique les mêmes changements à l'instance en cours.
#
# Changements appliqués (mêmes valeurs que dans les fichiers de realm) :
#   I17 - ROLE_STUDENT dans le rôle composite par défaut (default-roles-educi) :
#         tout compte créé par l'inscription reçoit ROLE_STUDENT.
#   I9  - client educi-frontend : PKCE obligatoire (S256). En prod
#         (REALM_PROFILE=prod) : directAccessGrantsEnabled=false (plus de
#         mot de passe envoyé directement au endpoint token). En dev, ROPC
#         reste actif : le conteneur bootstrap en dépend.
#   I7  - client educi-frontend : mapper d'audience "educi-backend" dans
#         l'access token (vérifié par gateway/src/auth.js).
#   I2  - client educi-admin-service : scope "kc-admin-api". Depuis Keycloak
#         26.8.2, l'API Admin refuse (401) tout token sans l'audience ajoutée
#         par ce scope : sans lui, /admin/users et keycloak-fix-roles sont en
#         panne. Et profil utilisateur : grade_level et bac_series déclarés
#         (lecture et écriture admin), sinon l'API Admin de Keycloak 26 ne les
#         renvoie plus. À lancer une fois après la montée depuis Keycloak 24.
#
# Avant toute écriture, le script LISTE (noms seulement) les comptes qui
# n'ont aucun rôle ROLE_* — il ne les modifie pas. Ceux qui portent déjà
# default-roles-educi hériteront de ROLE_STUDENT via le composite (I17).
#
# Pourquoi le compte admin du realm master et pas educi-admin-service :
# ce compte de service n'a que manage-users + view-clients (moindre
# privilège, voir keycloak-fix-roles.sh) ; modifier les rôles par défaut et
# les clients exige manage-realm / manage-clients. Script manuel (profil
# "manual"), jamais lancé au démarrage :
#   docker compose --profile manual run --rm keycloak-sync-realm
#   (prod : ajouter -f docker-compose.prod.yml, qui fixe REALM_PROFILE=prod)
# ============================================================================
set -u

KEYCLOAK="${KEYCLOAK_URL:-http://keycloak:8080}"
REALM="educi"
FRONTEND_CLIENT="educi-frontend"
AUDIENCE_CLIENT="educi-backend"
AUDIENCE_MAPPER="educi-backend-audience"
ADMIN_CLIENT="educi-admin-service"
ADMIN_API_SCOPE="kc-admin-api"
PROFILE="${REALM_PROFILE:-dev}"
ADMIN_USER="${KEYCLOAK_ADMIN:-}"
ADMIN_PASS="${KEYCLOAK_ADMIN_PASSWORD:-}"

log() { echo "[keycloak-sync-realm] $*"; }

case "$PROFILE" in dev|prod) ;; *) log "❌ REALM_PROFILE doit valoir dev ou prod (reçu : $PROFILE)"; exit 1 ;; esac
if [ -z "$ADMIN_USER" ] || [ -z "$ADMIN_PASS" ]; then
  log "❌ KEYCLOAK_ADMIN / KEYCLOAK_ADMIN_PASSWORD manquants."
  exit 1
fi
if ! command -v jq >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  apk add --no-cache curl jq >/dev/null 2>&1 || { log "❌ installation de curl/jq impossible"; exit 1; }
fi

# --- Token admin (realm master, client admin-cli) ---------------------------
TOKEN=""
i=0
while [ -z "$TOKEN" ]; do
  TOKEN=$(curl -s -X POST "$KEYCLOAK/realms/master/protocol/openid-connect/token" \
    --data-urlencode "client_id=admin-cli" --data-urlencode "grant_type=password" \
    --data-urlencode "username=$ADMIN_USER" --data-urlencode "password=$ADMIN_PASS" \
    | jq -r '.access_token // empty')
  [ -n "$TOKEN" ] && break
  i=$((i + 1)); [ "$i" -gt 36 ] && { log "❌ authentification admin impossible après 3 min"; exit 1; }
  sleep 5
done
log "profil=$PROFILE, token admin obtenu."

API="$KEYCLOAK/admin/realms/$REALM"
api() { # api METHODE CHEMIN [CORPS_JSON] -> corps de réponse ; échoue si HTTP >= 400
  _out=$(curl -s -w '\n%{http_code}' -X "$1" "$API$2" -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" ${3:+-d "$3"})
  _code=$(printf '%s' "$_out" | tail -n 1)
  printf '%s' "$_out" | sed '$d'
  [ "$_code" -lt 400 ] || { log "❌ $1 $2 -> HTTP $_code" >&2; return 1; }
}

# --- 0. Comptes sans aucun rôle ROLE_* (liste seulement) --------------------
DEFAULT_ROLE_NAME=$(api GET "" | jq -r '.defaultRole.name')
DEFAULT_ROLE_ID=$(api GET "" | jq -r '.defaultRole.id')
log "comptes sans rôle ROLE_* (aucune modification) :"
NO_ROLE=$(api GET "/users?max=1000&briefRepresentation=true" | jq -r '.[] | select(.username | startswith("service-account-") | not) | "\(.id) \(.username)"' |
while read -r uid uname; do
  roles=$(api GET "/users/$uid/role-mappings/realm/composite" | jq -r '[.[].name] | join(",")')
  case ",$roles," in *,ROLE_*) continue ;; esac
  case ",$roles," in
    *",$DEFAULT_ROLE_NAME,"*) echo "    - $uname   (porte $DEFAULT_ROLE_NAME : héritera de ROLE_STUDENT)" ;;
    *) echo "    - $uname   (sans $DEFAULT_ROLE_NAME : restera sans rôle)" ;;
  esac
done)
echo "${NO_ROLE:-    (aucun)}"

# --- 1. I17 : ROLE_STUDENT dans le composite par défaut ---------------------
if api GET "/roles-by-id/$DEFAULT_ROLE_ID/composites/realm" | jq -e 'any(.[]; .name == "ROLE_STUDENT")' >/dev/null; then
  log "I17 ✅ ROLE_STUDENT déjà dans $DEFAULT_ROLE_NAME."
else
  STUDENT=$(api GET "/roles/ROLE_STUDENT") || exit 1
  api POST "/roles-by-id/$DEFAULT_ROLE_ID/composites" "[$STUDENT]" >/dev/null || exit 1
  log "I17 🔧 ROLE_STUDENT ajouté à $DEFAULT_ROLE_NAME."
fi

# --- 2. I9 : PKCE S256 (+ ROPC coupé en prod) sur educi-frontend ------------
CLIENT=$(api GET "/clients?clientId=$FRONTEND_CLIENT" | jq -c '.[0] // empty')
[ -n "$CLIENT" ] || { log "❌ client $FRONTEND_CLIENT introuvable"; exit 1; }
CID=$(echo "$CLIENT" | jq -r '.id')
DESIRED=$(echo "$CLIENT" | jq -c --arg p "$PROFILE" '
  del(.protocolMappers)
  | .attributes["pkce.code.challenge.method"] = "S256"
  | if $p == "prod" then .directAccessGrantsEnabled = false else . end')
CURRENT=$(echo "$CLIENT" | jq -c 'del(.protocolMappers)')
if [ "$(echo "$CURRENT" | jq -S .)" = "$(echo "$DESIRED" | jq -S .)" ]; then
  log "I9  ✅ $FRONTEND_CLIENT déjà conforme."
else
  api PUT "/clients/$CID" "$DESIRED" >/dev/null || exit 1
  log "I9  🔧 $FRONTEND_CLIENT mis à jour."
fi

# --- 3. I7 : mapper d'audience educi-backend --------------------------------
if api GET "/clients/$CID/protocol-mappers/models" | jq -e --arg n "$AUDIENCE_MAPPER" 'any(.[]; .name == $n)' >/dev/null; then
  log "I7  ✅ mapper $AUDIENCE_MAPPER déjà présent."
else
  api POST "/clients/$CID/protocol-mappers/models" "$(jq -nc --arg n "$AUDIENCE_MAPPER" --arg a "$AUDIENCE_CLIENT" '{
    name: $n, protocol: "openid-connect", protocolMapper: "oidc-audience-mapper", consentRequired: false,
    config: {"included.client.audience": $a, "id.token.claim": "false", "access.token.claim": "true",
             "introspection.token.claim": "true"}}')" >/dev/null || exit 1
  log "I7  🔧 mapper $AUDIENCE_MAPPER ajouté."
fi

# --- 4. I2 : scope kc-admin-api sur educi-admin-service ----------------------
SCOPE_ID=$(api GET "/client-scopes" | jq -r --arg n "$ADMIN_API_SCOPE" '.[] | select(.name == $n) | .id')
SID=$(api GET "/clients?clientId=$ADMIN_CLIENT" | jq -r '.[0].id // empty')
if [ -z "$SCOPE_ID" ]; then
  log "I2  ✅ scope $ADMIN_API_SCOPE absent de ce Keycloak (antérieur à 26.8.2) : rien à faire."
elif [ -z "$SID" ]; then
  log "❌ client $ADMIN_CLIENT introuvable"; exit 1
elif api GET "/clients/$SID/default-client-scopes" | jq -e --arg n "$ADMIN_API_SCOPE" 'any(.[]; .name == $n)' >/dev/null; then
  log "I2  ✅ scope $ADMIN_API_SCOPE déjà présent sur $ADMIN_CLIENT."
else
  api PUT "/clients/$SID/default-client-scopes/$SCOPE_ID" >/dev/null || exit 1
  log "I2  🔧 scope $ADMIN_API_SCOPE ajouté à $ADMIN_CLIENT."
fi

# --- 5. I2 : grade_level / bac_series déclarés dans le profil utilisateur ----
USER_PROFILE=$(api GET "/users/profile") || exit 1
NEW_PROFILE=$(echo "$USER_PROFILE" | jq -c '
  def declare($n; $d): if any(.attributes[]; .name == $n) then . else
    .attributes += [{name: $n, displayName: $d, validations: {length: {max: 50}},
                     permissions: {view: ["admin"], edit: ["admin"]}, multivalued: false}] end;
  declare("grade_level"; "Niveau scolaire") | declare("bac_series"; "Série du bac")')
if [ "$(echo "$USER_PROFILE" | jq -S .)" = "$(echo "$NEW_PROFILE" | jq -S .)" ]; then
  log "I2  ✅ grade_level et bac_series déjà déclarés."
else
  api PUT "/users/profile" "$NEW_PROFILE" >/dev/null || exit 1
  log "I2  🔧 grade_level et bac_series déclarés dans le profil utilisateur."
fi

# --- 6. État final -----------------------------------------------------------
log "état I17 : ROLE_STUDENT dans $DEFAULT_ROLE_NAME = $(api GET "/roles-by-id/$DEFAULT_ROLE_ID/composites/realm" | jq 'any(.[]; .name == "ROLE_STUDENT")')"
FINAL=$(api GET "/clients/$CID")
log "état I9  : pkce=$(echo "$FINAL" | jq -r '.attributes["pkce.code.challenge.method"] // "aucun"'), directAccessGrants=$(echo "$FINAL" | jq -r '.directAccessGrantsEnabled')"
log "état I7  : audience=$(api GET "/clients/$CID/protocol-mappers/models" | jq -r --arg n "$AUDIENCE_MAPPER" '[.[] | select(.name == $n) | .config["included.client.audience"]] | first // "aucune"')"
