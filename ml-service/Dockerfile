# python:3.12-slim, épinglée par digest de l'index multi-arch : un build
# reproduit toujours la même image de base. Pour la mettre à jour :
#   docker buildx imagetools inspect python:3.12-slim   (ligne "Digest:")
FROM python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY rag ./rag
# Utilisateur non-root dédié : le code est copié en root (lecture seule pour
# lui) ; le service ne lit ni n'écrit aucun fichier local (fichiers ingérés
# traités en mémoire, données dans Qdrant).
RUN useradd --system --create-home --uid 10001 --shell /usr/sbin/nologin app
USER app
EXPOSE 8086
# Pas de curl ni de wget dans l'image slim : contrôle en Python (urllib).
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8086/health', timeout=4)"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8086"]
