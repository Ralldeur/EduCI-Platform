# HANDOFF — EduCI

Guide opérationnel pour reprendre le projet sans assistance. Aucune valeur
secrète dans ce fichier (il est suivi par git) — voir `SECRETS-TEMPORAIRE.md`
(hors dépôt, sur le Bureau) pour les vraies valeurs actuelles, à transférer
dans un gestionnaire de mots de passe puis à supprimer.

Dernière mise à jour : 2026-12-18.

---

## ⚠️ STATUT PRODUCTION (archivé)

**La production sur Contabo (<IP du serveur>) est arrêtée depuis décembre 2026** —
l'abonnement n'a pas été renouvelé. Le projet est **en développement local uniquement**.

Les sections ci-dessous concernant le serveur, SSH, pare-feu et déploiement sont **archivées** :
elles restent valables *seulement si on redéploie un jour sur un nouveau serveur*.
Elles ne sont pas supprimées pour garder la trace de la configuration qui fonctionnait.

---

## 0. Emplacement du projet

Le dépôt vit désormais à :

```
C:\Users\zanez\Projects\educi-platform
```

(déplacé le 2026-09-06 depuis `C:\Users\zanez\OneDrive\Documents\educi-platform`,
qui posait des problèmes de synchronisation — voir le piège documenté en
section 1). C'est ce chemin à utiliser pour rouvrir le projet dans VS Code,
PyCharm, ou tout autre éditeur. Le dépôt Git est intact (même historique,
mêmes remotes) — seul l'emplacement sur disque a changé.

---

## 1. Lancer le projet en local

Depuis la racine du dépôt (`docker compose` charge automatiquement le
fichier `.env` à la racine — voir section 5) :

```bash
docker compose up -d
```

Premier lancement : construit les images, tire le modèle Ollama
(`qwen2.5:1.5b`, `nomic-embed-text`), initialise Postgres/Keycloak/Qdrant.
Compter quelques minutes.

Accès une fois démarré :
- Frontend : http://localhost:3000
- Keycloak (console admin `/admin`) : http://localhost:8080
- `keycloak.local` doit résoudre vers `127.0.0.1` dans le fichier hosts
  (`C:\Windows\System32\drivers\etc\hosts` sous Windows) — sinon le login
  échoue. Entrée attendue : `127.0.0.1 keycloak.local`.

Comptes de test (realm `educi`, dev local uniquement, voir `keycloak/README.md`) :
- `admin.demo` (rôle admin)
- `eleve.demo` (rôle élève)

Mots de passe : dans le gestionnaire de mots de passe (pas dans ce fichier).
Le conteneur `bootstrap` lit celui de `admin.demo` depuis
`BOOTSTRAP_KC_PASSWORD` dans le `.env` racine (voir `.env.example`) — sans
cette variable, l'ingestion automatique de `BDD/` s'arrête avec un message.

### Lancer le frontend seul en mode dev (hors Docker, hot-reload)

Utile pour itérer rapidement sur l'UI sans reconstruire l'image Docker à
chaque changement :

```bash
docker stop educi-frontend   # libère le port 3000
cd frontend
npm run dev
```

Nécessite `frontend/.env` (distinct du `.env` racine — voir section 5) avec
`NEXTAUTH_URL=http://localhost:3000`. Ne pas oublier de relancer
`docker compose up -d` (ou juste le conteneur frontend) après pour revenir
en mode normal.

**Ancien piège (résolu le 2026-09-06)** : le dépôt vivait auparavant dans
`C:\Users\zanez\OneDrive\Documents\educi-platform`, un dossier synchronisé
OneDrive. OneDrive déclenchait par moments une boucle de recompilation
infinie du serveur dev Next.js (le watcher de fichiers réagissait aux
écritures de synchronisation OneDrive) et ralentissait nettement les builds
Docker (retries répétés côté `npm run build`, 3-5 min au lieu de 30-90s). Le
dépôt a été déplacé vers un chemin purement local (voir section 0 ci-dessous)
pour éliminer ce problème. Si `npm run dev` semble malgré tout bloqué en
compilation perpétuelle : tuer le process, supprimer `frontend/.next`,
relancer.

---

## 2. Se connecter au serveur de production (Contabo) — ARCHIVÉE

```bash
ssh -i ~/.ssh/educi_contabo root@<IP du serveur>
```

- Clé privée : `~/.ssh/educi_contabo` (générée le 2026-09-04, dédiée à ce
  déploiement). Clé publique déjà dans `~/.ssh/authorized_keys` du serveur.
