# OnBoardme — Acceptance & Evaluation Readiness Report

- **Date:** 2026-12-20
- **Subject:** ft_transcendence v21.2 (42 curriculum) + peer-evaluation guide checklist
- **Repository:** `ft-transcendence-stack/ft_transcendence` — OnBoardme
- **Baseline commit:** `e40d544` (main before this audit; all fixes below are on top)
- **Stack under test:** `docker compose up --build -d --wait` → Nginx TLS on `https://localhost:8443`,
  React production build, ASP.NET Core 10 API, PostgreSQL 15, SignalR, backup service

## Result summary

| Suite | Command | Result |
|---|---|---|
| Subject acceptance suite (`qa/`) | `cd qa && npx playwright test` | **28 passed / 28** (9 spec files, ~1.2 min) |
| Backend unit tests (xUnit) | `dotnet test OnBoardMe.sln` (in SDK container) | **27 passed / 27** |
| Frontend contract tests (Vitest) | `npm --prefix frontend test` | **9 passed / 9** |
| Frontend lint / production build | `npm --prefix frontend run lint && npm --prefix frontend run build` | **clean, no warnings** |
| Smoke checks (repo) | `npm --prefix frontend run test:smoke` | **4 passed / 4** |
| Isolated environment suite (repo) | `npm --prefix frontend run test:environment` | **5 passed / 5** (after updating its production-build HTML assertion) |
| Isolated database suite (repo) | `npm --prefix frontend run test:database` | **6 passed / 6** (migrations, constraints, container replacement, backup/restore, failed dump retention) |
| Isolated browser e2e (repo) | `npm --prefix frontend run test:e2e` | **16 passed / 16** (existing repo e2e, after bounded readiness fix) |
| NuGet vulnerability scan | `dotnet list OnBoardMe.sln package --vulnerable --include-transitive` | **no vulnerable packages** |

The acceptance suite was run against a fresh database state (no `qa/.state`) and with live Docker
Compose rebuilds after every application change. Every browser page opened in the suite is
guarded for `console.warning`, `console.error` and uncaught `pageerror`; any finding fails teardown.

## Scoring against the subject

**Claimed total: 18 points = 6 Major × 2 + 6 Minor × 1.** Minimum required is 14 points; the
remaining 4 points count as bonus (within the 5-point cap).

| # | Official module | Type | Pts | Evidence in suite |
|---|---|---|---|---|
| 1 | Use a framework for both frontend and backend | Major | 2 | Full SPA + API + DB flows in all specs; production build |
| 2 | Real-time features using WebSockets or similar | Major | 2 | `04` live presence/chat/comments/notifications; reconnection and hub auth in `09`; `01` console-clean |
| 3 | Allow users to interact with other users (chat, profiles, friends) | Major | 2 | `04` friend request/accept/decline/cancel/remove, presence, chat + read receipts + history; `01`/`02` profiles |
| 4 | Public API with secured API key, rate limiting, docs, ≥5 endpoints | Major | 2 | `05` key UI + hash storage, 8 endpoints (GET/POST/PUT/DELETE), Swagger docs, 401/403/429 + independent quotas |
| 5 | Standard user management and authentication | Major | 2 | `01` register/login/logout/validation/session; `02` profile + avatar; `04` friends + online status; `09` PBKDF2 hash + salt |
| 6 | Use an ORM for the database | Minor | 1 | EF Core migrations applied at startup; schema/constraint checks in `07`/`09`, FK cleanup in `08` |
| 7 | Complete notification system for create/update/delete actions | Minor | 1 | `04` live notification badge/inbox mark-all-read + live push; DB trigger-backed events |
| 8 | Advanced search with filters, sorting, pagination | Minor | 1 | `03` API + UI keyword/category/tag filters, sort, page size, pagination metadata |
| 9 | File upload and management system | Minor | 1 | `02` avatar validation/upload/remove; `03` attachments type/magic-byte validation, progress bar, preview, download, visibility, delete |
| 10 | Data export and import functionality | Minor | 1 | `06` JSON/CSV export, CSV formula escaping, validated import preview, idempotent re-import |
| 11 | Health check/status page with automated backups + disaster recovery | Minor | 1 | `07` status page/sidebar through DB/API outages, readiness 503, backup archive verification + isolated restore with matching counts |
| 12 | **Bonus:** Advanced permissions system | Major | 2 | `08` admin user create/edit/role/delete UI + API, self/last-admin guards, role-based views, Moderator comment moderation, member denial |

