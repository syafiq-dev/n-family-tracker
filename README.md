# Family

Shared calendar (Baby / Family / Friends) + daily checklist + one-time tasks for two people.
Vite + React website, a small Hono API, and SQLite (libSQL). Same code runs on a Pi (Docker) or on Vercel.

## Run on the Pi (Docker)

```sh
cp .env.example .env        # set FAMILY_PASSWORD and FAMILY_NAMES
docker compose up -d --build
```

Open http://<pi>:8090. Data lives in `/mnt/dietpi_userdata/family/family.db`.
Update after changing code: `docker compose up -d --build` again.

Without Compose:

```sh
docker build -t family .
docker run -d --name family --restart unless-stopped -p 8090:8090 \
  --env-file .env -v /mnt/dietpi_userdata/family:/data --memory 200m family
```

Note: `.env` is read when the container is created, so after changing it run
`docker compose up -d` (or `docker rm -f family` + the `docker run` again), not `docker restart`.

Backup: copy `/mnt/dietpi_userdata/family/family.db` somewhere off the Pi.

## Run on Vercel

1. Create a free Turso database: `turso db create family`, then
   `turso db show family --url` and `turso db tokens create family`.
2. Import the repo in Vercel (framework: Vite). Add env vars:
   `FAMILY_PASSWORD`, `FAMILY_NAMES`, `SESSION_SECRET`, `DATABASE_URL` (libsql://...), `DATABASE_AUTH_TOKEN`.
3. Deploy. Tables are created on first request.

## Claude Code connector (Work board)

Set `WORK_API_TOKEN` (and `WORK_API_OWNER`) in `.env`, restart, then on your computer:

```sh
claude mcp add --transport http family-work http://<pi-address>:8090/api/mcp --header "Authorization: Bearer <WORK_API_TOKEN>"
```

Claude can then list, create, move, edit and delete cards on that one person's board. Nothing else is reachable with the token.

## Develop

```sh
npm install
npm run dev                          # API on :8090 + website on :5173, password "test"
npm test                             # API self-test
```
