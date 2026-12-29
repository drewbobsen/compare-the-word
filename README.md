[CompareTheWord](https://comparetheword.app)

# CompareTheWord

A modern, minimalist web application for side-by-side Bible translation comparison. 

Engineered for extreme performance and low resource consumption, the application utilizes a decoupled architecture capable of running comfortably on a 1GB memory footprint.

## Architecture

* **Frontend:** Next.js (App Router) styled with Tailwind CSS, utilizing Incremental Static Regeneration (ISR) and strict caching policies.
* **Backend API:** A highly concurrent Rust backend using the Axum framework and `sqlx`.
* **Caching Layer: (WIP)** In-memory caching via the `moka` crate, keeping database queries to near-zero for frequently requested verses.
* **Database:** PostgreSQL 15, seeded via static SQL mounting.
* **Proxy:** Nginx, handling routing and SSL via Docker networking.

## Deployment Strategy

This project utilizes a Continuous Integration/Continuous Deployment (CI/CD) pipeline via GitHub Actions. 

1. Code pushed to the `releases` branch triggers parallel builds of the Next.js and Rust environments.
2. Optimized Docker images are pushed to the GitHub Container Registry (`ghcr.io`).
3. The production server pulls the lightweight pre-built images, ensuring zero compilation overhead or memory spikes on the host machine.

## Development vs. Production

Both environments run the same `docker-compose.yml`; which extra file Compose merges decides how everything behaves. There is no separate dev configuration to maintain — just two different commands:

| | Development | Production |
|---|---|---|
| Command | `docker compose up -d` | `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` |
| Images | Built locally from source | Pre-built images pulled from `ghcr.io` (built by CI on push to `releases`) |
| Code | Source bind-mounted into the container with hot reload: `cargo watch -x run` (API), `npm run dev` (frontend) | Compiled inside the images: optimized release binary, standalone Next.js server via `node server.js` |
| Exposure | Plain HTTP, loopback only: frontend `127.0.0.1:3000`, API `127.0.0.1:8080`, database `127.0.0.1:5432` | Public ports 80/443 via nginx-proxy with automatic TLS from acme-companion |
| Extra services | None | `socket-proxy` (gates Docker API access), nginx-proxy, acme-companion |
| Restart policy | None | `restart: always` |

The two Compose details that drive this:

* With no `-f` flags, Compose auto-merges `docker-compose.override.yml` on top of `docker-compose.yml`. That override is what makes development convenient: it builds the dev Dockerfile stages (`builder` for the API, `base` for the frontend), mounts `./api` and `./frontend` as volumes for hot reload, and publishes ports bound to `127.0.0.1` so other machines on your network can't reach your dev database, API or frontend.
* Passing `-f docker-compose.yml -f docker-compose.prod.yml` explicitly **disables** that auto-merge. The prod file replaces the local builds with GHCR images, adds restart policies, and swaps the published ports for nginx-proxy on 80/443.

> **Warning:** never run plain `docker compose up` on the production server. The override file auto-merges and recreates the live containers as development containers — hot-reload mounts, no restart policy — taking [comparetheword.app](https://comparetheword.app) down. On the server, always use the two-file `-f` commands in the sections below.

## Running in Development

**1. Get the code:**
```bash
git clone https://github.com/drewbobsen/compare-the-word.git
cd compare-the-word
```

**2. Add the database seed:**
The same `seed.sql` production uses; it isn't committed, so download it into `./data/`:
```bash
mkdir -p data
curl -o data/seed.sql https://github.com/drewbobsen/cpw-db-seeder/releases/download/v1.0.1/seed.sql
```

**3. Create `.env`:**
Copy the variables from step 3 under Running in Production, minus `DOCKER_GID` — that variable is only read by the prod file.

**4. Start the stack:**
```bash
docker compose up -d
```
No `-f` flags: Compose auto-merges `docker-compose.override.yml`, which builds the dev Dockerfile stages (`builder` for the API, `base` for the frontend) and runs the mounted source with hot reload. The first boot builds both images and seeds the database, which takes a few minutes — follow it with:
```bash
docker compose logs -f db api
```

> **Troubleshooting:** if the API container fails with `exec: "cargo": executable file not found in $PATH`, the images on this machine were built earlier at the production stages (Compose reuses existing images instead of rebuilding). Rebuild them at the dev targets with `docker compose build`, then start the stack again. If the frontend then exits with `next: not found`, its anonymous `node_modules` volume also dates from the old image — recreate it with `docker compose up -d --renew-anon-volumes`. Finally, a `.env` without `API_DB_PASSWORD` makes the database init abort at `zz-api-readonly-role.sh` right after seeding: the seed itself is complete, so start the container again (initialization is skipped on an existing data directory) and run the search index by hand as described in [Adding Search to an Existing Database](#adding-search-to-an-existing-database) — or add `API_DB_PASSWORD` and re-seed to let init finish on its own.

**5. Verify:**
* Frontend: http://127.0.0.1:3000
* API health check: `curl http://127.0.0.1:8080/api/health` → `ok`
* Translations through the Next.js rewrite: `curl http://127.0.0.1:3000/api/translations`
* Postgres: `127.0.0.1:5432`

`docker compose down` stops the containers but keeps the database (it lives in `./data/pgdata`).

To open the dev site from a phone on the same network, start the stack with:
```bash
FRONTEND_HOST=0.0.0.0 ALLOWED_DEV_ORIGINS=<this machine's LAN IP> docker compose up -d
```
Only the frontend is exposed this way; the API and database stay on `127.0.0.1`.

## Running in Production

**1. Prepare the server:**
Install Docker and the Docker Compose plugin, then clone the repository:
```bash
git clone https://github.com/drewbobsen/compare-the-word.git
cd compare-the-word
```

**2. Add the database seed:**
`seed.sql` is generated by the `cpw-db-seeder` repository and isn't committed; download it into `./data/`:
```bash
mkdir -p data
curl -o data/seed.sql https://github.com/drewbobsen/cpw-db-seeder/releases/download/v1.0.1/seed.sql
```

**3. Create `.env`** in the project root. Docker Compose reads it, but each container only receives the variables it needs (see `docker-compose.yml`), so the frontend never sees database credentials:

```bash
POSTGRES_USER=bible_api             # database superuser (setup only)
POSTGRES_PASSWORD=<strong password>
POSTGRES_DB=comparetheword
API_DB_PASSWORD=<another strong password>
# The API connects as the read-only role created by db/init/zz-api-readonly-role.sh,
# never as the superuser. URL-encode the password if it contains characters like @ : / ? #
DATABASE_URL=postgres://bible_reader:<API_DB_PASSWORD>@db:5432/<POSTGRES_DB>
# Production only: the docker group's ID on the server, so the socket proxy can
# reach the Docker socket. Get it with: getent group docker | cut -d: -f3
DOCKER_GID=<number>
```

In production, nginx-proxy and acme-companion don't mount the Docker socket. They go through `socket-proxy` (wollomatic/socket-proxy), which only allows the Docker API calls listed in their `socket-proxy.allow.*` labels in `docker-compose.prod.yml`: read-only for nginx-proxy, plus exec into `bible_nginx` (to reload it after certificate renewals) for acme-companion. Blocked calls appear in `docker logs bible_socket_proxy` as `blocked request`.

**4. Authenticate with GHCR:**
```bash
docker login ghcr.io -u <your-github-username>
```

**5. Boot the Database:**
Start the database first and allow it to complete its startup. It will use the seed.sql file to fill the database, then create the API's read-only `bible_reader` role.
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d db
```

**6. Boot the Application:**
Once the database is up and running, start the frontend, API and Reverse Proxy. This brings up `socket-proxy`, the API, the frontend, nginx-proxy and acme-companion. acme-companion requests the Let's Encrypt certificate; until it's issued, nginx-proxy serves plain HTTP on port 80.
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

**7. Verify:**
* https://comparetheword.app loads chapters and search
* `docker compose -f docker-compose.yml -f docker-compose.prod.yml ps` shows every container running
* `docker logs bible_api` shows no permission errors

## Updating the Application
To deploy new code without downtime:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml pull

docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

## Rolling Back
Every release pushes its images tagged with the commit SHA as well as `latest`; each [GitHub release](https://github.com/drewbobsen/compare-the-word/releases) lists its tag. To run an earlier release, set it in `.env`:
```bash
IMAGE_TAG=<commit SHA from the release notes>
```
then run the two update commands above. Remove the line (or set it to `latest`) to go back to the newest release. The API and frontend always use the same tag, since they're built together.

## Switching an Existing Database to the Read-Only API Role
Database init scripts only run on a brand-new database. If yours was created before `zz-api-readonly-role.sh` existed, create the role by hand (the script is safe to run more than once):

1. Add `API_DB_PASSWORD=<strong password>` to `.env`, but **leave `DATABASE_URL` unchanged for now**.
2. Recreate the database container so it picks up the new variable and script (the data is kept):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d db
   docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db bash /docker-entrypoint-initdb.d/zz-api-readonly-role.sh
   ```
3. Change `DATABASE_URL` in `.env` to `postgres://bible_reader:<API_DB_PASSWORD>@db:5432/<POSTGRES_DB>` (your database name, from `POSTGRES_DB`) and restart the API:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d api
   ```
4. Check that the site still loads chapters and search, and that `docker logs bible_api` shows no permission errors.

## Adding Search to an Existing Database
Search needs the `search_vector` column and index from `db/init/zz-search-index.sql`. Fresh databases get them automatically; on an existing one, run it by hand (safe to run more than once). It blocks chapter pages for up to a few minutes on ~1M verses, so pick a quiet time:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d db
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/zz-search-index.sql'
```
(`up -d db` is only needed the first time, so the container picks up the newly mounted script.)