Required 14 points are covered by modules 1–11 (5 Major + 4 Minor = 14). The remaining two minor
modules (9–10) plus the bonus Major (12) provide 4 bonus points beyond the minimum.

## Mandatory & evaluation-sheet checks

| Requirement | Evidence |
|---|---|
| Web app with frontend, backend, database | `01`–`09`; React SPA, ASP.NET Core API, PostgreSQL |
| Single-command container deployment at repo root | `docker compose up --build -d --wait`; fixed BuildKit-only `COPY --chmod` in nginx/backup Dockerfiles so classic builder works too |
| HTTPS for browser → backend | `01`, `09`: HTTPS entry, port 80 closed, security headers, no server version leak |
| Latest Chrome, zero JS console warnings/errors | Every browser test guarded by console/pageerror fixture; 0 warnings/errors |
| Register / login | `01` UI registration + validation + logout, login errors + deep-link return, `09` API validation |
| SPA Back/Forward | `01` history navigation preserves window marker (no reload) |
| Multi-user simultaneous support | `04` two live browser contexts; `09` 10 concurrent comments all persisted |
| Privacy Policy & Terms of Service | `01` public + authenticated links, real content assertions |
| No credentials outside `.env` in repo | Current tree clean (`.env` ignored, `.env.example` blank); legacy placeholder values scrubbed from Git history; test credentials generated at runtime where added |
| README mandatory sections | Rewritten with first-line 42 statement, Description, Instructions, Resources + AI usage, Team, Project Management, Stack, Schema, Features, Modules + points, Individual Contributions |
| Git commits from all members | 5 contributors preserved; README documents real contributions honestly |
| Frontend/backend validation + hashing | `01`/`02`/`03`/`06`/`08`/`09`; PBKDF2-HMAC-SHA256 600k + random salt; NUL bytes rejected 400 |
| Authorization / security | `09` anonymous/member/IDOR matrix, tampered tokens, security headers; `04`/`05`/`08` ownership/role checks |
| Signup errors / no 500s on bad input | `09` malformed register/login cases, NUL bytes across endpoints, all 4xx |
| Backup / restore documented + tested | `07` plus README restore drill |
| Third-party libraries justified | README third-party table; no turnkey complete-solution library |

## Defects found and fixed during this audit

1. **Compose build failed without BuildKit** — `COPY --chmod=755` in `nginx/Dockerfile` and
   `postgres-backup/Dockerfile`; replaced with `COPY` + `RUN chmod 755`. Verified clean build.
2. **Login deep-link redirect dropped the originally requested route** — `PublicOnlyRoute`
   redirected authenticated users to `/articles` before `LoginPage` navigated back; fixed both to
   preserve `pathname + search + hash`. Covered by `01`.
3. **NUL bytes (`\u0000`) in inputs triggered PostgreSQL 22021 → HTTP 500** — added shared
   `InputText.ContainsNull` validation for register/login/profile/comments/chat/API keys, plus a
   query-string NUL guard in `Program.cs`; all now return 400. Covered by `02`, `05`, `08`, `09`.
4. **Readiness probe could hang past the status page timeout** — when PostgreSQL was stopped,
   `CanConnectAsync` could take longer than the 5 s browser timeout, leaving the database row as
   `Unknown` instead of `Unhealthy`; bounded probe to 2 s with linked cancellation and 503.
   Covered by `07` (now stable across repeated runs).
5. **Duplicate `X-Content-Type-Options` headers on proxied API responses** — hid upstream header
   in Nginx for `/api/`, `/hub/`, `/swagger/`; added `X-Frame-Options`, `Referrer-Policy`,
   `Permissions-Policy` and `server_tokens off`. Covered by `09`.
6. **Notification hub lacked `[Authorize]`** — anonymous clients could join the workspace
   notification group; hub now requires authentication (all authenticated live flows still pass).
