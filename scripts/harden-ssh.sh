#!/bin/bash
# ============================================================================
# harden-ssh.sh — Désactive l'authentification par mot de passe SSH
# ATTENTION : Ne lancer QU'APRÈS avoir vérifié que la connexion par clé fonctionne
# Usage : sudo bash scripts/harden-ssh.sh
#
# sshd retient la PREMIÈRE valeur lue, et sshd_config inclut d'abord
# sshd_config.d/*.conf : les images des hébergeurs y mettent souvent
# "PasswordAuthentication yes" (50-cloud-init.conf), ce qui rend sans effet
# toute modification de sshd_config. Les réglages vont donc dans un fichier lu
# en premier, puis on contrôle ce que sshd applique vraiment (sshd -T).
#
# Sans confirmation finale (refus, délai, session coupée), tout est annulé.
# ============================================================================

set -euo pipefail

echo "🔒 Durcissement SSH — connexion par clé uniquement"

if [[ $EUID -ne 0 ]]; then
   echo "❌ Ce script doit être lancé en root (sudo)" >&2
   exit 1
fi

SSHD_CONFIG="/etc/ssh/sshd_config"
DROPIN="/etc/ssh/sshd_config.d/00-educi.conf"
AUTHORIZED_KEYS="/root/.ssh/authorized_keys"
CONFIRM_DELAY=300

# Réglage réellement appliqué à root (les blocs "Match" sont pris en compte).
effective() {
    sshd -T -C "user=root,host=client,addr=${SSH_CLIENT%% *}" | awk -v k="$1" '$1 == k { print $2 }'
}
SSH_CLIENT="${SSH_CLIENT:-203.0.113.1}"

reload_ssh() {
    # "ssh" sur Ubuntu/Debian, "sshd" ailleurs. Les sessions ouvertes restent.
    local unit
    for unit in ssh sshd; do
        if systemctl cat "$unit.service" >/dev/null 2>&1; then
            systemctl reload-or-restart "$unit.service"
            return
        fi
    done
    echo "❌ Service SSH introuvable" >&2
    return 1
}

# --- 1. Vérifier qu'au moins une clé publique est autorisée ---
echo "🔍 Vérification de $AUTHORIZED_KEYS..."
KEY_COUNT=$(ssh-keygen -l -f "$AUTHORIZED_KEYS" 2>/dev/null | wc -l || true)
if [[ "$KEY_COUNT" -eq 0 ]]; then
    echo "❌ Aucune clé publique valide dans $AUTHORIZED_KEYS" >&2
    echo "   Ajoutez votre clé publique AVANT de lancer ce script." >&2
    exit 1
fi
echo "   ✅ $KEY_COUNT clé(s) publique(s) trouvée(s)"

# --- 2. Tester la connexion par clé (depuis une autre session) ---
TEST_CMD="ssh -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -i ~/.ssh/VOTRE_CLE root@$(hostname -I | awk '{print $1}')"
echo ""
echo "⚠️  TEST REQUIS AVANT DE CONTINUER :"
echo "   Depuis votre ordinateur, dans un NOUVEAU terminal :"
echo "     $TEST_CMD"
echo "   (adapter le nom de la clé et l'IP publique ; avec ces options, la"
echo "   connexion ne peut réussir que par la clé)"
echo ""
read -r -p "   La connexion par clé a-t-elle fonctionné ? (y/N) " REPLY
if [[ ! "$REPLY" =~ ^[Yy]$ ]]; then
    echo "❌ Abandon, rien n'a été changé. Résolvez la connexion par clé d'abord." >&2
    exit 1
fi

# --- 3. Sauvegarder, et tout annuler si la suite n'aboutit pas ---
BACKUP_DIR=$(mktemp -d /root/ssh-avant-educi.XXXXXX)
cp -p "$SSHD_CONFIG" "$BACKUP_DIR/sshd_config"
if [[ -f "$DROPIN" ]]; then cp -p "$DROPIN" "$BACKUP_DIR/00-educi.conf"; fi

