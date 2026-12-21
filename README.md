*This project has been created as part of the 42 curriculum by msalim, hbelaih, yokitane, qhatahet, yalrfai.*

# OnBoardme — 42 Transcendence

## Description

**OnBoardme** is a lightweight internal knowledge and onboarding platform built for the 42
Transcendence project. It gives a team one place to publish technical documentation, find
information quickly, discuss topics with teammates, and manage a living knowledge base.

The project was renamed from its original proposal name **LearnHub** to **OnBoardme** during
development (commit `62c9421`). The two original planning documents are kept under `docs/`
(`docs/LearnHub_Transcendence_Project_Proposal.pdf` and
`docs/LearnHub_Transcendence_Task_Breakdown-1.pdf`) for history — the project idea, task
breakdown and work/structure division were created by Mohammad Salim (`msalim`). All code,
containers, database names and UI use **OnBoardme**.

### Key features

- Secure email + password registration and login with PBKDF2-hashed passwords and signed JWT sessions.
- User profiles with editable username, avatar upload/replace/reset (default avatar provided) and live online status.
- Friends system: search users, send/accept/decline/cancel requests, remove friends, see live online/offline status.
- Real-time direct chat and live article comments over SignalR (WebSockets) with persisted history and read receipts.
- Knowledge base: Markdown articles with categories, tags, draft/publish/archive/delete lifecycle, role-gated editing.
- Advanced search: keyword, category and tag filters, multiple sort orders and pagination.
- Article attachments (PNG, JPEG, WebP, PDF, UTF-8 text) and avatars with client/server validation, preview, download and delete.
- Complete notification inbox (unread badge, live delivery, mark read) driven by database triggers for create/update/delete events.
- Public REST API (`/api/public/v1`) with API-key authentication, per-key fixed-window rate limits and Swagger/OpenAPI documentation.
- Administrator user management: create, search, edit, re-role and delete users; role-based permissions for Admin, Moderator and Member (bonus module).
- JSON/CSV export and validated, idempotent bulk import.
- System health/status page, automated verified PostgreSQL backups and a documented restore procedure.
- Accessible Privacy Policy and Terms of Service pages reachable from public and signed-in layouts.
- Full containerized deployment behind Nginx with HTTPS/TLS 1.2+ and WebSocket proxying.

## Instructions

### Prerequisites

- Docker Engine with Docker Compose v2.24.4 or newer (Compose file uses `depends_on.condition`,
  `restart: true` and health checks).
- Node.js 22.19+ and npm 10+ (only for running the frontend unit tests, the QA suite, and local
  frontend development outside containers).
- Optional: .NET 10 SDK for running backend unit tests outside Docker (a container command is given below).
- Git, `openssl` and `curl` for certificate export and health checks.

### Environment configuration (`.env`)

All runtime credentials and environment variables live in a local `.env` file which is ignored by
Git. Only the blank template `.env.example` is committed.

```sh
cp .env.example .env
openssl rand -hex 24   # use as POSTGRES_PASSWORD
openssl rand -hex 32   # use as JWT_SECRET_KEY
```

Edit `.env` and fill in `POSTGRES_PASSWORD` and `JWT_SECRET_KEY` (the API refuses to start with a
missing or weak signing key). Never commit `.env` or real credentials.

### Run the whole stack with one command

From the repository root:

```sh
docker compose up --build -d --wait
```

Or use the root `Makefile` (see `make help`):

```sh
make            # create .env with generated secrets if missing, then build and start
make up         # same as above
make down       # stop and remove containers (keeps volumes)
make logs       # follow service logs
make test       # backend + frontend unit tests
make check      # unit tests + frontend lint + production build
make test-smoke # smoke checks against the running stack
make test-qa    # Playwright acceptance suite against the running stack
make test-all   # every unit, smoke, acceptance and isolated suite (slow)
make fclean     # remove containers, volumes, build artifacts and node_modules
```

This builds and starts PostgreSQL, the ASP.NET Core API, the React production frontend served by
Vite preview, the Nginx TLS reverse proxy and the scheduled backup service. Open
<https://localhost:8443> (set `HTTPS_PORT` in `.env` to use another unprivileged port).

On first startup Nginx generates a self-signed certificate for `localhost`, `127.0.0.1` and `::1`
(stored in the `proxy_tls` Docker volume). Export and trust it in your browser or OS:

```sh
docker compose cp proxy:/etc/nginx/tls/localhost.crt ./localhost.crt
# Linux (Debian/Ubuntu):
sudo cp localhost.crt /usr/local/share/ca-certificates/onboardme-localhost.crt && sudo update-ca-certificates
# macOS: import into Keychain and mark as trusted; Windows: certutil -user -addstore Root localhost.crt
```

For a deployment on another hostname, mount a trusted certificate chain and key at the paths
configured in `nginx/nginx.conf`.

