# node:24-alpine (Node 24 LTS), épinglée par digest de l'index multi-arch :
# un build reproduit toujours la même image de base. Pour la mettre à jour :
#   docker buildx imagetools inspect node:24-alpine   (ligne "Digest:")
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
# Fichiers copiés en root (lecture seule pour node) ; le process tourne en
# utilisateur non-root "node" (uid 1000, fourni par l'image).
USER node
EXPOSE 8082
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8082/health || exit 1
CMD ["npm", "start"]
