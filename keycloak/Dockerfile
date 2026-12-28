# Keycloak avec le provider bcrypt (leroyguillaume/keycloak-bcrypt) ajouté,
# nécessaire pour importer directement les mots de passe bcryptjs existants
# (coût 12) sans forcer un reset au premier login.
#
# Le jar est copié localement (keycloak/keycloak-bcrypt-1.6.0.jar) plutôt que
# téléchargé à la volée, pour ne pas dépendre du lien GitHub à chaque build.
#
# Une seule image pour le dev et la prod : les options de BUILD sont fixées
# ici, et "start --optimized" démarre sans reconstruire la configuration.
# Keycloak 26 refuse de démarrer si une option de build passée au démarrage
# diffère de celles-ci. Après un changement :
#   docker compose build keycloak
#   --db=postgres         base de données ;
#   --vault=file          secrets lus dans keycloak/vault (mot de passe SMTP,
#                         secret d'educi-admin-service) et référencés par
#                         ${vault.xxx} dans le realm, jamais en clair dans git ;
#   --health-enabled=true /health/ready et /health/live, sur le port de
#                         management 9000 (jamais publié ni relayé).
FROM quay.io/keycloak/keycloak:26.8.4@sha256:d6fa62cdbf02f731d58ecc23d26dc90d3696a7bd839d6452189ad19b454bb165 AS base

FROM base AS builder
COPY keycloak-bcrypt-1.6.0.jar /opt/keycloak/providers/keycloak-bcrypt-1.6.0.jar
RUN /opt/keycloak/bin/kc.sh build --db=postgres --vault=file --health-enabled=true

FROM base
COPY --from=builder /opt/keycloak/ /opt/keycloak/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
