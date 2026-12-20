# OnBoardme - 42 Transcendence

OnBoardme is a lightweight internal knowledge and onboarding platform built for the 42 Transcendence project. It provides a centralized space to publish technical documentation, find information quickly, discuss topics with teammates, and manage a living knowledge base.

## Project Overview

Documentation is often scattered across chats and documents, and new team members frequently ask the same setup questions. OnBoardme solves this by providing:
* Centralized, searchable technical articles.
* Real-time discussions and live article comments.
* User profiles, friends, and online presence tracking.
* An easy-to-deploy, fully containerized architecture.

## Technical Stack

OnBoardme is built with a modern, API-first architecture:

* **Frontend:** React + CSS Framework
* **Backend:** ASP.NET Core Web API
* **Real-time:** ASP.NET Core SignalR
* **Database:** PostgreSQL
* **ORM:** Entity Framework (EF) Core
* **Infrastructure:** Docker Compose, Nginx (Reverse Proxy & HTTPS)
* **API Documentation:** Swagger / OpenAPI (Swashbuckle)

## Module Scope (16 Points)

The project targets the following core modules from the 42 Transcendence v21.2 specification:

### Major Modules (2 points each)
1. **Web Framework:** React frontend + ASP.NET Core Web API backend.
2. **Real-time Features:** SignalR for chat, live comments, online presence, and notifications.
3. **User Interaction:** Basic chat, user profiles, and friend management (add/remove/list).
4. **Public API:** A documented REST API (`/api/public/v1`) with API key auth, per-key rate limiting, Swagger docs, and 5+ endpoints.
5. **User Management:** Secure email/password authentication, profile updates, avatars, and online status.

### Minor Modules (1 point each)
6. **ORM:** Entity Framework Core interacting with PostgreSQL.
7. **Notifications:** Comprehensive real-time system for create/update/delete and user events.
8. **Advanced Search:** Keyword search with category/tag filters, sorting, and pagination via EF Core.
9. **File Management:** Secure avatar and article attachment uploads with validation and preview.
10. **Data Export/Import:** JSON/CSV bulk export and validated import capabilities.
11. **Health & Status:** ASP.NET Core health checks, automated PostgreSQL backups, and documented disaster recovery.

## Backend database

The API uses PostgreSQL through EF Core. Set `ConnectionStrings__DefaultConnection` for a local API run, or let Docker Compose build it from the `POSTGRES_*` variables in `.env`. The API applies pending migrations before accepting traffic. To apply them explicitly from the repository root:

```sh
dotnet ef database update --project backend/src/OnBoardMe.Infrastructure --startup-project backend/src/OnBoardMe.Api
```

