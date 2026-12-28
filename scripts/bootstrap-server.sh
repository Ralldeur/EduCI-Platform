#!/bin/bash
# ============================================================================
# bootstrap-server.sh — Installe Docker + ufw sur un Ubuntu neuf
# Usage : sudo bash scripts/bootstrap-server.sh
# ============================================================================

set -euo pipefail

echo "🔧 Bootstrap serveur EduCI — installation Docker + ufw"

# --- Vérifications préliminaires ---
if [[ $EUID -ne 0 ]]; then
   echo "❌ Ce script doit être lancé en root (sudo)" >&2
   exit 1
fi

if ! grep -q "Ubuntu" /etc/os-release; then
    echo "⚠️  Ce script est testé sur Ubuntu. Continue quand même ? (y/N)"
    read -r reply
    [[ "$reply" =~ ^[Yy]$ ]] || exit 1
fi

# --- Mise à jour système ---
echo "📦 Mise à jour des paquets..."
apt-get update -y
apt-get upgrade -y

# --- Installation Docker (officiel) ---
echo "🐳 Installation de Docker Engine..."
apt-get install -y ca-certificates curl gnupg lsb-release

install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | tee /etc/apt/sources.list.d/docker.list > /dev/null

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Vérification
docker --version
docker compose version

# --- Configuration ufw (pare-feu) ---
echo "🛡️  Configuration ufw..."
ufw --force reset
ufw default deny incoming
ufw default allow outgoing

# SSH (port 22) — À autoriser AVANT d'activer ufw !
ufw allow 22/tcp comment "SSH"

# HTTP/HTTPS pour Caddy
ufw allow 80/tcp comment "HTTP (Caddy)"
ufw allow 443/tcp comment "HTTPS (Caddy)"

# Activer ufw (nécessite confirmation interactive, on force via --force)
ufw --force enable

echo "✅ ufw status :"
ufw status numbered

# --- Note importante : désactivation mot de passe SSH ---
echo ""
echo "⚠️  IMPORTANT : La désactivation de l'authentification par mot de passe SSH"
echo "   N'EST PAS faite automatiquement par ce script (risque de blocage)."
echo ""
echo "   Lancez APRES avoir vérifié que la connexion par clé fonctionne :"
echo "     sudo bash scripts/harden-ssh.sh"
echo ""
echo "   harden-ssh.sh :"
echo "   - Vérifie que ~/.ssh/authorized_keys contient au moins une clé"
echo "   - Fait tester la connexion par clé avant ET après, et annule tout sans confirmation"
echo "   - Refuse les mots de passe SSH, y compris pour root ; les clés restent acceptées"

echo ""
echo "✅ Bootstrap terminé. Prochaines étapes :"
echo "   1. Cloner le repo dans /opt/educi"
echo "   2. Restaurer les secrets (.env + keycloak/vault/*)"
echo "   3. Lancer (DOMAIN et ACME_EMAIL dans .env) : ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d"