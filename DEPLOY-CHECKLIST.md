# DEPLOY-CHECKLIST.md — Liste de contrôle pour redéployer EduCI en production

> Ordre strict à suivre. Ne sautez aucune étape.

---

## 0. Préparation locale (cette machine)

- [ ] Lire ce fichier en entier
- [ ] Vérifier que `docker-compose.yml`, `docker-compose.prod.yml`, `Caddyfile` sont à jour
- [ ] Vérifier que `scripts/bootstrap-server.sh`, `scripts/harden-ssh.sh`, `scripts/deploy.sh` sont présents
- [ ] Valider la syntaxe localement :
  ```bash
  # Docker Compose (vérifie que les deux fichiers se mergent correctement).
  # --no-interpolate : n'affiche pas les valeurs du .env dans le terminal.
  # Vérifier dans la sortie que le service keycloak a bien ses 2 volumes
  # (realm-prod.json + vault).
  docker compose -f docker-compose.yml -f docker-compose.prod.yml config --no-interpolate
  # Caddyfile (via image Caddy ; DOMAIN/ACME_EMAIL requis pour que les adresses soient valides)
  docker run --rm -e DOMAIN=educi-platform.com -e ACME_EMAIL=contact@educi-platform.com \
    -v "$(pwd)/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.8-alpine \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  # Scripts shell
  shellcheck scripts/bootstrap-server.sh scripts/harden-ssh.sh scripts/deploy.sh scripts/backup-db.sh scripts/restore-db.sh scripts/postgres-init.sh
  ```

---

## 1. Acheter le domaine

- [ ] Registrar : Namecheap / Cloudflare / Gandi / autre
- [ ] Domaine choisi : `educi-platform.com` (ou autre, mettre à jour `DOMAIN` partout)
- [ ] Payer / renouveler (annuel)

---

## 2. Créer les 2 enregistrements DNS

| Type | Nom | Valeur | TTL | Notes |
|------|-----|--------|-----|-------|
| A | `@` (racine) | IP_PUBLIQUE_SERVEUR | 300 | Frontend → `https://educi-platform.com` |
| A | `auth` | IP_PUBLIQUE_SERVEUR | 300 | Keycloak → `https://auth.educi-platform.com` |

- [ ] Propagation DNS vérifiée (`dig +short educi-platform.com`, `dig +short auth.educi-platform.com`)
- [ ] **Attendre la propagation** (quelques minutes à 1h selon TTL)

---

## 3. Louer le serveur