For a local Compose start, copy `.env.example` to `.env`, supply `POSTGRES_PASSWORD` and `JWT_SECRET_KEY`, and run `docker compose up --build -d`. Open [https://localhost](https://localhost). Nginx serves the app, API, Swagger, and SignalR over TLS on port `443`. The frontend, API, and database communicate over the private Docker network.

On first startup, Nginx generates a self-signed certificate for `localhost`, `127.0.0.1`, and `::1`. Compose keeps it and its private key in the `proxy_tls` volume across restarts. Export the public certificate:

```sh
docker compose cp proxy:/etc/nginx/tls/localhost.crt ./localhost.crt
```

Trust the exported certificate in your local browser or operating system. On Windows, run `certutil -user -addstore Root localhost.crt` and reopen the browser. For a deployment on another hostname, mount its trusted certificate chain and private key at the paths configured in `nginx/nginx.conf`.

For Vite without Compose, start the API on `http://localhost:8080` (`dotnet run --project backend/src/OnBoardMe.Api -- --urls http://localhost:8080`) and run `npm run dev` in `frontend/`. Leave `VITE_API_BASE_URL` unset to use the same-origin proxy; for a separate API host use its origin, such as `https://api.example.com`. `VITE_BYPASS_AUTH=true` is for the local mock demo only.

In Development, Swagger is available at `/swagger/` and the OpenAPI JSON at `/swagger/v1/swagger.json`. Set `Swagger__Enabled=true` to publish it in another environment. REST errors use `application/problem+json` with a `traceId` and optional field-level `errors`. Same-origin frontend traffic works through the proxy; for a separate frontend origin, configure `Frontend__AllowedOrigins__0` (and subsequent indexed entries) with exact origins.

Set `JWT_SECRET_KEY` to a random secret of at least 32 bytes (for example, generate one with `openssl rand -hex 32`). Fill in the PostgreSQL password and JWT secret when copying `.env.example` to `.env` for Compose. Tokens expire after one hour; sign in again after changing the signing key, issuer, or audience.

All registrations start as members. To grant the first administrator role, register the intended account and run this operator command:

```sh
docker compose exec backend dotnet OnBoardMe.Api.dll --promote-admin admin@example.com
```

For a local API run, use `dotnet run --project backend/src/OnBoardMe.Api -- --promote-admin admin@example.com` with the same connection and signing settings as the API. The user must sign in again after a role change.

| Relationship | Database behavior |
|---|---|
| Users → profiles | Profile and presence fields live on the `users` row. |
| Users → friendships and chat messages | Each row references two users. User deletion is restricted while referenced. Friendships are unique per pair. The uniqueness migration merges legacy opposite-direction duplicates, retaining a block first, then an accepted friendship, then a pending request. |
| Users → articles, comments and uploaded files | Each row has a required author or uploader. User deletion is restricted while referenced. |
| Categories → articles | Deleting a category clears the optional foreign key and preserves the article. |
| Articles ↔ tags | `article_tags` joins the two tables by a composite key. Deleting either parent removes its join rows. |
| Articles → comments and file attachments | Deleting an article deletes its comments and attachments. Avatars have no article reference. |
| Users → notifications and API keys | Rows belong to one user and are deleted with that user. |

`GET /api/health` reports API liveness. `GET /api/health/ready` checks PostgreSQL and returns `503` when the running API cannot connect.

### PostgreSQL backup and recovery

Compose starts a `backup` service that runs `pg_dump` at **02:00 UTC** every day. It verifies that each custom-format archive can be read before publishing it to the separate `pgbackups` volume. After a successful backup, it prunes its archives older than **14 days**. Set `BACKUP_HOUR_UTC`, `BACKUP_MINUTE_UTC`, and `BACKUP_RETENTION_DAYS` in `.env` to change these defaults and recreate the service.

Run or locate a backup from the repository root:

```sh
docker compose exec -T backup database-backup
docker compose exec -T backup ls -lt /backups
docker compose logs --tail 50 backup
```

Copy a completed archive off the Docker host for host or disk loss. Replace `ARCHIVE.dump` below with the name from the backup log. Create the ignored `.local` directory first if it does not exist:

```sh
docker compose cp backup:/backups/ARCHIVE.dump .local/ARCHIVE.dump
```

Backups contain account data and uploaded files. Keep exported copies private, and store the deployment settings from `.env` separately in your secret store. The local backup volume survives container replacement, but `docker compose down --volumes` removes it.

#### Restore drill (does not touch the live database)

1. Start the isolated PostgreSQL service. It has no network connection to the live stack and can only read the backup volume.

   ```sh
   docker compose --profile recovery up -d --wait restore-db
   ```

2. Restore into a **new** database. Use a fresh target name for repeated drills. One failed restore rolls back all changes to that target database.

   ```sh
   docker compose exec -T restore-db sh -ec 'createdb -U "$POSTGRES_USER" onboardme_recovery'
   docker compose exec -T restore-db sh -ec 'pg_restore -U "$POSTGRES_USER" -d onboardme_recovery --single-transaction --exit-on-error --no-owner --no-privileges /backups/ARCHIVE.dump'
   ```

   If the original backup volume is gone, use `docker compose cp .local/ARCHIVE.dump restore-db:/tmp/recovery.dump` and substitute `/tmp/recovery.dump` in the restore command.

3. Inspect the restored migrations, users, articles, and attachment contents against what you expect from the backup:

   ```sh
   docker compose exec restore-db sh -ec 'psql -U "$POSTGRES_USER" -d onboardme_recovery -v ON_ERROR_STOP=1'
   ```

   ```sql
   SELECT count(*) FROM "__EFMigrationsHistory";
   SELECT count(*) FROM users;
   SELECT count(*) FROM articles;
   SELECT "OriginalFileName", octet_length("Content") FROM file_attachments;
   ```

   Stop the drill container with `docker compose --profile recovery stop restore-db`. The automated drill (`npm --prefix frontend run test:database`) creates a scheduled backup in a disposable stack and checks restored user and article data and attachment bytes against known fixtures.

For an actual recovery, restore and verify the archive in a new database on the replacement PostgreSQL instance before pointing the application at it. For this Compose stack, copy the archive into the `db` container, run the same `createdb` and `pg_restore` commands there against a new target database, set `POSTGRES_DB` in `.env` to the verified target, then run `docker compose up -d --wait`. Keep the old database or volume until the recovered deployment is verified.

### File API

Send multipart form data with a `file` field. Article editors can upload and remove attachments (PNG, JPEG, WebP, PDF, or UTF-8 text, up to 10 MiB). Attachment access inherits article visibility. Only raster images can be previewed inline. `PUT /api/users/me/avatar` replaces the current avatar (PNG, JPEG, or WebP, up to 2 MiB); `DELETE` on the same route restores the default. The API stores validated file bytes and metadata together in PostgreSQL so replacement/deletion is atomic and the existing database backup covers uploaded files.

### Article transfer

Administrators can download JSON or CSV from `GET /api/data/articles/export?format=json` (or `csv`). If a response includes `X-Next-After-Id`, pass that value as `afterId` for the next page, and use `pageSize` to request smaller files. Upload an exported file as multipart `file` to `POST /api/data/articles/import`. An import accepts up to 250 articles and 5 MiB, creates new articles owned by the importing admin, and rejects invalid rows before writing anything. Repeating the same batch as the same administrator does not create duplicates. The CSV `Tags` column is a JSON array; risky spreadsheet formula prefixes in text columns are escaped on export.

### Public API

Issue a key with an authenticated `POST /api/api-keys` (`name` and optional `rateLimitPerMinute`, default 60). The secret is returned once. Send it in `X-API-Key` to `/api/public/v1`. Issued keys are not accepted in place of JWTs on the application API. Swagger identifies the required credentials for each operation.

- `GET /articles`, `GET /articles/{id}`, and `GET /tags` expose only published content.
- `GET /categories` and `GET /categories/{id}` read the catalog. `POST /categories`, `PUT /categories/{id}`, and `DELETE /categories/{id}` require a key owned by a current administrator.
- Each key has an independent quota. Over-quota requests return `429` with `Retry-After`; missing, invalid, and revoked keys return `401`. Revoke a key with `DELETE /api/api-keys/{id}` using its owner's JWT.

### SignalR contract

Pass the current JWT through the client's `accessTokenFactory`. On initial startup, the frontend retries temporary negotiation failures up to three times while the view is still active. Authorization failures stay offline without retrying. On reconnect, reload chat history and unread state and rejoin the active article room; subscriptions are connection-specific.

| Hub | Client calls | Server events |
|---|---|---|
| `/hub/chat` | `SendMessage(userId, content)`, `MarkAsRead(userId)`, `SendTypingIndicator(userId, isTyping)` | `ReceiveMessage` (message DTO), `MessagesRead` (reader, partner, count, time), `UserTyping` (user and state), `UserOnline` / `UserOffline` (user, state, time) |
| `/hub/notifications` | `JoinArticleRoom(articleId)` and `LeaveArticleRoom(articleId)` take an ID as a string. `GetOnlineFriends()` returns online friend IDs. | `CommentAdded` / `CommentUpdated` (comment DTO), `CommentDeleted` (ID and article ID), `ArticleCreated` / `ArticleUpdated` / `ArticleStatusChanged` (public article DTO), `ArticleDeleted` (ID), `NewChatMessage` (message DTO) |

Connections to either hub count toward online presence. Only `/hub/chat` delivers the live `UserOnline` and `UserOffline` events.

The inbox at `/api/notifications` persists activity with the database change. Public catalog and article changes notify all accounts; private article changes notify the author and administrators. Comments and attachments notify the affected article participants, friend activity notifies the affected participants, and messages, account changes, and key changes notify the affected account. Inbox messages omit private content and key material. `/hub/notifications` emits `NotificationReceived`, `NotificationRead`, `AllNotificationsRead`, and `NotificationDeleted` to the affected user's connections. Treat notification IDs as unique and reload the inbox after reconnect.

## Tests

Run these commands from the repository root:

```sh
dotnet test backend/OnBoardMe.sln
npm --prefix frontend ci
npm --prefix frontend test
```

The unit tests cover backend access rules, password verification, signing settings, presence, uploads, and frontend API adapters. They do not need Docker or a database.

For a quick read-only smoke check of the running app, use:

```sh
npm --prefix frontend run test:smoke
```

The smoke suite checks the React entry point and a deep link, API readiness, and anonymous access responses. It defaults to `https://localhost`; set `SMOKE_BASE_URL` to check a different deployment. For the Compose certificate, set `NODE_EXTRA_CA_CERTS` to the absolute path of the exported `localhost.crt` before running the suite (PowerShell: `$env:NODE_EXTRA_CA_CERTS = (Resolve-Path .\localhost.crt).Path`).

With Docker Desktop or Docker Engine running, Docker Compose 2.24.4 or newer, and Node.js 22.19 or newer, run the isolated suites:

```sh
npm --prefix frontend run test:environment
npm --prefix frontend run test:database
npm --prefix frontend exec -- playwright install chromium --only-shell
npm --prefix frontend run test:e2e
```

On Linux CI, add `--with-deps` to install Chromium's system dependencies. To use an existing Chrome installation instead, set `E2E_BROWSER_CHANNEL=chrome`.

- **Environment:** checks Nginx routing, OpenAPI, auth and file permissions, WebSocket chat and stored history, API key quotas, and database outage recovery.
- **Database:** checks migrations, constraints, container replacement, and a scheduled backup and restore into a fresh PostgreSQL database. It also checks that a failed dump does not delete previous backups.
- **End to end:** drives React in headless Chromium for registration, sign-in, saving and publishing a draft, search, comments, friend requests, chat, and API key creation and revocation.

Each isolated suite uses a fresh PostgreSQL volume, temporary credentials, and an automatically assigned loopback HTTPS port. It removes its containers and volumes on exit without using your local `.env` or development database. The first run can take a few minutes while Docker builds the images.

## Repository Structure

```
/
├── backend/                # ASP.NET Core Web API backend
├── frontend/               # React frontend application
├── docker-compose.yml      # Docker Compose configuration
├── README.md               # Project overview and documentation
├── .env.example            # Example environment variables
├── .gitignore              # Git ignore rules
``` 