### First administrator

All registered accounts start as **Member**. Register the account that should become the first
administrator in the UI, then promote it with the documented operator command:

```sh
docker compose exec backend dotnet OnBoardMe.Api.dll --promote-admin admin@example.com
```

Sign in again afterwards: the new role is carried by the next JWT and existing tokens are
invalidated when the role changes. Administrators can then create/edit/delete users and assign
roles from **User Management** (`/admin/users`).

### Local development (optional, without containers)

```sh
# API on http://localhost:8080 (uses ConnectionStrings__DefaultConnection and JwtSettings)
dotnet run --project backend/src/OnBoardMe.Api -- --urls http://localhost:8080

# Frontend on http://localhost:5173 with Vite proxy to the API
cd frontend && npm ci && npm run dev
```

`VITE_BYPASS_AUTH=true` enables a local mock demo only; never set it in containers or production.

### Tests

Run these commands from the repository root:

```sh
# Subject-driven Playwright acceptance suite (requires the running Docker stack)
cd qa && npm ci && npx playwright install chromium && npx playwright test
# Or after the first run: npm --prefix qa test

# Backend unit tests (xUnit) — works without a local .NET SDK
docker run --rm -v "$PWD/backend:/src" -w /src mcr.microsoft.com/dotnet/sdk:10.0 dotnet test OnBoardMe.sln

# Frontend unit tests (Vitest), lint, production build
npm --prefix frontend ci
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build

# Read-only smoke checks against the running stack
docker compose cp proxy:/etc/nginx/tls/localhost.crt ./localhost.crt
NODE_EXTRA_CA_CERTS="$PWD/localhost.crt" npm --prefix frontend run test:smoke

# Isolated suites (spin up their own temporary Compose projects/volumes; need Docker + Node 22.19+)
npm --prefix frontend exec -- playwright install chromium --only-shell   # first time
npm --prefix frontend run test:environment   # Nginx routing, OpenAPI, auth/files, SignalR, API quotas, DB outage
npm --prefix frontend run test:database      # migrations, constraints, backup + restore drill
npm --prefix frontend run test:e2e           # repo browser e2e flows
```

The **subject acceptance suite** lives in `qa/` (Playwright Test, Chromium). It covers mandatory
requirements, every claimed module, role-based permissions, real-time multi-user flows, validation
and security checks, outage recovery, backup/restore and browser console cleanliness. Its detailed
requirement matrix and latest results are in [`qa/REPORT.md`](qa/REPORT.md).

On Linux CI, add `--with-deps` to the Playwright install command if Chromium system libraries are
missing. Isolated suites use fresh PostgreSQL volumes, temporary credentials and a random loopback
HTTPS port; they remove their containers and volumes on exit and never touch your local `.env` or
development database.

### TLS, secrets and API notes

- Browser-to-backend traffic is always HTTPS through Nginx (port 443 inside the container, published
  on host port `${HTTPS_PORT:-8443}` so it works under rootless Docker); only the proxy publishes a
  host port. Internal container-to-container traffic stays on the private Compose network.
- Export the certificate with `docker compose cp proxy:/etc/nginx/tls/localhost.crt ./localhost.crt`.
- In Development, Swagger UI is at `/swagger/` and OpenAPI JSON at `/swagger/v1/swagger.json`.
- Set `JWT_SECRET_KEY` to at least 32 random bytes (for example `openssl rand -hex 32`). Tokens
  expire after one hour; changing signing key, issuer, audience or a user's role invalidates old tokens.
- Swagger documents required security credentials for every operation. Public API keys are sent in
  `X-API-Key`; JWT endpoints use `Authorization: Bearer <token>`.

### PostgreSQL backup and recovery

Compose starts a `backup` service that runs `pg_dump` at **02:00 UTC** every day. It verifies that
each custom-format archive can be read before atomically publishing it to the separate `pgbackups`
volume, and prunes archives older than **14 days**. Set `BACKUP_HOUR_UTC`, `BACKUP_MINUTE_UTC` and
`BACKUP_RETENTION_DAYS` in `.env` to change defaults and recreate the service.

```sh
docker compose exec -T backup database-backup     # run/verify a backup now
docker compose exec -T backup ls -lt /backups
docker compose logs --tail 50 backup
docker compose cp backup:/backups/ARCHIVE.dump .local/ARCHIVE.dump   # copy off-host (mkdir .local first)
```

Backups contain account data and uploaded files; keep exported copies private. To rehearse a
restore without touching the live database, start the isolated `restore-db` service (no network
connection to the live stack, read-only access to the backup volume):

