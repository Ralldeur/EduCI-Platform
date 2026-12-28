#!/bin/bash
# ============================================================================
# deploy.sh — Déploiement / mise à jour de la stack EduCI en production
# Usage : bash scripts/deploy.sh [DOMAIN]
#   DOMAIN : argument, sinon variable d'environnement, sinon DOMAIN du .env
#   (même priorité que docker compose). Aucun domaine par défaut.
# ============================================================================

set -euo pipefail

# --- Configuration ---
COMPOSE_FILES="-f docker-compose.yml -f docker-compose.prod.yml"
PROJECT_DIR="/opt/educi"

echo "🚀 Déploiement EduCI"
echo "📁 Répertoire : $PROJECT_DIR"

cd "$PROJECT_DIR" || {
    echo "❌ Répertoire $PROJECT_DIR introuvable" >&2
    exit 1
}

# --- 1. Vérifier les prérequis ---
echo ""
echo "🔍 1/6 Vérification des prérequis..."

# .env existe ?
if [[ ! -f .env ]]; then
    echo "❌ Fichier .env manquant dans $PROJECT_DIR" >&2
    echo "   Restaurez-le depuis Bitwarden avant de déployer." >&2
    exit 1
fi
echo "   ✅ .env présent"

# Domaine : lu sans exécuter le .env (il contient des secrets et des
# caractères que le shell interpréterait).
ENV_DOMAIN=$(sed -nE 's/^[[:space:]]*DOMAIN[[:space:]]*=[[:space:]]*//p' .env | tail -n1 \
    | tr -d '\r' | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//; s/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/')
DOMAIN="${1:-${DOMAIN:-$ENV_DOMAIN}}"
if [[ -z "$DOMAIN" ]]; then
    echo "❌ DOMAIN absent : le définir dans .env ou le passer en argument" >&2
    exit 1
fi
if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
    echo "❌ DOMAIN invalide : « $DOMAIN » (attendu : nom seul, sans https:// ni /)" >&2
    exit 1
fi
if [[ "$DOMAIN" != "$ENV_DOMAIN" ]]; then
    echo "   ⚠️  Domaine différent de celui du .env (« $ENV_DOMAIN ») : un docker compose"
    echo "      lancé à la main utiliserait celui du .env"
fi
echo "   ✅ Domaine : $DOMAIN"

# Vault Keycloak présent ?
VAULT_DIR="keycloak/vault"
REQUIRED_VAULT_FILES=("educi_smtppassword" "educi_adminclientsecret")
for f in "${REQUIRED_VAULT_FILES[@]}"; do
    if [[ ! -f "$VAULT_DIR/$f" ]]; then
        echo "❌ Vault manquant : $VAULT_DIR/$f" >&2
        echo "   Restaurez les fichiers vault depuis Bitwarden." >&2
        exit 1
    fi
    # Vérifier pas de retour à la ligne final
    if [[ "$(tail -c1 "$VAULT_DIR/$f" | wc -l)" -gt 0 ]]; then
        echo "⚠️  $VAULT_DIR/$f termine par un retour à la ligne — corrigé"
        truncate -s -1 "$VAULT_DIR/$f"
    fi
done
echo "   ✅ Vault Keycloak complet (smtppassword, adminclientsecret)"

# Docker/Compose dispo ?
if ! command -v docker &>/dev/null || ! docker compose version &>/dev/null; then
    echo "❌ Docker ou docker compose non disponible" >&2
    exit 1
fi
echo "   ✅ Docker + Compose disponibles"

# --- 2. Pull des dernières images de base ---
echo ""
echo "📥 2/6 Pull des images de base..."
docker compose $COMPOSE_FILES pull --ignore-pull-failures || true

# --- 3. Git pull (code applicatif) ---
echo ""
echo "📥 3/6 Mise à jour du code (git pull)..."
git fetch origin
git status
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)
if [[ "$LOCAL" != "$REMOTE" ]]; then
    echo "   🔄 Nouveau commit distant détecté — pull..."
    git pull origin main
else
    echo "   ✅ Déjà à jour (commit $LOCAL)"