- L'authentification par mot de passe root reste active en plus de la clé
  (jamais désactivée — voir section 8, point en suspens).
- Code applicatif sur le serveur : `/opt/educi` (clone git de ce même
  dépôt, branche `main`).

⚠️ **Cette section est archivée** — le serveur Contabo n'existe plus (abonnement non renouvelé déc. 2026). Valable seulement si on redéploie.

---

## 3. Déployer un changement de code en production — ARCHIVÉE

1. En local : commit + push sur `main` comme d'habitude.
   ```bash
   git add ...
   git commit -m "..."
   git push origin main
   ```
2. Sur le serveur :
   ```bash
   ssh -i ~/.ssh/educi_contabo root@<IP du serveur>
   cd /opt/educi
   git pull origin main
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build <service>
   ```
   Remplacer `<service>` par le nom du service touché (`frontend`,
   `chat-service`, `gateway`, etc.) pour ne reconstruire que lui — ou
   l'omettre pour tout reconstruire (plus long).
3. Vérifier que le service est reparti sainement :
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
   docker logs <container> --tail 30
   ```

**Toujours utiliser les deux fichiers compose ensemble en production**
(`docker-compose.yml` ET `docker-compose.prod.yml`) — le second contient les
overrides spécifiques à ce serveur (hostname Keycloak sur l'IP publique,
mode `start` au lieu de `start-dev`, etc.). Voir les commentaires en tête de
`docker-compose.prod.yml`.

**Si un fichier du vault Keycloak ou le `.env` change** (nouveau secret,
rotation) : ces fichiers ne sont PAS dans git (gitignored), un `git pull`
ne les met donc jamais à jour automatiquement. Il faut les transférer à la
main :
```bash
scp -i ~/.ssh/educi_contabo <fichier local> root@<IP du serveur>:/opt/educi/<chemin>
```

⚠️ **Cette section est archivée** — le serveur Contabo n'existe plus (abonnement non renouvelé déc. 2026). Valable seulement si on redéploie.

---

## 4. Logs et redémarrage des services

Noms des conteneurs (préfixe `educi-`) : `frontend`, `gateway`,
`auth-service`, `chat-service`, `ml-service`, `keycloak`, `postgres`,
`qdrant`, `ollama`.

Voir les logs d'un service (local ou prod, même commande — se placer dans
le bon répertoire d'abord) :
```bash
docker logs educi-<service> --tail 50 -f    # -f pour suivre en direct
```

Redémarrer un service sans reconstruire (ex. après un changement de
config/env) :
```bash
docker compose restart <service>                                   # local
docker compose -f docker-compose.yml -f docker-compose.prod.yml restart <service>  # prod
```

État de tous les services :
```bash
docker compose ps                                                   # local
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps  # prod
```

⚠️ **La partie prod de cette section est archivée** — le serveur Contabo n'existe plus. Valable seulement si on redéploie.

---

## 5. Emplacement des secrets (valeurs dans SECRETS-TEMPORAIRE.md, pas ici)

| Secret | Local (dev) | Production |
|---|---|---|
| `POSTGRES_PASSWORD` | `.env` (racine du dépôt) — absent = valeur par défaut faible `educi_admin_pwd` (acceptable en local uniquement) | `/opt/educi/.env` sur le serveur |
| `KEYCLOAK_DB_PASSWORD` / `APP_DB_PASSWORD` (comptes Postgres limités de Keycloak et de l'application) | `.env` (racine) — absents = valeurs de dev publiques | `/opt/educi/.env` (obligatoires) |
| `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` | `.env` (racine) — absent = `admin`/`admin` par défaut | `/opt/educi/.env` |
| `GROQ_API_KEY` | `.env` (racine) et `frontend/.env` n'en a pas besoin | `/opt/educi/.env` (même clé Groq réutilisée dev+prod) |
| `NEXTAUTH_SECRET` | `.env` (racine) ET `frontend/.env` (valeurs différentes possibles) | `/opt/educi/.env` |
| `KEYCLOAK_CLIENT_SECRET` | vide partout — client `educi-frontend` public (PKCE), pas de secret | vide |
| `KEYCLOAK_ADMIN_CLIENT_SECRET` | `.env` (racine) + doit correspondre au vault `keycloak/vault/educi_adminclientsecret` | `/opt/educi/.env` + `/opt/educi/keycloak/vault/educi_adminclientsecret` |
| Mot de passe SMTP (Brevo) | `keycloak/vault/educi_smtppassword` (jamais dans `realm-export.json`, référencé via `${vault.smtppassword}`) | `/opt/educi/keycloak/vault/educi_smtppassword` (copié depuis le local, même valeur) |
| Accès SSH serveur | — | ~~clé privée `~/.ssh/educi_contabo` sur cette machine ; mot de passe root initial encore valide (voir SECRETS-TEMPORAIRE.md)~~ — **ARCHIVÉ** (serveur Contabo arrêté déc. 2026) |

Voir `keycloak/README.md` pour le détail du mécanisme de vault Keycloak
(convention de nommage, comment ajouter un nouveau secret).

**Piège à connaître** : changer `POSTGRES_PASSWORD` ou
`KEYCLOAK_ADMIN_PASSWORD` dans un `.env` ne suffit PAS sur une base déjà
initialisée — ces valeurs ne sont lues qu'à la création du volume Docker
(premier démarrage). Voir les commentaires dans `docker-compose.yml` pour
la procédure de rotation sur une instance déjà en service (`ALTER USER`
côté Postgres, changement depuis la console admin côté Keycloak).

---

## 6. Comptes tiers créés pendant le projet

Je n'ai pas créé ces comptes moi-même (sauf mention contraire) et je ne
peux donc pas garantir l'adresse e-mail exacte de chacun avec certitude —
à vérifier/compléter toi-même si besoin d'une récupération de mot de
passe :

| Service | Usage | E-mail probable | Certitude |
|---|---|---|---|
| GitHub | Dépôt `Ralldeur/EduCI-Platform` | `<adresse e-mail du propriétaire>` | Faible — le compte s'appelle "Ralldeur", l'e-mail de commit git est une adresse noreply GitHub, ne révèle pas l'e-mail d'inscription réel |
| Groq (API LLM, `chat-service`) | Génération des réponses IA | `<adresse e-mail du propriétaire>` | Faible — aucune trace de l'e-mail d'inscription dans le code, seulement la clé API |
| Brevo (relais SMTP, e-mails Keycloak) | Vérification de compte, mot de passe oublié | `<adresse e-mail du propriétaire>` | Moyenne — c'est l'adresse "from" configurée dans `keycloak/realm-export.json`, cohérent avec un compte Brevo sous cette adresse mais ne le prouve pas formellement |
| Contabo (serveur de production) | Hébergement VPS (<IP du serveur>) | `<adresse e-mail du propriétaire>` | Faible — aucune trace dans le dépôt, tu as fourni les identifiants directement en conversation |
| Registrar de domaine (Namecheap ou autre) | — | — | **Aucun compte créé à ce jour** — domaine pas encore acheté (voir section 7) |

Si un de ces comptes a été créé avec une adresse différente, c'est
probablement `<adresse e-mail du propriétaire>` ou une autre adresse personnelle que
toi seul connais avec certitude.

---

## 7. Points en suspens / connus

- **Déploiement de la personnalisation par prénom (`/settings`)** : le rôle
  manquant sur les comptes importés en bloc (`eleve.demo`/`admin.demo`) est
  désormais corrigé automatiquement à chaque démarrage par le conteneur
  one-shot `keycloak-fix-roles` (voir `docker-compose.yml` et
  `keycloak/README.md`, section "Rôle `default-roles-educi` manquant sur les
  comptes de démo") — plus d'étape manuelle à rejouer pour ce point précis.
  **Une seule étape manuelle reste nécessaire au premier déploiement de ce
  changement en prod** : accorder le rôle `realm-management:view-clients`
  au compte de service `educi-admin-service` (commande dans
  `keycloak/README.md`, sous-section "Permission `view-clients` requise"),
  sans quoi `keycloak-fix-roles` échouera systématiquement à chaque
  démarrage de la stack (visible dans `docker logs
  educi-keycloak-fix-roles`), sans bloquer le reste des services (aucun
  autre service n'en dépend). N'affecte pas les vrais comptes élèves inscrits
  normalement, qui ont toujours eu ce qu'il faut par défaut.
- **Domaine et HTTPS (ARCHIVÉ — serveur arrêté)** : pas de nom de domaine acheté (contrainte de
  paiement temporaire, voir conversation du 2026-09-04/05). Le serveur
  tournait en HTTP simple sur l'IP brute (`<IP du serveur>`), avec accès
  restreint par pare-feu (`ufw`) à une seule IP autorisée
  (`<IP de l'auteur>`, celle de l'auteur au moment du déploiement — **à
  vérifier/mettre à jour si elle a changé**, via
  `ufw allow from <IP> to any port 3000,8080 proto tcp` sur le serveur).
  Dès qu'un domaine est disponible : pointer son DNS vers l'IP du serveur,
  puis migrer `docker-compose.prod.yml` vers ce domaine + un reverse proxy
  (Caddy recommandé, gère Let's Encrypt automatiquement) — voir les
  commentaires `IP_TEMPORAIRE` dans ce fichier, qui listent précisément ce
  qui doit changer.
- **IP supplémentaires à autoriser (ARCHIVÉ — serveur arrêté)** : trois IP étaient autorisées
  (`<IP de l'auteur>`, `<IP d'un testeur>` et `<IP d'un testeur>`, ces deux
  dernières ajoutées le 2026-09-14 pour des testeurs de confiance).
- ~~Incohérence `KEYCLOAK_ADMIN_CLIENT_SECRET` détectée le 2026-09-14~~ —
  **résolue le 2026-09-18** : la valeur des `.env` était celle réellement
  active côté Keycloak (confirmé via `keycloak-fix-roles`, qui s'authentifie
  avec succès avec cette valeur). Le fichier vault avait été régénéré après
  coup (rotation) sans être réappliqué sur le client déjà existant — logique,
  puisque ce secret n'est repris par Keycloak qu'à l'import initial du realm,
  pas à chaque redémarrage. Vault resynchronisé sur la valeur active en
  local. Vérifié en prod : `.env` et vault y étaient déjà cohérents, rien à
  changer côté serveur. Détail dans le journal de session ci-dessous
  (section 10).
- **Mot de passe root SSH (ARCHIVÉ — serveur arrêté)** : ~~toujours actif en plus de la clé. À changer
  ou désactiver (authentification par clé uniquement) une fois à l'aise
  avec l'accès par clé — voir SECRETS-TEMPORAIRE.md pour le mot de passe
  actuel~~
- **Comptes de démo** (`eleve.demo`/`admin.demo`, mots de passe committés
  en clair dans `realm-export.json`) : acceptables pour les tests internes
  actuels, mais **à neutraliser avant toute ouverture publique réelle** —
  voir `keycloak/README.md` pour les 3 options possibles (realm de prod
  séparé, suppression, désactivation).
- **Point mineur KaTeX (`/exercises`, `/chat`)** : les formules
  mathématiques très larges (rares — une équation avec une longue
  annotation textuelle en plus, dans un conteneur très étroit type petit
  téléphone en mode portrait) peuvent encore nécessiter un défilement
  horizontal si même la réduction de police automatique (jusqu'à un
  plancher de 12px, pour rester lisible) ne suffit pas à les faire tenir.
  Compromis jugé raisonnable, pas un bug à corriger dans l'immédiat — voir
  `frontend/src/lib/markdown.ts` (`fitKatexDisplaysToWidth`).
- **Serveur local** : `POSTGRES_PASSWORD`/`KEYCLOAK_ADMIN_PASSWORD` non
  définis dans le `.env` racine → valeurs par défaut faibles utilisées
  (`educi_admin_pwd`, `admin`/`admin`). Sans risque tant que c'est
  local-only et non exposé, mais ne jamais copier ce `.env` tel quel vers
  un serveur exposé.
- **Session Keycloak locale instable observée** : pendant les sessions de
  travail du 2026-09-05/06, le rafraîchissement de token Keycloak a
  échoué fréquemment en local (`invalid_grant: Token is not active`) sans
  cause identifiée avec certitude (possiblement lié à l'horloge de la
  VM/du conteneur, ou à une durée de vie de refresh token très courte
  côté realm). Contournement systématique : se déconnecter puis se
  reconnecter (`/api/auth/signout` puis re-login). N'a pas été observé en
  production.

---

## 8. Repères utiles dans le dépôt

- `docker-compose.yml` — stack de base (dev local), très commenté (chaque
  choix de sécurité y est expliqué).
- `docker-compose.prod.yml` — overrides de production uniquement.
- `keycloak/README.md` — vault, comptes de démo, SMTP, i18n des e-mails.
- `frontend/DESIGN_SYSTEM.md` — palette, rayons, typographie ; toute
  nouvelle page/composant doit réutiliser ces tokens.
- `.env.example` — modèle commenté du `.env` racine (sans valeurs réelles).
- `cahier-des-charges-admin.md` — spécification du panel `/admin`.

---

## 9. Journal de session — 2026-09-14

Session consacrée au test en conditions réelles de la fonctionnalité
photo/vision (chat + correction d'exercices), à l'ouverture de la
plateforme à des testeurs de confiance, et à un premier recensement des
secrets. Trois bugs bloquants trouvés et corrigés en production :

- **`/exercises` — champ de réponse manquant pour les exercices non-QCM** :
  le backend renvoie `"options": []` au lieu d'omettre le champ pour les
  types autres que QCM (contrairement à sa propre consigne de prompt) ;
  le frontend traitait `[]` comme "vrai" et n'affichait donc ni le champ
  de réponse libre ni les options. Corrigé côté frontend avec des
  vérifications explicites `.length > 0` / `.length === 0`
  (`frontend/src/app/exercises/page.tsx`). Le backend n'a pas été touché
  (fix frontend suffisant et plus sûr).
- **Feedback de correction affichant du LaTeX/Markdown brut** (`$x$`,
  `\times`, etc. non rendus) : le texte de correction (feedback, points
  positifs, erreurs, conseils) n'utilisait pas le même pipeline de rendu
  que les questions/réponses. Corrigé en appliquant `ReactMarkdown` +
  KaTeX (mêmes plugins : `remarkGfm`, `remarkMath`, `rehypeRaw`,
  `rehypeSanitize`, `rehypeKatex`) à ces champs, dans
  `frontend/src/app/exercises/page.tsx`. Vérifié visuellement en prod
  après redéploiement.
- **Inscription totalement cassée** : `/register` était une ancienne page
  statique "contacte ton établissement" (décision du 23/08, obsolète
  depuis que l'auto-inscription Keycloak a été activée) qui ne
  redirigeait jamais vers le vrai formulaire. Bug repéré via une vidéo
  WhatsApp d'un testeur externe. Corrigé en deux temps :
  1. Réécriture de `frontend/src/app/(auth)/register/page.tsx` pour
     rediriger vers l'écran d'inscription natif de Keycloak
     (`/protocol/openid-connect/registrations`, mêmes paramètres que le
     login OAuth).
  2. Ajout de `export const dynamic = "force-dynamic"` sur cette page :
     sans ça, Next.js la pré-rendait en statique au `build` Docker, où
     les variables d'environnement (injectées seulement au runtime par
     docker-compose) valaient `undefined`, cassant l'URL de redirection.
  Flux complet vérifié en prod : inscription → e-mail de vérification
  Brevo → retour sur l'app. Un lien "Créer un compte" a aussi été ajouté
  sur `/login` (`frontend/src/app/(auth)/login/page.tsx`).
  **Non vérifié à 100%** : la réception réelle de l'e-mail de
  vérification côté boîte mail du testeur (seul maillon non confirmé en
  conditions réelles à ce jour).

Autres actions :
- IP d'un second testeur de confiance autorisée sur le pare-feu
  (`<IP d'un testeur>`, voir section 7).
- Premier inventaire des secrets connus (dev local) rassemblé dans
  `Desktop\EduCI-Handoff\EduCI-secrets.csv`, prêt à importer dans un
  gestionnaire de mots de passe. Incohérence trouvée entre le
  `KEYCLOAK_ADMIN_CLIENT_SECRET` du `.env` et celui du vault (voir
  section 7) — à résoudre.
- **Reste à faire** : `SECRETS-TEMPORAIRE.md` introuvable (dossier
  `Desktop\EduCI-Handoff` vide à part le CSV ci-dessus — statut à
  clarifier : transféré puis supprimé comme prévu, ou perdu ?) ;
  contenu réel de `/opt/educi/.env` en production pas encore recensé
  (`cat /opt/educi/.env` sur le serveur) ; mots de passe des comptes
  tiers (GitHub, Groq, Brevo, Contabo, registrar) pas encore recensés.
---

## 10. Journal de session — 2026-09-17/18

Session partie d'un signalement « plus personne ne reçoit l'e-mail de
vérification » (Brevo suspecté), qui a fini par révéler un problème
d'infrastructure plus large que Brevo lui-même.

- **Cause réelle des e-mails manquants** : Keycloak (et Postgres, Qdrant)
  étaient simplement arrêtés — pas un souci Brevo. Les identifiants SMTP
  ont été testés indépendamment de Keycloak (connexion directe à
  `smtp-relay.brevo.com:587` avec le mot de passe du vault) et fonctionnent
  parfaitement.
- **Pourquoi ces trois-là restaient éteints** : `postgres`, `keycloak` et
  `qdrant` étaient les seuls services du `docker-compose.yml` sans
  `restart: unless-stopped` (tous les autres l'ont). Un incident côté
  machine (mise en veille, redémarrage de Docker Desktop/WSL2 — les logs
  Postgres s'arrêtent net sans message de fermeture propre, signe d'une
  coupure externe plutôt que d'un crash applicatif) les laissait donc down
  indéfiniment, sans se relever seuls, contrairement aux autres services.
  **Corrigé** : `restart: unless-stopped` ajouté aux trois, déployé en local
  et en prod (commit `fix(infra): ajoute restart unless-stopped a
  postgres/keycloak/qdrant`).
- **Incohérence `KEYCLOAK_ADMIN_CLIENT_SECRET`** résolue au passage — voir
  section 7 mise à jour.
- **Piège découvert en testant l'inscription** : `/register` servait encore
  l'ancienne page statique « contacte ton établissement », alors que le
  correctif du 2026-09-14 (redirection vers l'inscription Keycloak native)
  était bien présent dans le code (confirmé via `git log`). Cause : l'image
  Docker du frontend n'avait jamais été reconstruite depuis ce correctif —
  Next.js fige les routes statiques au `build`, donc un `docker compose up
  -d` sans `--build` continue de servir l'ancien comportement même si le
  code source a changé. Résolu par `docker compose up -d --build frontend`.
  **À retenir** : un correctif committé ne sert à rien tant que l'image
  n'est pas reconstruite — vérifier après tout changement de code frontend
  qu'un rebuild a bien eu lieu, en local comme en prod.
- **Flux d'inscription + vérification e-mail revérifié de bout en bout**
  après ces correctifs : inscription → écran Keycloak natif → e-mail Brevo
  reçu. Fonctionnel.
- **Note méthodologique** : une tentative de simuler un crash artificiel
  (`docker kill`, puis `kill -9 1` depuis l'intérieur du conteneur Keycloak)
  n'a pas permis de déclencher de redémarrage automatique — un arrêt
  provoqué explicitement via la CLI Docker (`docker kill`/`docker stop`)
  n'active pas la politique `unless-stopped`, contrairement à un vrai
  crash/OOM/coupure. Échec de test attendu, pas inquiétant — le vrai test
  sera le prochain incident réel.

---

## 11. Journal de session — 2026-09-20

Suite à la demande "testons le tout" : passage de test complet de
l'application (exercices QCM/question ouverte/Vrai-Faux, correction,
révélation de réponse, paramètres, panel `/admin` en entier avec le compte
`admin.demo`), en local puis en prod. Deux bugs UI trouvés et corrigés,
sans lien avec les incidents infra des sessions précédentes :

- **Tuiles de l'écran d'accueil `/chat` non fonctionnelles** : les 5
  cartes "Discussion / Exercices / Correction / Quiz / Révision" étaient
  de simples `<div>` sans `onClick` — un style `hover:` laissait croire
  qu'elles étaient cliquables, mais rien ne se passait (confirmé : pas de
  navigation, pas d'erreur console, absentes de l'arbre d'accessibilité
  interactif). Le menu "Nouvelle conversation" de la sidebar
  (`ChatSidebar.tsx`) faisait déjà exactement ce travail pour les 5 mêmes
  modes (`ConversationMode` : `CHAT`/`EXERCISE`/`CORRECTION`/`QUIZ`/
  `REVISION`) — repris directement dans `frontend/src/app/chat/page.tsx`,
  qui crée maintenant la conversation dans le bon mode au clic.
- **"Déconnexion" incomplète (session SSO Keycloak persistante)** :
  `signOut()` de next-auth ne supprime que le cookie de session NextAuth,
  jamais la session SSO côté Keycloak lui-même. Conséquence concrète :
  après un clic sur "Déconnexion", recliquer sur "Se connecter" (sans
  ressaisir aucun identifiant) reconnectait silencieusement au même
  compte — sur un poste partagé, ce n'est donc pas une vraie déconnexion.
  Corrigé par une nouvelle route `frontend/src/app/api/auth/
  keycloak-logout-url/route.ts`, qui construit l'URL de l'
  `end_session_endpoint` Keycloak à partir de l'`id_token` de la session
  (via `id_token_hint`, pour éviter l'écran de confirmation Keycloak) ;
  `ChatSidebar.tsx` y redirige le navigateur juste après le `signOut()`
  local. Vérifié de bout en bout (déconnexion puis reclic sur "Se
  connecter" → vrai formulaire Keycloak avec champs vides) en local ET en
  prod.
- Commit `e4754bd` (`fix(frontend): active les tuiles d'accueil du chat
  et corrige la deconnexion Keycloak incomplete`), déployé en prod via
  `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
  --build frontend`.
- **Note méthodologique** : lors du premier essai de déploiement local,
  l'utilisateur a recollé par erreur le log du build précédent au lieu
  d'un nouveau — repéré car la liste des routes générées par
  `next build` ne listait pas la nouvelle route API, et confirmé en
  interrogeant directement `/api/auth/keycloak-logout-url` (404/erreur
  NextAuth plutôt que la réponse attendue). À vérifier systématiquement
  après un rebuild annoncé : la liste des routes dans le log `next build`
  doit refléter les fichiers réellement ajoutés/modifiés.
- Reste de la passe de tests (exercices QCM/ouverts/Vrai-Faux, correction
  et révélation de réponse, `/settings`, dashboard admin, liste
  utilisateurs, consultation lecture-seule des conversations, gestion des
  leçons RAG) : tout fonctionne, rien d'autre à signaler. Un seul 502
  isolé sur `/api/exercises/generate`, non reproduit au réessai immédiat
  avec les mêmes paramètres (aléa ponctuel côté Groq, pas un bug).

---

## 12. Journal de session — 2026-09-20 (suite)

Deux sujets traités à la suite de la passe de tests du point 11 :

- **Bug prod : aucun email de vérification à l'inscription**. Signalé
  par l'utilisateur ("l'inscription ne fonctionne pas, il n'envoie pas
  d'email de confirmation") uniquement en prod (jamais reproduit en
  local). Diagnostic par élimination : le port SMTP sortant a été testé
  directement (`timeout 5 bash -c "echo > /dev/tcp/smtp-relay.brevo.com/
  587"` → OK) pour écarter un blocage réseau du VPS avant de creuser plus
  loin. Cause réelle trouvée dans les logs du conteneur Keycloak :
  `AccessDeniedException` sur `/opt/keycloak/vault/educi_smtppassword`.
  Les fichiers vault (`keycloak/vault/educi_smtppassword` et
  `educi_adminclientsecret`, tous deux gitignorés, présents uniquement
  sur le serveur) étaient en `600 root:root`, illisibles par le
  processus Keycloak qui tourne en non-root. Point important à retenir :
  contrairement à `adminclientsecret` (résolu une seule fois à l'import
  du realm, donc insensible à un problème de permission survenant après
  coup), `smtppassword` est relu en clair sur le disque à **chaque envoi
  d'email**, donc immédiatement impacté. Corrigé par
  `chmod 644 educi_smtppassword educi_adminclientsecret` (le second par
  précaution, pour un futur réimport de realm) puis
  `docker compose -f docker-compose.yml -f docker-compose.prod.yml
  restart keycloak`. Vérifié avec une inscription réelle
  (`<adresse e-mail d'un testeur>`) : email de vérification bien reçu.
- **Nouvelle fonctionnalité admin : suppression définitive d'un
  compte**. Suite au bug ci-dessus, plusieurs comptes de test s'étaient
  retrouvés orphelins (créés mais jamais vérifiés). Plutôt qu'un script
  ponctuel, ajout d'un bouton "supprimer" (icône poubelle) dans
  `/admin/users`, à côté du lien "Conversations" existant :
  - `frontend/src/app/api/admin/users/[userId]/route.ts` : nouvelle
    route `DELETE`, protégée par `requireAdmin`, qui appelle
    `keycloakAdminFetch(\`/users/\${userId}\`, { method: "DELETE" })`.
    Suppression **définitive côté Keycloak** (l'identité disparaît du
    realm, l'email/username redevient donc immédiatement disponible
    pour une nouvelle inscription) — volontairement limitée à
    l'identité, sans toucher aux conversations/messages applicatifs en
    base Postgres, pour rester simple et éviter une suppression en
    cascade plus large que demandé.
  - `frontend/src/app/admin/users/page.tsx` : bouton avec confirmation
    (`window.confirm` nommant l'utilisateur et son email) avant l'appel
    DELETE, retrait de la ligne de la liste et toast de succès/erreur au
    retour.
  - Déployé en prod (`docker compose ... up -d --build frontend`) puis
    utilisé pour nettoyer les comptes de test orphelins accumulés sur le
    serveur (comptes jamais vérifiés à cause du bug SMTP ci-dessus) ; il
    ne reste plus en prod que les deux comptes de démo (`Admin Demo`,
    `Élève Demo`).
  - **Point d'attention pour la prochaine session** : le clic sur la
    poubelle déclenche un `window.confirm()` natif du navigateur, qui
    bloque toute automatisation navigateur (Claude in Chrome) tant qu'il
    n'est pas résolu manuellement — normal et attendu, mais à savoir si
    ce bouton doit un jour être testé par automatisation plutôt qu'à la
    main.
- Cycle complet revérifié en prod après nettoyage : inscription → email
  de vérification reçu → connexion, tout fonctionne.

---

## 13. Journal de session — 2026-10-10/11

Deux chantiers locaux ont été avancés : fiabilité des exercices de maths et
création/actualisation des discussions.

- **Génération d'exercices** (`chat-service/src/index.js`,
  `chat-service/src/mathCheck.js`, `chat-service/src/curriculum.js`) :
  validation serveur plus stricte des plans et réponses, vérification
  symbolique de dérivées en un point, et audit des contextes concrets pour
  repérer certaines valeurs physiques négatives. Le mode `challenge` permet
  de garder un contexte impossible uniquement si l'élève doit explicitement
  en démontrer l'incohérence. Vérifié avec des calculs ciblés et des appels à
  l'API locale. Limite : l'audit de non-négativité échantillonne seulement le
  début du domaine et ne prouve pas la propriété sur tout le domaine.
- **Création de discussions** : capture utilisateur montrant « Erreur lors
  de la création ». Les logs locaux ont révélé des refus de JWT expirés par
  le gateway et des échecs de refresh Keycloak (`invalid_grant: Token is not
  active`). Le frontend met maintenant à jour la session avant de créer une
  discussion, évite de relayer un access token expiré/connu invalide, redirige
  vers une vraie reconnexion si le refresh échoue, et vérifie la session
  chaque minute.
- **Liste des discussions** : elle ne se rafraîchissait qu'au changement de
  route ou après rechargement. Un événement client déclenche maintenant son
  rafraîchissement après l'envoi d'un message, ce qui actualise le titre et
  le compteur sans recharger la page.
- **Vérifications locales** : `npx tsc --noEmit` et le build Docker du
  frontend passent. Une discussion créée, un message envoyé et la mise à jour
  immédiate de la liste ont été vérifiés en UI locale. Après attente au-delà
  des 15 minutes de durée du token, l'utilisateur a confirmé le renouvellement
  automatique. Le cas où Keycloak renvoie `invalid_grant` reste géré par une
  reconnexion, mais sa cause locale profonde n'est pas identifiée.
- **Déploiement** : ces changements ne sont vérifiés qu'en local et ne sont
  pas déployés en production (production archivée — serveur arrêté déc. 2026).

---

## 14. Redéployer plus tard (prérequis dans l'ordre)

Si le projet doit être remis en production un jour, voici les étapes
prérequises **dans l'ordre** avant tout `docker compose up` :

1. **Acheter le domaine** — pointer le DNS (A record) vers l'IP du nouveau serveur.
2. **Louer un serveur** — VPS Linux (ex. Contabo, Hetzner, DigitalOcean, Scaleway) avec Docker + Docker Compose installés, IP publique statique.
3. **Restaurer les secrets depuis Bitwarden** — importer/cloner le coffre Bitwarden contenant : `POSTGRES_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `GROQ_API_KEY`, `NEXTAUTH_SECRET`, `KEYCLOAK_ADMIN_CLIENT_SECRET`, mot de passe SMTP Brevo, clé SSH serveur. Créer `/opt/educi/.env` et `/opt/educi/keycloak/vault/*` sur le serveur avec ces valeurs.
4. **Déployer avec Caddy et HTTPS dès le départ** — utiliser `docker-compose.prod.yml` modifié pour inclure Caddy en reverse proxy (termination TLS, Let's Encrypt automatique, redirection HTTP→HTTPS). Ne jamais exposer les ports 3000/8080 directement sans Caddy devant.

L'ordre est important : le domaine doit exister pour que Caddy puisse obtenir un certificat Let's Encrypt valide au premier démarrage.

> **Procédure complète documentée dans `DEPLOY-CHECKLIST.md`** — suivre cette checklist
> étape par étape (DNS, bootstrap serveur, secrets, staging → prod, Brevo SPF/DKIM,
> HSTS progressif, realm prod séparé). Ne pas improviser.
