# Nécessite `output: "standalone"` dans next.config.ts pour que cette
# image reste légère.
#
# node:24-alpine (Node 24 LTS), épinglée par digest de l'index multi-arch :
# un build reproduit toujours la même image de base. Pour la mettre à jour
# (les trois étapes utilisent la même) :
#   docker buildx imagetools inspect node:24-alpine   (ligne "Digest:")

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS run
WORKDIR /app
ENV NODE_ENV=production
# Sans cela, le serveur standalone de Next écoute sur $HOSTNAME, que Docker
# fixe à l'id du conteneur : il n'écoute alors que sur l'IP du conteneur et
# pas sur 127.0.0.1 (le HEALTHCHECK ci-dessous échouerait).
ENV HOSTNAME=0.0.0.0
# .next appartient à "node" : Next y écrit son cache (optimisation
# d'images, ISR) à l'exécution. Le reste est en lecture seule.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Utilisateur non-root "node" (uid 1000, fourni par l'image).
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1
CMD ["node", "server.js"]