```sh
docker compose --profile recovery up -d --wait restore-db
docker compose exec -T restore-db sh -ec 'dropdb --if-exists -U "$POSTGRES_USER" onboardme_recovery && createdb -U "$POSTGRES_USER" onboardme_recovery'
docker compose exec -T restore-db sh -ec 'pg_restore -U "$POSTGRES_USER" -d onboardme_recovery --single-transaction --exit-on-error --no-owner --no-privileges /backups/ARCHIVE.dump'
docker compose exec -T restore-db sh -ec 'psql -U "$POSTGRES_USER" -d onboardme_recovery -c "SELECT count(*) FROM users; SELECT count(*) FROM articles;"'
docker compose --profile recovery rm -f -s restore-db
```

For an actual recovery, restore and verify the archive into a new database on the replacement
PostgreSQL instance, point `POSTGRES_DB` at the verified database, then start the stack and check
`/api/health/ready`. The automated `test:database` suite and the `qa/` backup test perform a full
backup → isolated restore → table count verification; a failed dump never deletes older backups.

### File API

Send multipart form data with a `file` field. Article editors can upload and remove attachments
(PNG, JPEG, WebP, PDF, or UTF-8 text, up to 10 MiB). Attachment access inherits article visibility.
Only raster images are previewed inline. `PUT /api/users/me/avatar` replaces the current avatar
(PNG, JPEG, or WebP, up to 2 MiB); `DELETE` restores the default. File bytes and metadata are stored
together in PostgreSQL so replacement/deletion is atomic and existing database backups cover uploads.

### Article transfer (export/import)

Administrators can download JSON or CSV from `GET /api/data/articles/export?format=json|csv`. If a
response includes `X-Next-After-Id`, pass that value as `afterId` for the next page (`pageSize` up to
250). Upload an exported file as multipart `file` to `POST /api/data/articles/import`. Imports accept
up to 250 articles and 5 MiB, create articles owned by the importing administrator, and reject
invalid rows before writing anything. Repeating the same batch as the same administrator does not
create duplicates. CSV `Tags` is a JSON array; spreadsheet formula prefixes are escaped on export.

### Public API

Issue a key with authenticated `POST /api/api-keys` (`name`, optional `rateLimitPerMinute` 1–600,
default 60). The secret is returned once and only its SHA-256 hash is stored. Send it in `X-API-Key`
to `/api/public/v1`. Issued keys are not accepted in place of JWTs on the application API, and JWTs
are not accepted on the public API.

- `GET /api/public/v1/articles?afterId=`, `GET /api/public/v1/articles/{id}`, `GET /api/public/v1/tags`
  expose only published content.
- `GET /api/public/v1/categories`, `GET /api/public/v1/categories/{id}` list categories.
- `POST /api/public/v1/categories`, `PUT /api/public/v1/categories/{id}`,
  `DELETE /api/public/v1/categories/{id}` require a key owned by a current administrator.
- Missing, invalid, revoked or non-admin write keys return `401`/`403`; each key has an independent
  quota and over-quota requests return `429` with `Retry-After`. Revoke a key with
  `DELETE /api/api-keys/{id}` using its owner's JWT.

### SignalR contract

Pass the current JWT through the client's `accessTokenFactory`. Both hubs require authentication.
On initial startup the frontend retries temporary negotiation failures up to three times while the
view is active; authorization failures stay offline without retrying. On reconnect, chat history and
unread state reload and the active article room is rejoined (subscriptions are connection-specific).

| Hub | Client calls | Server events |
|---|---|---|
| `/hub/chat` | `SendMessage(userId, content)`, `MarkAsRead(userId)`, `SendTypingIndicator(userId, isTyping)` | `ReceiveMessage`, `MessagesRead`, `UserTyping`, `UserOnline` / `UserOffline` |
| `/hub/notifications` | `JoinArticleRoom(articleId)`, `LeaveArticleRoom(articleId)`, `GetOnlineFriends()` | `CommentAdded` / `CommentUpdated` / `CommentDeleted`, `ArticleCreated` / `ArticleUpdated` / `ArticleStatusChanged` / `ArticleDeleted`, `NewChatMessage`, `NotificationReceived` / `NotificationRead` / `AllNotificationsRead` / `NotificationDeleted` |

Connections to either hub count toward online presence; `/hub/chat` delivers live `UserOnline` and
`UserOffline` events. `/hub/notifications?stream=comments` is a comment-only subscription used by
article readers.

The inbox at `/api/notifications` persists activity in the same transaction as the change via
database triggers. Public catalog and article changes notify all accounts; private article changes
notify the author and administrators. Comments and attachments notify affected article
participants, friend activity notifies the affected participants, and messages, account changes and
key changes notify the affected account. Inbox messages omit private content and key material.

## Resources

### Documentation and references