- [ ] Fournisseur : Contabo / Hetzner / DigitalOcean / Scaleway / autre
- [ ] OS : Ubuntu 22.04 ou 24.04 LTS (64-bit)
- [ ] Spécs minimales : 2 vCPU, 4 Go RAM, 50 Go SSD
- [ ] IP publique **statique** (pas d'IP flottante qui change)
- [ ] Accès root SSH (clé ou mot de passe initial fourni par l'hébergeur)
- [ ] Noter l'IP publique : `IP_PUBLIQUE_SERVEUR`

---

## 4. Bootstrap du serveur

Sur le serveur (via SSH root) :

```bash
# 1. Cloner le repo
cd /opt
git clone https://github.com/Ralldeur/EduCI-Platform.git educi
cd educi

# 2. Lancer le bootstrap (installe Docker + ufw)
sudo bash scripts/bootstrap-server.sh
```

- [ ] `bootstrap-server.sh` terminé sans erreur
- [ ] `ufw status` montre : 22, 80, 443 autorisés ; tout le reste refusé
- [ ] `docker --version` et `docker compose version` OK

---

## 5. Restaurer les secrets depuis Bitwarden

Sur le serveur (`/opt/educi`) :

```bash
# 1. Fichier .env (depuis .env.prod.example + valeurs Bitwarden)
cp .env.prod.example .env
# Éditer .env avec les VRAIES valeurs (nano/vim)
nano .env

# 2. Vault Keycloak (2 fichiers, depuis Bitwarden)
mkdir -p keycloak/vault
# educi_smtppassword = mot de passe SMTP Brevo (xsmtpsib-...)
echo -n "VALEUR_REELLE_DEPUIS_BITWARDEN" > keycloak/vault/educi_smtppassword
# educi_adminclientsecret = secret client educi-admin-service
echo -n "VALEUR_REELLE_DEPUIS_BITWARDEN" > keycloak/vault/educi_adminclientsecret

# 3. Vérifier : pas de retour à la ligne final
wc -c keycloak/vault/educi_smtppassword
wc -c keycloak/vault/educi_adminclientsecret
# Si wc -c > longueur attendue → truncate -s -1 keycloak/vault/<fichier>

# 4. Permissions (Keycloak tourne en non-root dans le conteneur)
chmod 644 keycloak/vault/*

# 5. Realm de production : RIEN à copier. docker-compose.prod.yml monte
#    directement keycloak/realm-prod.json comme fichier d'import (ne pas
#    écraser realm-export.json : fichier suivi par git, le git pull de
#    scripts/deploy.sh échouerait ensuite). Ses placeholders ${DOMAIN} sont
#    remplacés par Keycloak à l'import à partir de la variable DOMAIN.
```

- [ ] `.env` rempli avec toutes les valeurs (pas de `REMPLIR_DEPUIS_BITWARDEN` restant)
- [ ] `.env` contient `DOMAIN` et `ACME_EMAIL` (obligatoires : `docker compose` refuse de démarrer sans eux ; pas d'adresse en `example.com`, refusée par Let's Encrypt)
- [ ] `.env` contient `INTERNAL_SERVICE_TOKEN` (**nouvelle variable obligatoire**, lot 6 : `docker compose` refuse de démarrer sans elle).
      32 caractères minimum, valeur propre à la prod, à générer avec `openssl rand -hex 32` et à enregistrer dans Bitwarden.
      Pour la changer : modifier `.env` puis `up -d gateway auth-service chat-service ml-service` (les quatre ensemble)
- [ ] `keycloak/vault/educi_smtppassword` et `educi_adminclientsecret` présents, sans `\n` final
- [ ] `chmod 644` appliqué sur les deux fichiers vault
- [ ] `keycloak/realm-prod.json` présent (fourni dans le repo, sans eleve.demo/admin.demo)

---

## 6. Premier lancement — Staging Let's Encrypt

> Utilise l'ACME staging (certificats non fiables, mais **pas de rate limit**).
> Permet de valider toute la chaîne sans risquer d'être bloqué par Let's Encrypt.

Sur le serveur (`/opt/educi`) :

```bash
# Variables : DOMAIN + ACME_EMAIL (dans .env) + ACME_CA pointant sur le staging
ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory DOMAIN=educi-platform.com \
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

- [ ] `docker compose ps` : tous les services `Up` / `healthy`
- [ ] ⚠️ **Le RAG est vide au départ en prod** : le conteneur `bootstrap` (ingestion de `BDD/`) a le
      profil `manual` et ne démarre pas avec `up -d`. Ingérer les cours via `/admin/lessons` une fois
      le premier admin créé (étape 12). Le conteneur `bootstrap` ne peut pas servir en prod : il se
      connecte par mot de passe direct (ROPC), désactivé sur `educi-frontend` en prod (I9)
- [ ] `docker logs educi-caddy` : "Obtained certificate" (staging) pour les deux domaines
- [ ] Test frontend : `curl -k https://educi-platform.com` → HTML retourné (200)
- [ ] Test Keycloak : `curl -k https://auth.educi-platform.com/realms/educi` → JSON issuer (200)
- [ ] Issuer : le JSON ci-dessus contient `"issuer":"https://auth.educi-platform.com/realms/educi"` (sans `:8080`, en `https`) —
      sinon le gateway rejettera tous les tokens (voir `KC_HOSTNAME` dans docker-compose.prod.yml)
- [ ] Token réel (`iss` + `aud`) : se connecter dans le navigateur, envoyer un message de chat, puis
      `docker logs educi-gateway 2>&1 | grep -E "JWT (invalide|refusé)"` doit être **vide**. Sinon :
      - `unexpected "iss" claim value` → `iss` du token ≠ `KEYCLOAK_ISSUER` du gateway (revoir `KC_HOSTNAME`)
      - `unexpected "aud" claim value` → mapper `educi-backend-audience` absent du client `educi-frontend`
        (realm importé avant ce mapper : lancer
        `docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile manual run --rm keycloak-sync-realm`)
      - `azp=...` → le token ne vient pas du client `educi-frontend`
- [ ] Realm : `docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile manual run --rm keycloak-sync-realm`
      affiche `I17 ✅`, `I9 ✅` (`pkce=S256, directAccessGrants=false`) et `I7 ✅` (`audience=educi-backend`)
      et, pour une base créée avec Keycloak 24, `I2` (scope `kc-admin-api`, champs `grade_level`/`bac_series`) :
      sans cette étape, `/admin/users` et `keycloak-fix-roles` échouent. Inutile sur une base neuve
- [ ] Services internes fermés : `docker run --rm --network educi_app alpine:3.20 wget -S -q -O - --header 'x-user-roles: ROLE_ADMIN' http://chat-service:8082/admin/stats`
      → `401` (préfixe du réseau : `docker network ls | grep _app`)
- [ ] `docker-compose.debug.yml` n'est **jamais** utilisé en prod (il publie des ports et annule le cloisonnement des réseaux)
- [ ] Navigateur : accepter le certificat auto-signé (staging) et vérifier l'affichage
- [ ] Console admin bloquée : `curl -k -o /dev/null -w '%{http_code}' https://auth.educi-platform.com/admin/` → `404`
      depuis une IP autre que `ADMIN_ALLOWED_IP` (même test pour `/realms/master/`). Pour administrer :
      définir `ADMIN_ALLOWED_IP=<ton IP publique>` dans `.env` puis `up -d caddy`, et la retirer ensuite

---

## 7. Passage en production (certificats réels)

> **SEULEMENT après validation complète en staging.**

⚠️ **JAMAIS `docker compose down -v` en production : efface Postgres, Qdrant, Keycloak.**

Sur le serveur :

```bash
# 1. Arrêter caddy, puis supprimer SEULEMENT son volume de données
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop caddy
docker volume rm educi_caddy_data
# (le nom exact peut varier : docker volume ls | grep caddy_data)

# 2. Relancer SANS ACME_CA (défaut = Let's Encrypt production ;
#    retirer ACME_CA du .env s'il y a été mis pour le staging)
DOMAIN=educi-platform.com \
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

- [ ] `docker logs educi-caddy` : "Obtained certificate" (production Let's Encrypt)
- [ ] `curl -I https://educi-platform.com` → `200 OK`, certificat valide (pas d'avertissement navigateur)
- [ ] `curl -I https://auth.educi-platform.com/realms/educi` → `200 OK`, certificat valide
- [ ] Navigateur : **pas d'avertissement de sécurité** (certificat reconnu)

---

## 8. Configurer Brevo (SMTP) pour le domaine

> Les emails de vérification DOIVENT partir de `noreply@educi-platform.com`
> avec SPF/DKIM valides, sinon ils finissent en spam.

Dans Brevo (console) :
- [ ] Ajouter le domaine `educi-platform.com` (Domains → Add domain)
- [ ] Configurer SPF : enregistrement TXT `@` → `v=spf1 include:spf.brevo.com ~all`
- [ ] Configurer DKIM : enregistrements TXT fournis par Brevo (ex. `brevo._domainkey`)
- [ ] Vérifier le domaine dans Brevo (bouton "Verify")

Dans Keycloak (realm `educi`) :
- [ ] Vérifier `smtpServer.from` = `noreply@<DOMAIN>` (déjà fixé à l'import par
      `realm-prod.json` via `${DOMAIN}` ; Realm Settings → Email)
- [ ] Si le realm a été importé avant ce correctif (ou avec un autre domaine) :
      le modifier à la main — console admin (Realm Settings → Email) ou API Admin
      (PUT `/admin/realms/educi`) — car un realm existant n'est jamais réimporté

> Note : le mot de passe SMTP reste dans `keycloak/vault/educi_smtppassword` (inchangé).

---

## 9. Vérifications finales

- [ ] **Inscription complète** : créer un compte test → email reçu dans la boîte → lien cliqué → choix du mot de passe → connexion OK
      (Keycloak 26 demande le mot de passe après la vérification de l'email, pas dans le formulaire)
- [ ] **Connexion / déconnexion** : cycle complet fonctionne
- [ ] **Chat** : envoyer un message → réponse IA reçue (streaming SSE OK)
- [ ] **Exercices** : générer / corriger / révéler réponse
- [ ] **Panel admin** (`/admin`) : accès avec compte admin, liste utilisateurs, suppression
- [ ] **Settings** : modifier prénom → IA utilise le nouveau prénom au message suivant
- [ ] **Emails** : "Mot de passe oublié" → email reçu → reset fonctionne

---

## 9 bis. Sauvegardes de la base

> `scripts/backup-db.sh` crée deux fichiers dans `/opt/educi-backups` (14 jours conservés) :
> `keycloak_db_…` (comptes, realm) et `educi_db_…` (conversations). `scripts/deploy.sh` le lance aussi avant
> chaque mise à jour. L'index des cours (Qdrant) n'est pas inclus : garder les fichiers des
> cours pour pouvoir les recharger via `/admin/lessons`.

- [ ] Première sauvegarde : `sudo bash /opt/educi/scripts/backup-db.sh`
- [ ] Essai de restauration de chacun des deux fichiers, sans rien changer aux bases :
      `sudo bash /opt/educi/scripts/restore-db.sh --verifier /opt/educi-backups/<fichier>.dump`
- [ ] Sauvegarde automatique chaque nuit à 3 h :
  ```bash
  echo '0 3 * * * root bash /opt/educi/scripts/backup-db.sh >> /var/log/educi-backup.log 2>&1' \
    | sudo tee /etc/cron.d/educi-backup
  ```
- [ ] Le lendemain : un nouveau fichier est présent dans `/opt/educi-backups`
- [ ] **Copier régulièrement les sauvegardes hors du serveur** (sinon elles sont perdues avec lui), par
      exemple depuis ta machine : `scp root@IP_PUBLIQUE_SERVEUR:/opt/educi-backups/<fichier>.dump .`
      Ces fichiers contiennent des données personnelles d'élèves : stockage chiffré, jamais dans git
- [ ] En cas de sinistre : `sudo bash /opt/educi/scripts/restore-db.sh /opt/educi-backups/<fichier>.dump`
      pour chacun des deux fichiers de la même date (demande confirmation et conserve l'ancienne base)

---

## 10. Activer HSTS (après tout validé)

> NE PAS FAIRE avant — un HSTS mal configuré bloque les navigateurs.

Dans `Caddyfile` (sur le serveur, puis redéployer) :
```caddy
header {
    # ... autres headers ...
    Strict-Transport-Security "max-age=300; includeSubDomains"  # 5 min d'abord
}
```
- [ ] Redéployer : `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build caddy`
- [ ] Vérifier : `curl -I https://educi-platform.com` → header `Strict-Transport-Security` présent
- [ ] Attendre 24h sans incident → augmenter `max-age` (ex. `31536000` = 1 an)
- [ ] Optionnel : soumettre au preload list (`hstspreload.org`) une fois stable

---

## 11. Durcir SSH (fortement recommandé, faisable dès la fin de l'étape 4)

Sur le serveur :
```bash
sudo bash scripts/harden-ssh.sh
```
- [ ] Connexion par clé testée et fonctionnelle AVANT
- [ ] Garder la session ouverte, refaire le test demandé depuis un autre terminal, puis répondre `y`
      (sans réponse en 5 minutes, le script remet la configuration d'avant)
- [ ] `sudo sshd -T | grep -E '^(passwordauthentication|permitrootlogin)'` → `no` et `without-password`
- [ ] Depuis ton ordinateur, le mot de passe est refusé :
      `ssh -o PubkeyAuthentication=no root@IP_PUBLIQUE_SERVEUR` → `Permission denied`

---

## 12. Realm de production séparé (recommandé)

> Le fichier `keycloak/realm-prod.json` est fourni dans le repo (sans eleve.demo/admin.demo,
> redirectUris/webOrigins limités à `https://${DOMAIN}`, remplacé par Keycloak à l'import
> à partir de la variable `DOMAIN` du conteneur). Il est monté automatiquement par
> docker-compose.prod.yml à la place de realm-export.json.

**Créer le premier administrateur** (après le premier démarrage, realm importé) :

1. S'inscrire normalement via l'UI : `https://educi-platform.com/register`
2. Vérifier l'email (lien reçu sur la boîte mail)
3. Se connecter à la console Keycloak : `https://auth.educi-platform.com/admin`
   - La console renvoie 404 par défaut (Caddyfile) : mettre d'abord
     `ADMIN_ALLOWED_IP=<ton IP publique>` dans `.env`, puis
     `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d caddy` ;
     la retirer (et relancer caddy) une fois l'opération terminée
   - Identifiants : `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` (du .env)
4. Dans le realm `educi` → Users → sélectionner l'utilisateur créé
5. Role mapping → Assign role → `ROLE_ADMIN`
6. L'utilisateur a maintenant accès au panel `/admin` de l'application

> Note : pas de comptes demo pré-créés. Le premier admin est créé par inscription réelle.

---

## 📝 Ce qui reste NON TESTÉ en local (à valider au vrai déploiement)

| Élément | Pourquoi non testable en local | Comment valider en prod |
|---------|--------------------------------|-------------------------|
| Certificats Let's Encrypt réels | Nécessite DNS public + IP publique | Étape 7 : `curl -I` + navigateur sans avertissement |
| DNS A records | Domaine pas encore acheté | Étape 2 : `dig +short` résout vers IP serveur |
| Keycloak derrière Caddy (HTTPS) | Pas de reverse proxy TLS en local | Étape 6/7 : issuer accessible en `https://auth.DOMAIN` |
| Emails Brevo avec domaine propre | Pas de domaine → pas de SPF/DKIM | Étape 8/9 : email reçu en inbox (pas spam) |
| Hairpin NAT / boucle locale | Réseau docker local fonctionne différemment | Étape 9 : inscription + login fonctionnent |
| HSTS | Risque de bloquer l'accès local | Étape 10 : activation progressive après validation |
| Rate limits Let's Encrypt | Staging n'en a pas | Étape 7 : passage prod sans erreur "too many certificates" |

---

## 🔗 Référence HANDOFF.md

> La section "Redéployer plus tard" de `HANDOFF.md` renvoie vers ce fichier.
> Maintenez les deux en cohérence.