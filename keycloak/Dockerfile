# Keycloak avec le provider bcrypt (leroyguillaume/keycloak-bcrypt) ajouté,
# nécessaire pour importer directement les mots de passe bcryptjs existants
# (coût 12) sans forcer un reset au premier login.
#
# Version 1.6.0 utilisée spécifiquement (pas la dernière 1.7.0) car cette
# dernière est compilée avec JDK 21, incompatible avec l'image Keycloak 24.0
# qui tourne sur Java 17. La 1.6.0 est explicitement listée par le mainteneur
# comme compatible Keycloak 22 / Java 17.
#
# Le jar est copié localement (voir keycloak/keycloak-bcrypt-1.6.0.jar) plutôt
# que téléchargé à la volée, pour ne pas dépendre de la disponibilité du lien
# GitHub à chaque build. Alternative :
#   ADD https://github.com/leroyguillaume/keycloak-bcrypt/releases/download/v1.6.0/keycloak-bcrypt-1.6.0.jar /opt/keycloak/providers/keycloak-bcrypt-1.6.0.jar
# --vault=file : active le provider de vault "files-plaintext", pour que le
# mot de passe SMTP (config e-mail du realm, voir docker-compose.yml et
# keycloak/README.md) soit référencé via ${vault.smtppassword} dans la
# config du realm plutôt que stocké en clair dedans — realm-export.json est
# suivi par git, un mot de passe SMTP en clair dedans serait committé de la
# même façon que les comptes de démo (voir audit sécurité).
#
# Deux cibles : "dev" (docker-compose.yml) et "prod" (docker-compose.prod.yml,
# aussi la cible par défaut).
FROM quay.io/keycloak/keycloak:24.0 AS base
COPY keycloak-bcrypt-1.6.0.jar /opt/keycloak/providers/keycloak-bcrypt-1.6.0.jar
WORKDIR /opt/keycloak

# --- dev ---
# Toutes les options de build du dev sont fixées ici, une seule fois :
# "start --optimized" démarre alors sans reconstruire la configuration (ce que
# "start-dev" refait à chaque démarrage). --cache=local : une seule instance,
# comme avec "start-dev".
# Après un changement d'option de build ou de provider :
#   docker compose build keycloak
FROM base AS dev
RUN /opt/keycloak/bin/kc.sh build --db=postgres --cache=local --vault=file --health-enabled=true
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]

# --- prod ---
FROM base AS builder
# --health-enabled=true : endpoints /health/ready et /health/live, sur le
# port 8080 en Keycloak 24 (healthcheck de docker-compose.yml). Option de
# build : la fixer ici évite que "start" (prod) reconstruise la configuration
# à chaque démarrage parce que KC_HEALTH_ENABLED diffère de l'image.
RUN /opt/keycloak/bin/kc.sh build --vault=file --health-enabled=true
FROM quay.io/keycloak/keycloak:24.0 AS prod
COPY --from=builder /opt/keycloak/ /opt/keycloak/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]