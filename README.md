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

For a local Compose start, copy `.env.example` to `.env`, supply `POSTGRES_PASSWORD` and `JWT_SECRET_KEY`, and run `docker compose up --build`. The development proxy serves the app at `http://localhost:8088/`, readiness at `/api/health/ready`, and Swagger at `/swagger/`. Set `HOST_HTTP_PORT` in `.env` to change the host port.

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

Pass the current JWT through the client's `accessTokenFactory`. On reconnect, reload chat history and unread state and rejoin the active article room; subscriptions are connection-specific.

| Hub | Client calls | Server events |
|---|---|---|
| `/hub/chat` | `SendMessage(userId, content)`, `MarkAsRead(userId)`, `SendTypingIndicator(userId, isTyping)` | `ReceiveMessage` (message DTO), `MessagesRead` (reader, partner, count, time), `UserTyping` (user and state), `UserOnline` / `UserOffline` (user, state, time) |
| `/hub/notifications` | `JoinArticleRoom(articleId)` and `LeaveArticleRoom(articleId)` take an ID as a string. `GetOnlineFriends()` returns online friend IDs. | `CommentAdded` / `CommentUpdated` (comment DTO), `CommentDeleted` (ID and article ID), `ArticleCreated` / `ArticleUpdated` / `ArticleStatusChanged` (public article DTO), `ArticleDeleted` (ID), `UserOnline` / `UserOffline`, `NewChatMessage` (message DTO) |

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

The smoke suite checks the React entry point and a deep link, API readiness, and anonymous access responses. It defaults to `http://localhost:8088`; set `SMOKE_BASE_URL` to check a different deployment.

With Docker Desktop or Docker Engine running and Docker Compose 2.24.4 or newer, run the isolated suites:

```sh
npm --prefix frontend run test:environment
npm --prefix frontend run test:database
npm --prefix frontend exec -- playwright install chromium --only-shell
npm --prefix frontend run test:e2e
```

On Linux CI, add `--with-deps` to install Chromium's system dependencies. To use an existing Chrome installation instead, set `E2E_BROWSER_CHANNEL=chrome`.

- **Environment:** checks Nginx routing, OpenAPI, auth and file permissions, WebSocket chat and stored history, API key quotas, and database outage recovery.
- **Database:** checks the applied EF migrations, PostgreSQL uniqueness, foreign keys and cascades, and data persistence after replacing the database container.
- **End to end:** drives React in headless Chromium for registration, sign-in, saving and publishing a draft, search, comments, friend requests, chat, and API key creation and revocation.

Each isolated suite uses a fresh PostgreSQL volume, temporary credentials, and an automatically assigned loopback port. It removes its containers and volume on exit without using your local `.env` or development database. The first run can take a few minutes while Docker builds the images.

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
