#!/usr/bin/env bash
set -euo pipefail

SRC_TAR=$1
WEB_TAR=$2
DOMAIN=$3
BASE=/opt/collab
ENV_FILE=$BASE/.env

mkdir -p "$BASE"
umask 077
touch "$ENV_FILE"

read_env() {
  grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- || true
}

set_env() {
  if grep -q "^$1=" "$ENV_FILE"; then
    sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"
  else
    echo "$1=$2" >> "$ENV_FILE"
  fi
}

default_env() {
  grep -q "^$1=" "$ENV_FILE" || echo "$1=$2" >> "$ENV_FILE"
}

command -v gcloud >/dev/null || { echo "gcloud is not installed on this machine" >&2; exit 1; }

secret() {
  local var=$1 name=$2 bytes=$3 value errors
  errors=$(mktemp)
  if ! value=$(gcloud secrets versions access latest --secret="collab-$name" --quiet 2>"$errors"); then
    if ! grep -q "NOT_FOUND" "$errors"; then
      cat "$errors" >&2
      rm -f "$errors"
      exit 1
    fi
    value=""
  fi
  rm -f "$errors"
  if [ -z "$value" ]; then
    value=$(read_env "$var")
    [ -n "$value" ] || value=$(openssl rand -hex "$bytes")
    printf '%s' "$value" | gcloud secrets versions add "collab-$name" --data-file=- >/dev/null
    echo "stored collab-$name in Secret Manager"
  fi
  set_env "$var" "$value"
}

secret JWT_ACCESS_SECRET jwt-access-secret 48
secret JWT_REFRESH_SECRET jwt-refresh-secret 48
secret POSTGRES_PASSWORD postgres-password 24
secret RUN_ACCESS_CODE run-access-code 12

set_env DATABASE_URL "postgresql://collab:$(read_env POSTGRES_PASSWORD)@postgres:5432/collab?schema=public"
set_env SITE_DOMAIN "$DOMAIN"
set_env CORS_ORIGIN "https://$DOMAIN"
default_env RATE_LIMIT_PER_MINUTE 600
default_env RATE_LIMIT_AUTH_PER_MINUTE 20
default_env TRUST_PROXY true

project=$(curl -fsS -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/project/project-id)
set_env BACKUP_BUCKET "$project-collab-backups"

rm -rf "$BASE/src.new"
mkdir -p "$BASE/src.new/infra/gcp/web"
tar -xzf "$SRC_TAR" -C "$BASE/src.new"
tar -xzf "$WEB_TAR" -C "$BASE/src.new/infra/gcp/web"
cp "$ENV_FILE" "$BASE/src.new/infra/gcp/.env"
rm -rf "$BASE/src.old"
[ -d "$BASE/src" ] && mv "$BASE/src" "$BASE/src.old"
mv "$BASE/src.new" "$BASE/src"
rm -f "$SRC_TAR" "$WEB_TAR"

cd "$BASE/src"
compose() { docker compose -f infra/gcp/docker-compose.yml "$@"; }
compose build
compose up -d postgres redis
compose run --rm migrate
compose up -d --remove-orphans
compose up -d --no-deps --force-recreate caddy backup
docker image prune -f >/dev/null
compose ps
