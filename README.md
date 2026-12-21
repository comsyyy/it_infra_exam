# Digital Storemesh — IT Infrastructure Qualification Stack

Production-oriented multi-container environment for **Digital Storemesh Co., Ltd.** (qualification test v1.3).

The stack runs four services with Docker Compose:

| Service | Image / runtime | Role |
| --- | --- | --- |
| `nginx` | `nginx:1.27-alpine` | Public reverse proxy on host port 80 |
| `frontend` | React.js (Vite build, served on port 3000) | Browser UI that verifies the live stack |
| `backend` | Django 4.2 + Gunicorn on port 8000 | API, admin, health check |
| `db` | `postgres:15.2-alpine` | Private PostgreSQL database |

Only Nginx is published to the host. PostgreSQL has no host ports and is attached exclusively to the internal `backend_net` network.

## Architecture

![System architecture](docs/architecture.png)

High-resolution diagram files: [`docs/architecture.png`](docs/architecture.png) and [`docs/architecture.svg`](docs/architecture.svg).

```mermaid
flowchart LR
  Users["Users / Browsers"]
  Ext["External APIs / services"]

  subgraph Host["Docker host"]
    Nginx["Nginx 1.27<br/>published :80"]

    subgraph Edge["frontend_net — public edge"]
      React["React.js<br/>:3000"]
      Django["Django 4.2 + Gunicorn<br/>:8000"]
    end

    subgraph Private["backend_net — internal: true"]
      Postgres["PostgreSQL 15.2<br/>no host ports"]
    end

    StaticVol[("static_volume")]
    MediaVol[("media_volume")]
    PgVol[("postgres_data")]
  end

  Users -->|"HTTP :80"| Nginx
  Nginx -->|"/"| React
  Nginx -->|"/api/ and /admin/"| Django
  Nginx -->|"/static/"| StaticVol
  Nginx -->|"/media/"| MediaVol
  React -->|"fetch /api/health/"| Nginx
  Django -->|"SQL"| Postgres
  Django -->|"collectstatic"| StaticVol
  Django -->|"uploads"| MediaVol
  Postgres --- PgVol
  Django -.->|"optional outbound"| Ext
```

### Request and data flow

1. A browser hits **Nginx** on port 80, the only published port.
2. `/` is proxied to the **React** container on port 3000, including WebSocket upgrade headers.
3. The React status page calls `/api/health/` on the same origin. Nginx forwards `/api/` and `/admin/` to **Django/Gunicorn** on port 8000 with `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
4. Django verifies live PostgreSQL connectivity on `backend_net` and returns JSON.
5. `/static/` and `/media/` are served by Nginx from shared named volumes that Django writes during `collectstatic` and media uploads.
6. `/health` is answered by Nginx itself with `200 OK` for edge probes.
7. Django may call external APIs from `frontend_net`. PostgreSQL never leaves `backend_net`.

### Networks

- **`frontend_net`**: public edge bridge. Members: `nginx`, `frontend`, `backend`.
- **`backend_net`**: private bridge with `internal: true`. Members: `backend`, `db`. The database cannot reach the public internet and is not reachable from the host.

### Volumes

- **`postgres_data`**: PostgreSQL data directory.
- **`static_volume`**: Django `STATIC_ROOT`, mounted read-only into Nginx.
- **`media_volume`**: Django `MEDIA_ROOT`, mounted read-only into Nginx.

## Project structure

```text
.
├── docker-compose.yml
├── .env.example
├── .gitignore
├── README.md
├── docs/
│   └── architecture.svg
├── nginx/
│   └── nginx.conf
├── backend/
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── requirements.txt
│   ├── manage.py
│   ├── config/          # Django project (settings from environment)
│   └── health/          # /api/health/ checks live PostgreSQL
└── frontend/
    ├── Dockerfile
    ├── nginx.conf       # Internal static server on port 3000
    ├── package.json
    └── src/             # Status UI