- 42 Transcendence subject v21.2 (project specification and evaluation rules).
- [ASP.NET Core documentation](https://learn.microsoft.com/aspnet/core/) — Web API, authentication, SignalR, health checks.
- [Entity Framework Core documentation](https://learn.microsoft.com/ef/core/) — model configuration, migrations, Npgsql provider.
- [PostgreSQL 15 documentation](https://www.postgresql.org/docs/15/) — pg_dump/pg_restore, constraints, transactions.
- [SignalR JavaScript client](https://learn.microsoft.com/aspnet/core/signalr/javascript-client) — connections, reconnection, groups.
- [React documentation](https://react.dev/) and [React Router](https://reactrouter.com/) — SPA routing and state.
- [Vite documentation](https://vite.dev/guide/) and [Tailwind CSS 4](https://tailwindcss.com/docs) — build and styling.
- [Nginx TLS/WebSocket proxying](https://nginx.org/en/docs/http/websocket.html) and [Mozilla SSL configuration](https://ssl-config.mozilla.org/).
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) — PBKDF2 parameters.
- [Swagger/OpenAPI](https://swagger.io/specification/) and [Swashbuckle.AspNetCore](https://github.com/domaindrivendev/Swashbuckle.AspNetCore).
- [Playwright documentation](https://playwright.dev/docs/intro) — browser acceptance tests.

### AI usage

AI assistance was used during the final evaluation-readiness pass, specifically for:

- auditing the repository against the subject and the peer-evaluation checklist;
- generating the Playwright acceptance suite in `qa/` and its requirement report;
- reviewing security/validation edge cases and implementing fixes (login deep-link redirect, NUL
  byte and email validation, bounded health-readiness probe, security headers, authenticated
  notification hub, PostgreSQL `COPY --chmod` compatibility fix, production frontend container);
- implementing the administrator user-management/moderation feature (bonus permissions module) and
  its tests;
- rewriting this README to include every required section.

All AI-assisted output was reviewed, exercised against the running Docker stack with automated
tests, and validated before delivery. Earlier team development used AI tools as a general
coding/debugging aid for boilerplate and troubleshooting; all architecture, feature implementation
and final decisions were made and are understood by the team.

## Team Information

| Member (42 login) | Assigned roles | Responsibilities |
|---|---|---|
| Mohammad Salim (`msalim`) | Project Manager / Scrum Master, Product Owner, DevOps, Developer | Project idea and concept, task breakdown and structure/work division (author of the proposal and task breakdown documents); coordination and release management, repository administration and PR merges, evaluation-readiness audit, secret hygiene, README compliance, administrator user-management feature and acceptance test suite. |
| Hamza (`hbelaih`) | Backend Developer | Initial backend structure, EF Core domain models, configurations and migrations (initial schema, unique friendship pairs, DB-stored uploads, import tracking, notification triggers); early API modules. |
| Yousef Kitaneh (`yokitane`) | Frontend Developer, Integration | Front/back integration work (PR #3 integration branch), aligning frontend clients with backend API contracts/Swagger, repository integration merges/housekeeping. |
| Qais Hatahet (`qhatahet`) | Technical Lead / Architect, Backend Developer | Completed backend controllers/services/hubs, architecture and code review (merged backend and hardening PRs), HTTPS/TLS/proxy hardening, live health status, profile and database recovery, SignalR event routing and Friends keyboard navigation. |
| Yaman Alrifai (`yalrfai`) | Frontend Lead, Developer | Repository/Docker foundation, React SPA architecture and routing, UI for auth, knowledge base, editor, reader/live comments, profile, friends, chat, notifications, API keys, import/export, health page and legal pages; frontend contract tests. |

All five members contributed through the Git history (see `git shortlog -sne --all`), and every
member can explain the project and their areas of ownership.

## Project Management

- **Method:** incremental feature-branch workflow with one task per branch/PR. Each task carries an
  ID from the task breakdown (`FE-xxx`, `FE/BE/DEV` backlog) in its commit/branch name, then lands
  through a pull request before the next dependency is started.
- **Task tracking:** project idea, backlog, acceptance criteria, structure and work division were
  defined by Mohammad Salim (`msalim`) in the proposal and task breakdown documents
  (`docs/LearnHub_Transcendence_Project_Proposal.pdf`,
  `docs/LearnHub_Transcendence_Task_Breakdown-1.pdf`); work was tracked with task-ID prefixed
  commits and branches plus GitHub pull requests (#1–#6, all merged into `main`).
- **Code review:** important changes were integrated through pull requests reviewed/merged by
  another member; backend/frontend contract changes are reflected in Swagger/OpenAPI first.
- **Tools:** Git + GitHub (repository, branches, pull requests), Docker Compose for reproducible
  environments, Swagger UI for API verification, Playwright/Vitest/xUnit for automated checks.
- **Communication:** team chat for blockers and coordination plus short daily syncs focused on
  blockers and task hand-offs, as planned in the proposal.

## Technical Stack

| Layer | Technologies | Why chosen |
|---|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Radix UI primitives, React Router 7, react-markdown + remark-gfm, lucide-react, `@microsoft/signalr` | Component-based responsive SPA; Tailwind provides a consistent design system with minimal custom CSS; Radix gives accessible dialogs/menus/popovers; Vite builds a fast production bundle. |
| Backend | ASP.NET Core Web API (.NET 10), SignalR, JWT Bearer authentication, Swashbuckle/OpenAPI | Strong typed API framework with built-in auth, rate limiting, WebSockets and Swagger generation; role and ownership rules live in services/controllers. |
| Database | PostgreSQL 15 via EF Core 10 + Npgsql | Relational integrity (foreign keys, unique indexes, transactions) for users, articles, friendships, chat and uploads; custom-format backups and verified restore; EF Core provides a clear migration-based schema. |
| ORM | Entity Framework Core 10 | Explicit entity configurations, migrations and parameterized LINQ queries; satisfies the ORM module. |
| Real-time | ASP.NET Core SignalR (`ChatHub`, `NotificationHub`) | WebSocket transport with automatic reconnection, groups per user/article/workspace; shared presence tracker. |
| Authentication | Custom PBKDF2-HMAC-SHA256 password hashing (600,000 iterations, random salt), JWT access tokens validated against the database for role/user changes, SHA-256-hashed API keys | Secure credential storage without a turnkey identity platform; role changes and deletions revoke access immediately. |
| Infrastructure | Docker Compose, Nginx (TLS 1.2/1.3, reverse proxy, WebSocket upgrade), multi-stage backend/frontend Dockerfiles, health checks, PostgreSQL backup container | One-command reproducible deployment, HTTPS for every browser-to-backend connection, isolated recovery container. |
| Testing | xUnit, Vitest, Node test runner, Playwright (repo suites + `qa/` acceptance suite) | Unit, contract, environment, database, browser E2E and subject-focused acceptance coverage. |

### Third-Party Libraries and Tools

No third-party library or tool provides a complete turnkey solution for a claimed module; the
module logic is implemented in this repository. Small libraries are used only for their single
sub-task:

| Library / tool | Purpose | Why not a turnkey module solution |
|---|---|---|
| React, React Router, Vite, Tailwind CSS | SPA framework, routing, build tool, styling system | General UI framework/styling; all product pages, state and workflows are implemented here. |
| Radix UI, lucide-react, react-markdown, remark-gfm | Accessible UI primitives, icons, Markdown rendering | Building blocks; Markdown is rendered without raw HTML, preventing script injection. |
| `@microsoft/signalr` | WebSocket client transport | Transport only; hubs, groups, presence, reconnection logic and events are implemented in the backend/frontend. |
| ASP.NET Core, SignalR, JwtBearer | Web framework, real-time server, JWT validation | Framework and transport; auth endpoints, hashing, authorization policies, API contract, rate limits are custom. |
| EF Core, Npgsql | ORM and PostgreSQL driver | The ORM itself (allowed by the ORM module); schema design, migrations, queries and constraints are project code. |
| Swashbuckle.AspNetCore | OpenAPI/Swagger generation and UI | Documentation generator for our endpoints; public API auth/rate limiting/endpoints are custom. |
| Playwright, Vitest, xUnit, Node test runner | Automated testing | Test tooling only. |
| PostgreSQL, Nginx, .NET, Node, Alpine images | Official runtime/infrastructure images | Standard platforms; no application functionality is offloaded to them beyond the defined modules. |

## Database Schema

EF Core migrations live in `backend/src/OnBoardMe.Infrastructure/Migrations` and create 12 tables in
PostgreSQL. All primary keys are `integer` identity columns unless noted; timestamps are
`timestamp with time zone`.

```mermaid
erDiagram
    users ||--o{ articles : authors
    users ||--o{ comments : writes
    users ||--o{ friendships : requests
    users ||--o{ chat_messages : sends
    users ||--o{ notifications : receives
    users ||--o{ file_attachments : uploads
    users ||--o{ api_keys : owns
    users ||--o{ article_imports : performs
    categories ||--o{ articles : classifies
    articles ||--o{ comments : has
    articles ||--o{ article_tags : tagged
    tags ||--o{ article_tags : labels
    articles ||--o{ file_attachments : has
```

| Table | Key fields (types) | Relationships / delete behavior |
|---|---|---|
| `users` | `Id` PK; `Username` varchar(50) unique; `Email` varchar(256) unique; `PasswordHash` text; `Role` int (1 Member, 2 Moderator, 3 Admin); `AvatarUrl` varchar(500) null; `IsOnline` bool; `CreatedAtUtc`, `UpdatedAtUtc` | Parent of articles/comments (RESTRICT while content exists), friendships/messages (RESTRICT), notifications/API keys/imports (CASCADE), uploads (RESTRICT). |
| `categories` | `Id` PK; `Name` varchar(100) unique; `Slug` varchar(120) unique; `Description` varchar(500); timestamps | `articles.CategoryId` → `categories.Id` (`SET NULL` on delete; article keeps its category name). |
| `tags` | `Id` PK; `Name` varchar(50) unique; `Slug` varchar(60) unique; timestamps | Many-to-many through `article_tags` (CASCADE on both sides). |
| `articles` | `Id` PK; `Title` varchar(200); `Content` text; `Category` varchar(100); `CategoryId` int null; `AuthorId` int; `Status` int (0 Draft, 1 Published, 2 Archived); `ViewCount` int; timestamps | `AuthorId` → users (RESTRICT); `CategoryId` → categories (SET NULL); comments/article_tags/file_attachments cascade on article delete. |
| `article_tags` | Composite PK (`ArticleId`, `TagId`); `CreatedAtUtc` | Both FKs CASCADE. |
| `comments` | `Id` PK; `ArticleId` int; `AuthorId` int; `Content` varchar(2000); timestamps | Article FK CASCADE; author FK RESTRICT. |
| `friendships` | `Id` PK; `RequesterId`, `AddresseeId` int; `Status` int (0 Pending, 1 Accepted, 2 Declined, 3 Blocked); `FirstUserId`, `SecondUserId` int; timestamps; unique index on (`FirstUserId`,`SecondUserId`) preventing duplicate pairs | Both user FKs RESTRICT; pair normalization avoids opposite-direction duplicates. |
| `chat_messages` | `Id` PK; `SenderId`, `ReceiverId` int; `Content` varchar(4000); `IsRead` bool; `ReadAtUtc` null; timestamps | Both user FKs RESTRICT. |
| `notifications` | `Id` PK; `UserId` int; `Title` varchar(200); `Message` varchar(1000); `Type` int; `IsRead` bool; `ReadAtUtc`; `RelatedEntityType`/`RelatedEntityId`; `PendingDelivery` bool; timestamps | User FK CASCADE; populated by database triggers and delivered by `NotificationService`. |
| `file_attachments` | `Id` PK; `OriginalFileName`, `StoredFileName` varchar(255); `FilePath` varchar(255); `ContentType` varchar(100); `FileSizeBytes` bigint; `Type` int (avatar/article attachment); `UploaderId` int; `ArticleId` int null; `Content` bytea; timestamps | Uploader FK RESTRICT; article FK CASCADE; file bytes stored in `Content` so DB backups include uploads. |
| `api_keys` | `Id` PK; `OwnerId` int; `Name` varchar(100); `KeyHash` varchar(128) unique (SHA-256 hex); `RateLimitPerMinute` int; `IsActive` bool; `LastUsedAtUtc` null; timestamps | Owner FK CASCADE; plaintext keys are never stored. |
| `article_imports` | Composite PK (`UserId`, `Digest` varchar(64)); `ArticleCount` int | User FK CASCADE; records imported batch digests for idempotent re-imports. |

Schema notes:

- Users → profiles: profile and presence fields live on the `users` row.
- Users → friendships and chat messages: each row references two users; deletion is restricted while referenced (the admin delete endpoint removes the user's messages/friendships/content atomically first).
- Users → articles, comments and uploaded files: rows keep a required author/uploader; admin deletion removes owned rows in a single transaction before deleting the account, and self/last-admin deletion is blocked.
- Categories → articles: deleting a category clears the optional foreign key and preserves the article.
- Articles ↔ tags: `article_tags` joins the two tables with a composite key; deleting either parent removes its join rows.
- Articles → comments and file attachments: deleting an article deletes its comments and attachments; avatars have no article reference.
- Users → notifications and API keys: rows belong to one user and are deleted with that user.
- Database triggers on articles, categories, comments, friendships, users, api_keys, chat_messages and file_attachments enqueue notification rows for create/update/delete actions; `NotificationService` polls pending rows every second and pushes them over SignalR.

## Features List

| Feature | Owner(s) | Description |
|---|---|---|
| Registration & login | Yaman, Qais | Email/password auth with client and server validation, PBKDF2 hashing, JWT session, deep-link return, logout; roles: Member, Moderator, Admin. |
| Profile & avatar | Yaman, Qais | View/edit username, upload avatar (PNG/JPG/WebP ≤ 2 MB), reset to default avatar, live presence indicator. |
| Friends & presence | Yaman, Qais | User search, friend requests (send/accept/decline/cancel), remove friends, keyboard-accessible tabs, real-time online/offline status. |
| Direct chat | Yaman, Qais | Real-time 1:1 messaging over SignalR with conversation list, unread counts, read receipts, history persistence and graceful reconnection. |
| Knowledge base | Yaman, Hamza, Qais | Markdown articles with categories/tags, admin draft/publish/unpublish/archive/delete lifecycle, reader view with export and live discussion. |
| Live comments | Yaman, Qais | SignalR comments on articles, optimistic history + live add/update/delete broadcasts, own-comment editing, admin/moderator moderation. |
| Advanced search | Yaman, Hamza | Keyword search across title/content/author/tag/category, category & tag filters, sorting presets, pagination and page-size control. |
| Notifications | Hamza, Qais, Yaman | Trigger-backed inbox for create/update/delete and social/chat events, live badge updates, mark-as-read, persistent per-user history. |
| File uploads | Yaman, Qais | Article attachments (PNG/JPEG/WebP/PDF/TXT ≤ 10 MiB) with client/server validation, magic-byte sniffing, progress UI, inline preview, download and delete; visibility tied to articles. |
| Public API & keys | Qais, Yaman | API key issuance/revocation, hashed key storage, per-key rate limiting (429 + Retry-After), public read endpoints and admin-write categories, Swagger documentation. |
| Export / import | Yaman, Qais | JSON/CSV export with CSV formula-injection escaping and pagination; validated 250-row/5 MiB import with preview, all-or-nothing write and per-user idempotency. |
| Health, backups, DR | Qais, Mohammad | Liveness/readiness probes with bounded timeouts, status page + sidebar indicators, daily verified `pg_dump` backups with retention, isolated restore service and drill. |
| Legal pages | Yaman | Detailed Privacy Policy and Terms of Service routes linked from auth/app layouts. |
| Admin user management (bonus) | Mohammad, Qais, Yaman | Admin-only User Management page and API: search/filter/paginate users, create account with role, edit username/email, assign Member/Moderator/Admin, delete account and owned content safely; Moderator can remove comments; self/last-admin protections. |
| Security hardening | Qais, Mohammad | HTTPS-only public entry, security headers, authenticated hubs, NUL/input validation, SQL-safe EF queries, Markdown rendered without raw HTML, tampered-token rejection. |
| Acceptance QA suite | Mohammad | `qa/` Playwright suite (28 tests) mapped to subject requirements and evaluation checklist with console-error guards and reports. |

## Modules

Total implemented: **18 points = 6 Major × 2 + 6 Minor × 1**. The official minimum is 14 points;
the remaining **4 points are claimed as bonus** (within the 5-point bonus cap). All modules below
are fully functional and covered by the acceptance suite.

| Official module (subject wording) | Type | Pts | Justification | Implementation | Owner(s) |
|---|---|---|---|---|---|
| Use a framework for both the frontend and backend | Major | 2 | Meets the full-stack framework requirement with a mature separated architecture. | React 19 + Vite + TypeScript SPA; ASP.NET Core 10 Web API; Nginx serves both over HTTPS. | Yaman, Hamza, Qais |
| Implement real-time features using WebSockets or similar technology | Major | 2 | Live collaboration is the core value of a team knowledge base. | SignalR hubs `/hub/chat` and `/hub/notifications`: messages, comments, notifications, presence; reconnect/rejoin handling; authenticated connections. | Qais, Yaman |
| Allow users to interact with other users (chat, profiles, friends) | Major | 2 | Required social layer for collaboration. | Direct chat with persistence/read state, public profile pages, friend requests/friends list/removal with live online status. | Yaman, Qais |
| A public API to interact with the database with a secured API key, rate limiting, documentation, and at least 5 endpoints | Major | 2 | Enables external integrations/automation safely. | `/api/public/v1`: 8 endpoints over 5 paths (GET articles/article/tags/categories/category, POST/PUT/DELETE categories) with SHA-256-hashed API keys, per-key fixed-window quotas (429 + Retry-After), admin-gated writes, Swagger/OpenAPI docs. | Qais, Yaman |
| Standard user management and authentication | Major | 2 | Mandatory secure account foundation. | Email/password register/login with PBKDF2-HMAC-SHA256 (600k iterations, salted), JWT sessions, profile edit, avatar upload/reset with default, friends + online status, profile pages. | Qais, Yaman |
| Use an ORM for the database | Minor | 1 | Explicit schema/migrations and type-safe data access reduce SQL errors. | EF Core 10 + Npgsql with 5 migrations, entity configurations, unique constraints/FKs and LINQ queries. | Hamza, Qais |
| A complete notification system for all creation, update, and deletion actions | Minor | 1 | Keeps users informed and supports collaboration. | DB triggers enqueue notifications for create/update/delete on primary entities, chat and friend events; `NotificationService` pushes over SignalR; inbox with unread badge and read state. | Hamza, Qais, Yaman |
| Implement advanced search functionality with filters, sorting, and pagination | Minor | 1 | Fast knowledge discovery is essential for a knowledge base. | Keyword + category (id/name) + tag filters, sort by newest/oldest/views/title/updatedAt/commentCount, asc/desc, page/pageSize (max 50), synced with UI URL state. | Yaman, Hamza |
| File upload and management system | Minor | 1 | Documentation needs images/documents and safe avatars. | Avatars + article attachments (PNG/JPEG/WebP/PDF/TXT, magic-byte and size validation), DB storage, access control inherited from article visibility, progress bar, image/text preview, download, delete. | Yaman, Qais |
| Data export and import functionality | Minor | 1 | Backups/migration of knowledge base content in open formats. | JSON/CSV export (paginated, CSV formula escaping) and validated bulk import (250 rows/5 MiB, preview UI, all-or-nothing, idempotent digest tracking). | Yaman, Qais |
| Health check and status page system with automated backups and disaster recovery procedures | Minor | 1 | Operational reliability and evaluation-ready recovery. | `/api/health`, `/api/health/ready` (bounded ≤1.5s DB probe), status page + sidebar indicator, daily verified `pg_dump` backups with retention, isolated restore profile and documented restore drill (covered by tests). | Qais, Mohammad |
| **Bonus:** Advanced permissions system | Major | 2 | Gives administrators real control over accounts and makes roles meaningful across the app. | Admin-only `/api/users/admin` list/search/role filter, `POST /api/users`, `PUT /api/users/{id}`, `DELETE /api/users/{id}`, existing `PATCH /api/users/{id}/role`; `/admin/users` UI with create/edit/role/delete; role-based views/actions (Admin user management/publishing; Moderator comment removal; Member own content); self/last-admin protections; old tokens invalidated on role change. | Mohammad, Qais, Yaman |

Module dependency notes: game-related modules are not claimed. Advanced chat is not claimed; basic
chat is covered by the User interaction major. The bonus permissions module does not depend on a game.

## Individual Contributions

| Member | Contributions (features, modules, components) | Challenges and how they were solved |
|---|---|---|
| **Mohammad Salim** (`msalim`) | Project idea/concept, task breakdown and structure/work division (proposal and task breakdown documents); project coordination/release management and repository administration; merged final SignalR/keyboard PR; evaluation-readiness audit against subject and peer-evaluation sheet; README compliance; secret hygiene and history cleanup; admin user-management/moderation feature and acceptance test suite (`qa/`). | Found and fixed evaluation blockers: README mandatory sections, placeholder credentials in Git history, NUL-byte 500s, duplicate security headers, slow readiness probe, deep-link login redirect, missing admin tooling; verified everything with automated Playwright acceptance tests. |
| **Hamza** (`hbelaih`) | Initial backend project structure; EF Core entities/configurations and initial migration; subsequent migrations (unique friendship pairs, DB-stored uploads, import tracking, notification delivery triggers); early API modules. | Modeled a complex relational schema (friend-pair uniqueness, RESTRICT vs CASCADE rules, atomic upload storage) while keeping migrations reversible; designed notification triggers that preserve privacy and transactional consistency. |
| **Yousef Kitaneh** (`yokitane`) | Frontend/backend integration (PR #3 `front-back-integration`), aligning frontend clients with backend API contracts/Swagger, repository integration merges/housekeeping. | Reconciled API contract mismatches between frontend and backend branches during integration; resolved large merge conflicts when combining frontend and backend histories. |
| **Qais Hatahet** (`qhatahet`) | Completed backend controllers/services/hubs; PR reviews/merges; HTTPS/Nginx hardening and proxy headers; role revocation via database-backed JWT validation; profile/avatar update flows; live health status; backup/recovery container and restore procedure; SignalR event routing and Friends keyboard fix. | Solved HTTPS WebSocket origin/proxy issues and duplicate headers; prevented stale role tokens; bounded readiness checks and built verified backup/restore with isolated recovery; corrected SignalR event routing/negotiation cancellation. |
| **Yaman Alrifai** (`yalrfai`) | Repository/Compose foundation and `.env.example`; React app, routing, design system and layout; auth UI; knowledge base list/search/filters/pagination; article editor/reader/attachments; live comments UI; profile/avatar; friends & keyboard tabs; direct chat; notifications UI; API keys page; import/export UI; health page; Privacy/Terms pages; frontend contract tests; baseline README. | Eliminated duplicate SignalR negotiation under React StrictMode and reconnect loops with deferred/abortable hub starts; fixed presence routing so unsubscribed hubs do not emit warnings; implemented roving-tabindex Friends tabs; kept live status consistent across polling/sidebar. |

## Repository Structure

```
/
├── backend/                # ASP.NET Core Web API, EF Core infrastructure, xUnit tests
├── frontend/               # React + Vite frontend, Vitest contract tests, repo test suites
├── nginx/                  # TLS reverse proxy configuration and local certificate script
├── postgres-backup/        # scheduled pg_dump backup container scripts
├── qa/                     # subject-driven Playwright acceptance suite and report
├── docs/                   # original LearnHub proposal and task breakdown PDFs (historical)
├── docker-compose.yml      # full stack orchestration (single command)
├── .env.example            # environment template (no real secrets)
└── README.md               # this document
```
