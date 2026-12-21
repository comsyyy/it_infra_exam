#!/bin/sh
set -eu

STATIC_ROOT="${DJANGO_STATIC_ROOT:-/app/staticfiles}"
MEDIA_ROOT="${DJANGO_MEDIA_ROOT:-/app/media}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$STATIC_ROOT" "$MEDIA_ROOT"
  chown -R appuser:appuser "$STATIC_ROOT" "$MEDIA_ROOT"
  exec gosu appuser "$0" "$@"
fi

echo "Waiting for PostgreSQL at ${POSTGRES_HOST:-db}:${POSTGRES_PORT:-5432}..."
python - <<'PY'
import os
import sys
import time

import psycopg

host = os.environ.get("POSTGRES_HOST", "db")
port = os.environ.get("POSTGRES_PORT", "5432")
dbname = os.environ["POSTGRES_DB"]
user = os.environ["POSTGRES_USER"]
password = os.environ["POSTGRES_PASSWORD"]

deadline = time.time() + 60
last_error = None
while time.time() < deadline:
    try:
        with psycopg.connect(
            host=host,
            port=port,
            dbname=dbname,
            user=user,
            password=password,
            connect_timeout=3,
        ) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        print("PostgreSQL is ready.")
        sys.exit(0)
    except Exception as exc:  # noqa: BLE001 - retry until the deadline
        last_error = exc
        time.sleep(2)

print(f"PostgreSQL did not become ready: {last_error}", file=sys.stderr)
sys.exit(1)
PY

echo "Applying database migrations..."
python manage.py migrate --noinput

echo "Collecting static files..."
python manage.py collectstatic --noinput

if [ -n "${DJANGO_SUPERUSER_USERNAME:-}" ] && [ -n "${DJANGO_SUPERUSER_PASSWORD:-}" ]; then
  echo "Ensuring Django superuser exists..."
  python manage.py createsuperuser --noinput || true
fi

echo "Starting Gunicorn on 0.0.0.0:8000..."
exec gunicorn config.wsgi:application \
  --bind 0.0.0.0:8000 \
  --workers "${GUNICORN_WORKERS:-3}" \
  --timeout 60 \
  --access-logfile - \
  --error-logfile -
