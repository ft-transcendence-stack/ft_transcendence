# OnBoardme acceptance suite (ft_transcendence v21.2)

Subject-driven black-box acceptance suite for OnBoardme. It drives the real deployed Docker
Compose stack at `https://localhost:8443` with Chromium through Playwright, clicking real UI and
running multi-user browser contexts, and also checks the HTTP API, database integrity, backups
and authorization boundaries.

## Prerequisites

- Docker Engine with Compose v2.24.4+ and the stack running from the repository root:
  ```sh
  cp .env.example .env   # fill POSTGRES_PASSWORD and JWT_SECRET_KEY
  docker compose up --build -d --wait
  ```
- Node.js 22.19+.

## Run

```sh
cd qa
npm ci
npx playwright install chromium
npx playwright test
```

Useful variants:

```sh
npx playwright test --reporter=list        # console-only output
npx playwright test tests/03-knowledge-base.spec.ts
npx playwright show-report                 # open the HTML report after a run
QA_BASE_URL=https://localhost:8443 npx playwright test
```

The suite expects the default Compose project started from the repository root (it promotes a
throwaway fixture admin with `docker compose exec backend dotnet OnBoardMe.Api.dll --promote-admin`).
Fixture accounts are created through `/api/auth/register` with a random password on first run and
reused while their tokens stay valid (`.state/` is gitignored). Delete `qa/.state` to force fresh
fixture accounts. Each run uses a unique run ID in all created titles/tags/emails.

## What is covered

| File | Focus |
|---|---|
| `tests/01-mandatory.spec.ts` | HTTPS entry, guest redirect, Privacy/Terms accessibility + content, SPA Back/Forward without reload, registration validation/session/logout, login errors + deep-link return, responsive phone/tablet/desktop layouts |
| `tests/02-profile.spec.ts` | Profile edits + persistence, avatar client/server validation, upload/replace/reset, profile API validation |
| `tests/03-knowledge-base.spec.ts` | Draft → admin publish → reader search/read/comments → delete lifecycle, Markdown + XSS safety, role-gated views, advanced search (filters/sort/pagination) via API + UI, attachment validation/progress/visibility/preview/delete |
| `tests/04-social-realtime.spec.ts` | Friend request/accept/remove flows, live online/offline presence, real-time multi-user chat with read receipts + history, notification inbox + live notifications, keyboard-accessible tabs, decline/cancel flows, live comment add/edit/delete + moderation authorization |
| `tests/05-public-api.spec.ts` | API key UI issue/revoke, one-time secret + SHA-256 hash storage, `/api/public/v1` GET/POST/PUT/DELETE endpoints, key/role authorization, Swagger/OpenAPI docs, independent per-key rate limits with `429` + `Retry-After` |
| `tests/06-import-export.spec.ts` | JSON/CSV export downloads, CSV formula escaping, taxonomy export, validated import preview + idempotent re-import + CSV import, invalid file/payload handling |
| `tests/07-health-backup.spec.ts` | Health page + sidebar consistency through database/API outages and recovery, bounded readiness probe, `database-backup` archive verification, full restore drill into isolated `restore-db` with table count comparison |
| `tests/08-admin-users.spec.ts` | Admin user create/edit/role change/delete via UI, search/filter, self/last-admin protections, role-driven UI + API permissions, Moderator comment removal, member/guest denial, server validation |
| `tests/09-security-integrity.spec.ts` | PBKDF2 password hashing + unique salts, registration/login server validation, tampered token rejection, security headers, HTTPS-only exposure, full anonymous/member/IDOR authorization matrix, NUL-byte 400 handling, concurrent multi-user comment writes |

Every browser page opened through the fixtures collects `console.warning`, `console.error` and
uncaught `pageerror` events; any finding fails the test teardown. The only allowed exception is the
browser-level `401` resource log intentionally produced by the wrong-password login test.

## Layout

- `playwright.config.ts` — single worker, Chromium, traces/screenshots/videos on failure, list + HTML + JSON reporters.
- `global-setup.ts` — stack readiness check, fixture accounts, admin promotion, reusable state.
- `tests/fixtures.ts` — authenticated context factory, console guard, API/DB/Compose helpers.
- `tests/*.spec.ts` — requirement-mapped tests.
- `REPORT.md` — requirement traceability matrix, findings fixed and latest results.

Artifacts are written to `test-results/` and `playwright-report/` (both gitignored).
