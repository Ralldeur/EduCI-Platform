#!/bin/bash
# ============================================================================
# harden-ssh.sh — Désactive l'authentification par mot de passe SSH
# ATTENTION : Ne lancer QU'APRÈS avoir vérifié que la connexion par clé fonctionne
# Usage : sudo bash scripts/harden-ssh.sh
# ============================================================================

set -euo pipefail

echo "🔒 Durcissement SSH — désactivation PasswordAuthentication"

# --- Vérifications préliminaires ---
if [[ $EUID -ne 0 ]]; then
   echo "❌ Ce script doit être lancé en root (sudo)" >&2
   exit 1
fi

SSHD_CONFIG="/etc/ssh/sshd_config"
BACKUP="${SSHD_CONFIG}.bak.$(date +%Y%m%d-%H%M%S)"

# --- 1. Vérifier qu'au moins une clé publique est autorisée ---
echo "🔍 Vérification de ~/.ssh/authorized_keys..."
AUTHORIZED_KEYS="/root/.ssh/authorized_keys"
if [[ ! -f "$AUTHORIZED_KEYS" ]]; then
    echo "❌ Fichier $AUTHORIZED_KEYS introuvable" >&2
    echo "   Ajoutez votre clé publique AVANT de lancer ce script." >&2
    exit 1
fi

KEY_COUNT=$(grep -c "^ssh-" "$AUTHORIZED_KEYS" || true)
if [[ $KEY_COUNT -eq 0 ]]; then
    echo "❌ Aucune clé publique trouvée dans $AUTHORIZED_KEYS" >&2
    echo "   Ajoutez votre clé publique AVANT de lancer ce script." >&2
    exit 1
fi
echo "   ✅ $KEY_COUNT clé(s) publique(s) trouvée(s)"

# --- 2. Tester la connexion par clé (depuis une autre session) ---
echo ""
echo "⚠️  TEST MANUEL REQUIS AVANT DE CONTINUER :"
echo "   Ouvrez un NOUVEAU terminal et testez :"
echo "     ssh -i ~/.ssh/educi_contabo root@$(hostname -I | awk '{print $1}')"
echo "   (ou votre IP publique)"
echo ""
echo "   La connexion doit réussir SANS demander de mot de passe."
echo ""
read -p "   La connexion par clé a-t-elle fonctionné ? (y/N) " -r REPLY
if [[ ! "$REPLY" =~ ^[Yy]$ ]]; then
    echo "❌ Abandon. Résolvez la connexion par clé d'abord." >&2
    exit 1
fi

# --- 3. Sauvegarder la config SSH ---
echo "💾 Sauvegarde de $SSHD_CONFIG vers $BACKUP..."
cp "$SSHD_CONFIG" "$BACKUP"

# --- 4. Modifier sshd_config ---
echo "✏️  Modification de $SSHD_CONFIG..."
# Désactiver l'authentification par mot de passe
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' "$SSHD_CONFIG"
# S'assurer que l'authentification par clé reste active
sed -i 's/^#\?PubkeyAuthentication.*/PubkeyAuthentication yes/' "$SSHD_CONFIG"
# Désactiver l'authentification par challenge-response (souvent utilisée pour PAM)
sed -i 's/^#\?ChallengeResponseAuthentication.*/ChallengeResponseAuthentication no/' "$SSHD_CONFIG"
# Désactiver UsePAM pour l'auth par mot de passe (optionnel, selon config)
# sed -i 's/^#\?UsePAM.*/UsePAM no/' "$SSHD_CONFIG"

# --- 5. Valider la config SSH ---
echo "✅ Validation de la configuration SSH..."
sshd -t || {
    echo "❌ Configuration SSH invalide ! Restauration..." >&2
    cp "$BACKUP" "$SSHD_CONFIG"
    exit 1
}

# --- 6. Redémarrer SSH ---
echo "🔄 Redémarrage de sshd..."
systemctl reload sshd || systemctl restart sshd

echo ""
echo "✅ PasswordAuthentication désactivé."
echo "   Connexion désormais UNIQUEMENT par clé SSH."
echo "   Sauvegarde : $BACKUP (pour restauration si besoin)"