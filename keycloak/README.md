# Keycloak — realm `educi`

## Séparer une ancienne base

Keycloak a sa propre base, `keycloak_db`. Avant cela, ses tables étaient dans
`educi_db` ; `postgres-init` refuse alors de démarrer. À faire une seule fois
(en production, ajouter les deux fichiers `-f` habituels aux commandes compose) :

1. `docker compose stop frontend gateway auth-service chat-service keycloak`
2. `bash scripts/backup-db.sh`
3. `bash scripts/restore-db.sh <le fichier educi_db_… créé>` : il est réparti
   entre les deux bases, l'ancienne est conservée sous un autre nom.
4. `docker compose up -d`

Une fois l'application vérifiée, supprimer l'ancienne base avec la commande
affichée à l'étape 3 : elle contient encore les comptes.

## Monter de version

Version épinglée par digest dans `Dockerfile` (26.8.4). La base est migrée au
premier démarrage, **sans retour arrière possible** : revenir à l'ancienne
version impose de restaurer une sauvegarde.

1. `bash scripts/backup-db.sh`, puis `bash scripts/restore-db.sh --verifier <fichier>`.
2. Lire le guide de migration (<https://www.keycloak.org/docs/latest/upgrading/>),
   changer la version et le digest, `docker compose build keycloak`, `up -d keycloak`.
3. `docker compose --profile manual run --rm keycloak-sync-realm`, puis vérifier
   connexion, `/admin/users`, `/settings` et une inscription.

Dépendances à surveiller : scope `basic` sur `educi-frontend` (claim `sub`),
scope `kc-admin-api` sur `educi-admin-service` (API Admin), `grade_level` et
`bac_series` déclarés dans le profil utilisateur. « Full scope allowed »,
encore actif sur nos clients, est déprécié (avertissement dans les journaux).

## Comptes de démo (dev uniquement)

`realm-export.json` (realm du **dev**) définit deux comptes applicatifs,
**sans aucun mot de passe** dans le fichier :

- `eleve.demo` (`ROLE_STUDENT`)
- `admin.demo` (`ROLE_ADMIN`)

Leur mot de passe vient du `.env` racine (jamais committé) :
`DEMO_STUDENT_PASSWORD` et `DEMO_ADMIN_PASSWORD` (voir `.env.example`). Le
conteneur `keycloak-fix-roles` (à chaque démarrage) les applique seulement
aux comptes qui n'ont encore aucun mot de passe ; il n'écrase jamais un mot
de passe existant. Sans ces variables, les comptes existent mais personne
ne peut s'y connecter.

Les mots de passe de démo des anciennes versions ont été retirés de
l'historique git. Une instance de dev créée avant ce changement garde
toutefois les anciens mots de passe en base : les changer depuis la console
admin (Users → compte → Credentials → Reset password), ou repartir d'un
volume vierge.

La **production** utilise `realm-prod.json`, qui ne contient aucun compte de
démo (voir `DEPLOY-CHECKLIST.md`). Ne jamais importer `realm-export.json` en
prod.

### Compte admin Keycloak (realm `master`)

Couvert séparément dans `docker-compose.yml` (variables `KEYCLOAK_ADMIN` /
`KEYCLOAK_ADMIN_PASSWORD`, actuellement `admin`/`admin` par défaut) — voir
les commentaires à cet endroit, même logique de "committé en clair, à
changer avant prod, la variable seule ne suffit pas sur une instance déjà
initialisée".

## Rôle `default-roles-educi` manquant sur les comptes de démo (API Account)

Découvert en implémentant `/settings` (prénom modifiable par l'élève,
Keycloak Account REST API — `GET`/`POST /realms/educi/account` avec le
propre access_token de l'utilisateur).

**Symptôme** : cette API renvoyait `403 Forbidden` (`"unknown_error"`,
peu parlant — la vraie raison n'apparaît que dans les logs Keycloak en
`DEBUG`, voir `org.keycloak.services.error.KeycloakErrorHandler`) pour
`eleve.demo` et `admin.demo`, alors qu'elle fonctionne pour un compte inscrit
normalement via `/register` sans aucune configuration supplémentaire.

**Cause** : l'API Account exige que le token porte les rôles client
`view-profile`/`manage-account` du client interne `account`. Un utilisateur
qui s'inscrit via le flux normal de Keycloak (`registrationAllowed: true`)
reçoit automatiquement le rôle composite `default-roles-educi` (qui inclut
ces deux rôles), assigné implicitement à la création du compte. Les comptes
`eleve.demo`/`admin.demo`, eux, sont créés en bloc via la section `users` de
`realm-export.json` — ce chemin d'import ne déclenche PAS cette assignation
implicite. Sans `default-roles-educi`, le token de ces comptes n'a ni
`resource_access.account`, ni même le claim `aud` correspondant (ajouté
automatiquement par Keycloak dès que `resource_access` contient une entrée
pour ce client) — aucun protocol mapper custom n'est nécessaire une fois le
rôle correctement assigné, le mapper "client roles" du scope `roles` (déjà
dans `defaultClientScopes` du client `educi-frontend`) s'en charge tout
seul.

**Corrigé pour les futurs imports** : `realmRoles` de ces deux utilisateurs
dans `realm-export.json` inclut maintenant `default-roles-educi` en plus de
leur rôle applicatif — utile seulement pour un volume Postgres/Keycloak
vierge (même limite que partout ailleurs dans ce fichier : `--import-realm`
ne ré-importe pas un realm déjà existant), donc insuffisant à lui seul pour
une instance déjà en service.

**Corrigé de façon automatique et permanente (2026-09-12)** : plutôt que de
dépendre d'une étape manuelle à se souvenir de rejouer à chaque déploiement
sur une instance déjà en service, un conteneur one-shot
`keycloak-fix-roles` (voir `docker-compose.yml`, script
`scripts/keycloak-fix-roles.sh`) tourne à **chaque démarrage** de la stack
(dev et prod) et :

1. s'authentifie avec le compte de service `educi-admin-service`
   (`client_credentials`) ;
2. vérifie, pour **tous** les comptes réels du realm (pas seulement
   `eleve.demo`/`admin.demo` — coût négligeable au volume actuel, et ça
   couvre aussi tout futur compte de démo/seed importé de la même façon),
   s'ils portent bien les rôles CLIENT `account:view-profile` et
   `account:manage-account` (directement, pas via le rôle composite — voir
   le script pour le détail de ce choix, plus robuste face à un futur
   renommage du realm) ;
3. assigne directement les rôles manquants, sans toucher aux comptes déjà
   corrects.

Idempotent — sur une instance déjà correcte, il ne fait que vérifier et
logger, aucun appel d'écriture. Voir ses logs avec :

```bash
docker logs educi-keycloak-fix-roles
```

Sortie attendue (`✅` = déjà bon, `🔧` = corrigé à l'instant) :

```
🔎 [keycloak-fix-roles] 4 compte(s) à vérifier.
  ✅ admin.demo : déjà bon (view-profile + manage-account présents).
  🔧 eleve.demo : corrigé (ajout de manage-account, view-profile).
  ...
🏁 [keycloak-fix-roles] terminé.
```

Un `❌` dans ces logs (échec d'authentification, rôle `view-profile`/
`manage-account` introuvable sur le client `account`, échec HTTP à
l'assignation) signale un problème réel à investiguer — voir la
sous-section "Permission `view-clients` requise" ci-dessous pour la panne
la plus probable.

**Aucune étape manuelle plus nécessaire** au déploiement — ni pour la
prod (voir HANDOFF.md, qui référence maintenant cette section) ni pour
resynchroniser un dev local existant.

### Permission `view-clients` requise sur `educi-admin-service`

Point à corriger par rapport à ce qui avait été supposé au départ : le rôle
`realm-management:manage-users` déjà présent sur le compte de service
`educi-admin-service` (utilisé par l'API Admin Keycloak côté `/admin/users`
du frontend) ne suffit PAS pour lister les clients du realm
(`GET /admin/realms/educi/clients`), nécessaire au script pour résoudre
l'id interne du client `account` et de ses rôles. Sans ce rôle
supplémentaire, `keycloak-fix-roles` échoue avec un `403` dès l'appel à
cet endpoint. `realmRoles`/`clientRoles` du compte de service inclut donc
maintenant aussi `realm-management:view-clients` (lecture seule — liste et
détail des clients, aucun droit de modification) dans
`realm-export.json`, en plus de `manage-users`.

Même limite que pour `default-roles-educi` ci-dessus : à appliquer une
fois, manuellement, sur une instance déjà en service (dev local actuel,
production au premier déploiement de ce changement) :

```bash
ADMIN_TOKEN=$(curl -s -X POST "$KEYCLOAK_URL/realms/master/protocol/openid-connect/token" \
  -d client_id=admin-cli -d grant_type=password \
  -d username=$KEYCLOAK_ADMIN -d password=$KEYCLOAK_ADMIN_PASSWORD \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")

SA_USER_ID=$(curl -s "$KEYCLOAK_URL/admin/realms/educi/users?username=service-account-educi-admin-service" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])")
RM_CLIENT_ID=$(curl -s "$KEYCLOAK_URL/admin/realms/educi/clients?clientId=realm-management" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])")
VIEW_CLIENTS_ROLE=$(curl -s "$KEYCLOAK_URL/admin/realms/educi/clients/$RM_CLIENT_ID/roles/view-clients" \
  -H "Authorization: Bearer $ADMIN_TOKEN")

curl -s -X POST "$KEYCLOAK_URL/admin/realms/educi/users/$SA_USER_ID/role-mappings/clients/$RM_CLIENT_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d "[$VIEW_CLIENTS_ROLE]"
```

Appliqué le 2026-09-12 sur l'instance de dev local (vérifié : le script
`keycloak-fix-roles` échouait avec `403` sans cette étape, fonctionne
après). **Pas encore appliqué en production** — à faire au déploiement de
ce changement (voir HANDOFF.md), sans quoi le conteneur
`keycloak-fix-roles` échouera systématiquement en prod (visible dans ses
logs : `client 'account' introuvable dans le realm 'educi'`).

## Secret du client `educi-admin-service`

Comme le mot de passe SMTP ci-dessous, ce secret est référencé dans
`realm-export.json` via `${vault.adminclientsecret}` (jamais en clair) — le
vrai secret vit dans `keycloak/vault/educi_adminclientsecret` (gitignored).
Un premier secret avait été committé en clair dans `realm-export.json`
(historique git jusqu'au commit qui a introduit la référence au vault) — il
a été considéré compromis et remplacé, exactement comme pour
`POSTGRES_PASSWORD`/`KEYCLOAK_ADMIN_PASSWORD` (voir audit sécurité et
docker-compose.yml). Le frontend doit avoir la même valeur dans
`KEYCLOAK_ADMIN_CLIENT_SECRET` (`.env`) — sans quoi l'API Admin Keycloak
(page `/admin/users`) échoue en authentification.

## SMTP (envoi d'e-mails — vérification de compte, mot de passe oublié)

Le realm `educi` est configuré pour envoyer ses e-mails (vérification
d'adresse à l'inscription, obligatoire — `verifyEmail: true` — et
réinitialisation de mot de passe) via le relais SMTP Brevo
(`smtp-relay.brevo.com:587`, STARTTLS).

### Le mot de passe SMTP passe par un vault, jamais par `realm-export.json`

`realm-export.json` est suivi par git — y écrire le mot de passe SMTP en
clair serait exactement le même problème que les comptes de démo plus haut.
À la place, le realm référence `${vault.smtppassword}` dans
`smtpServer.password`, résolu au runtime par le vault fichier de Keycloak :

- Le vrai mot de passe vit dans `keycloak/vault/educi_smtppassword`
  (gitignoré — voir `.gitignore` racine, jamais committé).
- Convention de nommage du vault fichier de Keycloak : `<realm>_<clé>`, donc
  `educi_smtppassword` pour la clé `smtppassword` référencée par
  `${vault.smtppassword}` — Keycloak préfixe automatiquement avec le nom du
  realm courant à la résolution.
- Activé par `--vault=file` au *build* (`keycloak/Dockerfile`) et
  `--vault-dir=/opt/keycloak/vault` au démarrage (`docker-compose.yml`).

### Pour changer le mot de passe SMTP (rotation, nouveau compte Brevo...)

1. Écraser le contenu de `keycloak/vault/educi_smtppassword` avec la
   nouvelle valeur — **sans retour à la ligne final** (le fichier est lu tel
   quel comme mot de passe littéral ; un `\n` en trop casse l'authentification
   SMTP). Vérifier avec `wc -c` que la taille correspond exactement à la
   longueur du mot de passe.
2. Redémarrer le conteneur Keycloak (`docker compose restart keycloak`) —
   le vault est relu au démarrage, pas à chaud.
3. Aucune autre étape : le realm référence déjà `${vault.smtppassword}`,
   pas la valeur elle-même.

### Pour ajouter un autre secret au vault (ex. futur provider tiers)

Créer `keycloak/vault/educi_<nomdelacle>` (même règle : pas de retour à la
ligne final), puis référencer `${vault.<nomdelacle>}` dans le champ de
config concerné via l'API Admin ou la console. Redémarrer Keycloak pour que
le nouveau fichier soit pris en compte.

## Langue des e-mails (vérification de compte, mot de passe oublié)

Par défaut, Keycloak envoie ces e-mails en anglais ("Verify Email", "Update
Your Account"...) même quand le reste de l'app est en français, car il
choisit la langue de l'e-mail via l'internationalisation du realm — pas via
la langue du navigateur de l'utilisateur.

Le thème email par défaut de Keycloak (`base`, hérité par `keycloak`, utilisé
ici puisque le realm ne définit pas de `emailTheme` custom) embarque déjà une
traduction française complète (`messages_fr.properties`, dans
`keycloak-themes-<version>.jar`) — donc pas besoin de thème email custom ni de
copier des `.ftl`. Il suffit d'activer l'internationalisation du realm et de
mettre le français par défaut :

```json
"internationalizationEnabled": true,
"supportedLocales": ["en", "fr"],
"defaultLocale": "fr"
```

Ces trois clés sont dans `realm-export.json` (import initial) et ont été
appliquées à l'instance déjà en base via l'API Admin (`PUT
/admin/realms/educi`) — comme `verifyEmail`/`smtpServer`, un changement realm
ne se ré-importe pas automatiquement sur un realm déjà existant (voir la note
"Realm 'educi' already exists. Import skipped" dans les logs au démarrage) :
sur une instance déjà démarrée, il faut le repasser via la console admin ou
l'API, `realm-export.json` seul ne suffit que pour un volume Postgres/Keycloak
vierge.

Sans locale utilisateur explicite (attribut `locale` sur le compte, ou
paramètre `kc_locale` dans l'URL de connexion), c'est ce `defaultLocale` du
realm qui est utilisé pour choisir la langue de l'e-mail — donc tous les
comptes reçoivent leurs e-mails en français par défaut, y compris ceux créés
avant ce changement.

### Débogage si l'envoi échoue avec `535 Authentication failed`

Dans l'ordre :

1. Vérifier que les identifiants sont valides indépendamment de Keycloak
   (ex. script Python `smtplib` direct contre `smtp-relay.brevo.com:587`
   avec STARTTLS) — élimine un vrai problème côté Brevo (compte suspendu,
   IP bloquée...).
2. `docker exec educi-keycloak /opt/keycloak/bin/kc.sh show-config | grep vault`
   — doit afficher `kc.vault = file`. Si absent, le provider de vault n'est
   pas actif : reconstruire l'image (`docker compose build keycloak`).
3. Vérifier que `keycloak/vault/educi_smtppassword` existe bien et que sa
   taille en octets correspond exactement à la longueur du mot de passe
   (`wc -c` — un octet de trop = retour à la ligne parasite).
4. Redémarrer Keycloak après toute modification du dossier `vault/` — les
   fichiers y sont relus au démarrage.