fi

# --- Sauvegarde avant mise à jour ---
# Un échec arrête le déploiement (set -e). Rien à sauvegarder au premier.
if [[ "$(docker inspect --format='{{.State.Status}}' educi-postgres 2>/dev/null || true)" == "running" ]]; then
    echo ""
    echo "💾 Sauvegarde de la base avant mise à jour..."
    bash scripts/backup-db.sh
fi

# --- 4. Build & Up ---
echo ""
echo "🔨 4/6 Build et démarrage des services..."
DOMAIN="$DOMAIN" docker compose $COMPOSE_FILES up -d --build

# --- 5. Attente santé des services ---
echo ""
echo "⏳ 5/6 Attente santé des services (max 120s)..."

SERVICES=("postgres" "qdrant" "ollama" "keycloak" "gateway" "auth-service" "chat-service" "ml-service" "frontend" "caddy")
TIMEOUT=120
INTERVAL=5
ELAPSED=0

for SVC in "${SERVICES[@]}"; do
    echo -n "   $SVC : "
    while [[ $ELAPSED -lt $TIMEOUT ]]; do
        HEALTH=$(docker inspect --format='{{.State.Health.Status}}' "educi-$SVC" 2>/dev/null || echo "no-healthcheck")
        if [[ "$HEALTH" == "healthy" ]] || [[ "$HEALTH" == "no-healthcheck" ]]; then
            # Pour les services sans healthcheck, vérifier qu'ils tournent
            if [[ "$HEALTH" == "no-healthcheck" ]]; then
                STATE=$(docker inspect --format='{{.State.Status}}' "educi-$SVC" 2>/dev/null || echo "missing")
                if [[ "$STATE" == "running" ]]; then
                    echo "running (pas de healthcheck) ✅"
                    break
                fi
            else
                echo "healthy ✅"
                break
            fi
        fi
        sleep $INTERVAL
        ELAPSED=$((ELAPSED + INTERVAL))
    done

    if [[ $ELAPSED -ge $TIMEOUT ]]; then
        echo "❌ TIMEOUT après ${TIMEOUT}s"
        echo "   Logs récents :"
        docker logs "educi-$SVC" --tail 20
        echo ""
        echo "⚠️  Déploiement INCOMPLET — voir logs ci-dessus"
        exit 1
    fi
done

# --- 6. Vérifications finales ---
echo ""
echo "✅ 6/6 Vérifications finales..."

# Frontend accessible ?
echo -n "   Frontend (https://$DOMAIN) : "
if curl -sf -k "https://$DOMAIN" -o /dev/null --max-time 10; then
    echo "OK ✅"
else
    echo "ÉCHEC ❌"
    echo "   Logs frontend :"
    docker logs educi-frontend --tail 30
fi

# Keycloak issuer accessible ?
echo -n "   Keycloak issuer (https://auth.$DOMAIN/realms/educi) : "
if curl -sf -k "https://auth.$DOMAIN/realms/educi" -o /dev/null --max-time 10; then
    echo "OK ✅"
else
    echo "ÉCHEC ❌"
    echo "   Logs keycloak :"
    docker logs educi-keycloak --tail 30
fi

# Caddy certs ?
echo -n "   Certificats Caddy : "
CERT_COUNT=$(docker exec educi-caddy ls /data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/ 2>/dev/null | wc -l || echo "0")
if [[ $CERT_COUNT -gt 0 ]]; then
    echo "$CERT_COUNT certificat(s) trouvé(s) ✅"
else
    echo "Aucun (staging ou pas encore émis) ⚠️"
fi

echo ""
echo "🎉 Déploiement terminé avec succès !"
echo ""
echo "📋 Prochaines étapes :"
echo "   - Tester l'inscription + email de vérification (noreply@$DOMAIN)"
echo "   - Vérifier SPF/DKIM Brevo pour le domaine $DOMAIN"
echo "   - Si certificats staging : passer en prod (stop caddy + docker volume rm educi_caddy_data + up sans ACME_CA)"
echo "   - Activer HSTS dans Caddyfile après validation (max-age progressif)"