rollback() {
    trap - EXIT
    trap '' HUP INT TERM PIPE
    # La session est peut-être coupée : écrire à l'écran ne doit rien bloquer.
    echo "↩️  Annulation : retour à la configuration précédente..." >&2 || true
    cp -p "$BACKUP_DIR/sshd_config" "$SSHD_CONFIG"
    if [[ -f "$BACKUP_DIR/00-educi.conf" ]]; then
        cp -p "$BACKUP_DIR/00-educi.conf" "$DROPIN"
    else
        rm -f /etc/ssh/sshd_config.d/00-educi.conf
    fi
    reload_ssh || true
    echo "❌ Durcissement NON appliqué : les réglages SSH sont ceux d'avant." >&2 || true
    exit 1
}
trap rollback EXIT HUP INT TERM

# --- 4. Écrire les réglages ---
# Ne jamais assouplir : si root est déjà interdit ou limité, le rester.
case "$(effective permitrootlogin)" in
    no) ROOT_LOGIN="no" ;;
    forced-commands-only) ROOT_LOGIN="forced-commands-only" ;;
    *) ROOT_LOGIN="prohibit-password" ;;
esac

echo "✏️  Écriture de $DROPIN..."
mkdir -p /etc/ssh/sshd_config.d
cat > "$DROPIN" <<EOF
# Écrit par scripts/harden-ssh.sh (EduCI). Le préfixe 00 est important : sshd
# retient la première valeur lue.
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PermitRootLogin $ROOT_LOGIN
EOF
chmod 644 "$DROPIN"

# --- 5. Contrôler ce que sshd appliquera ---
hardened() {
    [[ "$(effective passwordauthentication)" == "no" ]] &&
        [[ "$(effective kbdinteractiveauthentication)" == "no" ]] &&
        [[ "$(effective pubkeyauthentication)" == "yes" ]] &&
        [[ "$(effective permitrootlogin)" != "yes" ]]
}

echo "🔍 Contrôle de la configuration..."
sshd -t
if ! hardened; then
    # Include absent de sshd_config, ou placé après d'autres réglages.
    echo "   $DROPIN n'est pas lu en premier : ajout d'un Include en tête de $SSHD_CONFIG"
    { echo "Include $DROPIN"; cat "$BACKUP_DIR/sshd_config"; } > "$SSHD_CONFIG"
    sshd -t
fi
if ! hardened; then
    echo "❌ Un autre réglage (bloc Match ?) maintient les mots de passe :" >&2
    grep -rniE '^[[:space:]]*(match|passwordauthentication|kbdinteractive|permitrootlogin)' \
        "$SSHD_CONFIG" /etc/ssh/sshd_config.d/ >&2 || true
    exit 1
fi
echo "   ✅ Mots de passe refusés, clés acceptées"

# --- 6. Appliquer, puis confirmer que l'on peut toujours entrer ---
echo "🔄 Rechargement de SSH (cette session reste ouverte)..."
reload_ssh

echo ""
echo "⚠️  NE FERMEZ PAS cette session. Refaites le test dans un NOUVEAU terminal :"
echo "     $TEST_CMD"
echo ""
REPLY=""
read -r -t "$CONFIRM_DELAY" -p "   La connexion fonctionne-t-elle toujours ? (y/N, annulation dans $((CONFIRM_DELAY / 60)) min) " REPLY || true
if [[ ! "$REPLY" =~ ^[Yy]$ ]]; then
    echo ""
    exit 1
fi

trap - EXIT HUP INT TERM
echo ""
echo "✅ Connexion désormais UNIQUEMENT par clé SSH."
echo "   Réglages : $DROPIN"
echo "   Configuration d'avant : $BACKUP_DIR"
echo "   Pour revenir en arrière : supprimer $DROPIN puis « systemctl reload ssh »"