```

## Prerequisites

- Docker Engine 24+ with the Compose plugin (`docker compose`)
- Git
- Ports: host port `80` free, or set `NGINX_HTTP_PORT` in `.env`

## Run the stack

### 1. Clone

```bash
git clone https://github.com/comsyyy/it_infra_exam.git
cd it_infra_exam
```

If you are reviewing a pull request branch, check that branch out after cloning.

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and replace every `change-me-*` placeholder:

- `POSTGRES_PASSWORD`
- `DJANGO_SECRET_KEY`

Optional: set `DJANGO_SUPERUSER_USERNAME`, `DJANGO_SUPERUSER_EMAIL`, and `DJANGO_SUPERUSER_PASSWORD` to bootstrap a Django admin user on first start.

Never commit `.env`. It is listed in `.gitignore`.

### 3. Build and start

```bash
docker compose up -d --build
```

Compose waits for PostgreSQL `pg_isready` before starting Django (`depends_on: condition: service_healthy`). The backend entrypoint then runs `migrate --noinput` and `collectstatic --noinput` before Gunicorn.

### 4. Verify endpoints

```bash
# Nginx edge probe
curl -i http://localhost/health

# Full application health: Nginx → Django → PostgreSQL
curl -i http://localhost/api/health/

# Django admin login page
curl -I http://localhost/admin/

# React UI
curl -I http://localhost/
```

Expected results:

- `GET /health` → `200` with body `OK`
- `GET /api/health/` → `200` JSON similar to `{"status":"ok","service":"django","database":"connected"}`
- `GET /admin/` → `302` to the admin login page (or `200` for the login form)
- `GET /` → `200` HTML from React

Open [http://localhost/](http://localhost/) in a browser. The status page should show React, Nginx, Django, and PostgreSQL as healthy.

If you changed `NGINX_HTTP_PORT`, replace `localhost` with `localhost:<port>`.

### 5. View logs

```bash
docker compose ps
docker compose logs -f
docker compose logs -f nginx backend db frontend
```

### 6. Stop and clean up

```bash
# Stop containers, keep named volumes
docker compose down

# Stop containers and delete named volumes (database, static, media)
docker compose down -v
```

## Best practices applied

### Docker

- Multi-stage images for Django (`python:3.11-slim`) and React (`node:20-alpine` → `nginx:1.27-alpine`)
- Layer-cached dependency installs (`requirements.txt`, `package-lock.json`)
- Non-root Django process (`appuser`) after an entrypoint that fixes volume permissions
- `PYTHONDONTWRITEBYTECODE=1` and `PYTHONUNBUFFERED=1`
- Named volumes for durable state
- Health checks and `restart: unless-stopped`
- Read-only mounts for Nginx configuration and shared static/media content
- Secrets supplied through `.env`, never baked into images or committed files

### Nginx

- Single public entrypoint and upstreams for `backend:8000` and `frontend:3000`
- Path-based routing for the SPA, API, admin, static files, media, and `/health`
- Proxy headers for client IP and original scheme
- WebSocket upgrade headers on `/`
- Gzip compression, `server_tokens off`, `client_max_body_size 20M`
- Cache headers on `/static/` and `/media/`
- Security headers: `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`

### Security

- PostgreSQL isolated on an internal network with no published ports
- Django `DEBUG` off by default; `SECRET_KEY`, database credentials, and allowed hosts come from the environment
- CSRF trusted origins configured for the local edge
- Health endpoint reports connectivity without leaking credentials or exception details

### Scalability

- Stateless Nginx, React, and Django containers can be scaled independently behind the proxy
- Gunicorn worker count is configurable through `GUNICORN_WORKERS`
- Persistent volumes keep database and uploaded files intact across container replacement
- Health checks allow Compose and future orchestrators to restart unhealthy services

## Configuration reference

All runtime settings live in `.env`. See [`.env.example`](.env.example) for the full list and placeholder defaults.

Useful Compose commands:

```bash
docker compose config
docker compose up -d --build
docker compose ps
docker compose down
```