7. **Frontend container ran Vite dev server** — replaced with multi-stage production build served by
   `vite preview`; removes HMR/dev artefacts and StrictMode double-invoked connections from the
   deployed app. Chunk-size warning threshold configured; build output clean.
8. **Mobile admin "New Article" button had no accessible name** — added `aria-label="New Article"`.
9. **No admin user management / Moderator had no capabilities** — implemented admin user CRUD,
   role management, search/filter/pagination, self/last-admin guards, role-based UI/API, and
   Moderator comment deletion; documented as bonus Module 12 and covered by `08`.
10. **Legal copy overstated Moderator powers and called limits "sliding-window"** — corrected to
    fixed-window rate limits and accurate Moderator/Admin content powers.
11. **Vulnerable transitive NuGet package hidden by `NoWarn NU1902;NU1903`** —
    `System.Security.Cryptography.Pkcs 9.0.0` (High + Moderate advisories). Pinned 10.0.16, removed
    vulnerability warning suppressions, scan is clean; all 27 unit tests pass.
12. **README failed most mandatory Chapter VI sections** — rewritten (see README sections).
13. **Legacy placeholder credentials in Git history** — old commits contained
    `` and `` in `.env.example`,
    `appsettings*.json` and EF factory/fallback code. All commits/branches were rewritten to remove
    them; current code rejects weak secrets without storing any placeholder literal. Working tree
    and every reachable commit are clean. (Force-push required; see delivery notes.)
14. **Auth rate limit too tight for evaluation demos and multi-user testing** — raised from 10 to
    30 requests/minute/IP (still brute-force limited; public API per-key quotas remain strict and
    are tested for 429 + `Retry-After`).
15. **Removed default Vite template `frontend/README.md`.**

## Test-suite design highlights

- **Black-box UI driving:** real Chromium clicks, keyboard input, file chooser uploads, downloads,
  clipboard-free assertions; multiple isolated browser contexts for simultaneous users.
- **Requirement traceability:** each spec file maps to subject mandatory checks/modules; failures
  include traces, screenshots and video under `qa/test-results/` (gitignored), HTML report in
  `qa/playwright-report/` (gitignored).
- **Unique fixtures:** every run creates unique usernames/titles/tags/emails; destructive tests
  clean up their articles/attachments/imported rows; admin-created users are removed with content.
- **Fixture sharing:** throwaway accounts are created once via HTTPS against the real API, the
  admin is promoted with the documented operator command (`--promote-admin`), and valid tokens are
  reused across runs while `.state/` exists. Delete `qa/.state` to force fresh accounts.
- **Edge cases covered beyond happy path:** wrong password 401 UI, duplicate email/username 409,
  tampered/none-algorithm tokens, SQL-safe EF paths, Markdown XSS payload inert, spoofed file
  magic bytes, oversized/unsupported files, IDOR attempts, concurrent writes, outage recovery.

## Known notes / residual items for the team

- **Team logins in `README.md`** use the confirmed 42 intra logins:
  `msalim, hbelaih, yokitane, qhatahet, yalrfai` (first line and team/contribution tables).
  Role labels follow the repository's task breakdown and contribution history.
- **Force-push required:** history was rewritten locally to purge placeholder credentials; push
  all rewritten branches with `git push --force-with-lease --all origin`. Any teammate clones made
  before the rewrite should be re-cloned or reset. Server-side GitHub PR refs are outside the clone
  and do not affect submitted repository content, but could be deleted/closed for full hygiene.
- **Submission environment:** the evaluator must copy `.env.example` → `.env` and fill
  `POSTGRES_PASSWORD` / `JWT_SECRET_KEY` as instructed in README; `docker compose up --build -d --wait`
  then starts everything on `https://localhost:8443`.
- **Auth rate limit (30/min/IP)** intentionally remains as brute-force protection; if an evaluator
  triggers it during rapid re-registration, waiting for the `Retry-After` window resolves it.
- The pre-existing proposal PDFs retain the historical name **LearnHub**; the README explains the
  rename to **OnBoardme** and all runtime surfaces use OnBoardme.
