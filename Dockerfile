# syntax=docker/dockerfile:1
#
# Self-contained image for the Resume Tailor app.
#   Stage 1 builds the React/Vite frontend.
#   Stage 2 is the Python runtime, bundling FULL TeX Live (every LaTeX package)
#   so PDF compilation works out of the box on any host with Docker.
#
# The backend serves the built frontend, so this is a single container on :8000.

# ── Stage 1: build the frontend ───────────────────────────────────────────────
FROM node:20-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build          # -> /build/dist

# ── Stage 2: runtime (Python + full TeX Live) ─────────────────────────────────
FROM python:3.13-slim AS runtime

# Full TeX Live = all LaTeX packages, plus latexmk (the renderer the app calls).
# This is a large layer; it makes compilation immune to missing-package errors.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        texlive-full \
        latexmk \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend

RUN mkdir -p /app/data

# Install Python deps first so the layer caches across code changes.
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# App code + the built frontend, laid out to match backend/app/config.py:
#   BACKEND_DIR  = /app/backend
#   PROJECT_ROOT = /app
#   DATA_DIR     = /app/data            (Docker volume — see docker-compose.yml)
#   FRONTEND     = /app/frontend/dist
COPY backend/ /app/backend/
COPY --from=frontend /build/dist /app/frontend/dist

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

EXPOSE 8000

# Simple health check against the API.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health').status==200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
