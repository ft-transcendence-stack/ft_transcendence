SHELL := /bin/sh

COMPOSE ?= docker compose
NPM ?= npm
DOTNET_IMAGE ?= mcr.microsoft.com/dotnet/sdk:10.0

# Resolve the published HTTPS port from .env (fallback: 8443).
HTTPS_PORT := $(shell sed -n 's/^HTTPS_PORT=//p' .env 2>/dev/null | tail -n1)
HTTPS_PORT := $(if $(strip $(HTTPS_PORT)),$(strip $(HTTPS_PORT)),8443)
BASE_URL ?= https://localhost:$(HTTPS_PORT)

.DEFAULT_GOAL := all
.PHONY: all help env build up start down down-v restart re stop logs ps \
	cert test test-all check test-backend test-frontend lint frontend-build \
	test-smoke test-qa qa-browser test-environment test-database test-e2e \
	backup clean fclean

all: up ## Build and start the full stack (default target)

help: ## Show this help.
	@awk 'BEGIN {FS = ":.*## "; printf "Usage:\n  make [target]\n\nTargets:\n"} /^[a-zA-Z0-9_.-]+:.*## / {printf "  %-20s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

env: ## Create .env from .env.example and generate missing secrets.
	@if [ ! -f .env ]; then \
		cp .env.example .env; \
		echo "Created .env from .env.example"; \
	fi
	@if ! grep -Eq '^POSTGRES_PASSWORD=.+' .env; then \
		pw=$$(openssl rand -hex 24); \
		awk -v val="$$pw" '/^POSTGRES_PASSWORD=/ && !done { print "POSTGRES_PASSWORD=" val; done=1; next } { print } END { if (!done) print "POSTGRES_PASSWORD=" val }' .env > .env.tmp; \
		mv .env.tmp .env; \
		echo "Generated POSTGRES_PASSWORD in .env"; \
	fi
	@if ! grep -Eq '^JWT_SECRET_KEY=.+' .env; then \
		jwt=$$(openssl rand -hex 32); \
		awk -v val="$$jwt" '/^JWT_SECRET_KEY=/ && !done { print "JWT_SECRET_KEY=" val; done=1; next } { print } END { if (!done) print "JWT_SECRET_KEY=" val }' .env > .env.tmp; \
		mv .env.tmp .env; \
		echo "Generated JWT_SECRET_KEY in .env"; \
	fi

build: env ## Build all Docker images.
	$(COMPOSE) build

up: env ## Build and start the stack, waiting for health checks.
	$(COMPOSE) up --build -d --wait

start: env ## Start existing images, waiting for health checks.
	$(COMPOSE) up -d --wait

stop: ## Stop running containers without removing them.
	$(COMPOSE) stop

down: ## Stop and remove containers and the network (keeps volumes).
	$(COMPOSE) down --remove-orphans

down-v: ## Remove containers, network, and data volumes (destructive).
	$(COMPOSE) --profile recovery down -v --remove-orphans

restart: ## Restart all running containers.
	$(COMPOSE) restart

re: down up ## Recreate the stack from scratch (keeps volumes).

logs: ## Follow logs from all services.
	$(COMPOSE) logs -f --tail=100

ps: ## Show container status and published ports.
	$(COMPOSE) ps

cert: ## Export the Nginx self-signed certificate to ./localhost.crt.
	$(COMPOSE) cp proxy:/etc/nginx/tls/localhost.crt ./localhost.crt

backup: ## Run and verify a database backup immediately.
	$(COMPOSE) exec -T backup database-backup

frontend/node_modules/.package-lock.json: frontend/package-lock.json
	$(NPM) --prefix frontend ci --no-audit --no-fund

qa/node_modules/.package-lock.json: qa/package-lock.json
	$(NPM) --prefix qa ci --no-audit --no-fund

test: test-backend test-frontend ## Run backend and frontend unit tests.

test-backend: ## Run backend xUnit tests in the .NET SDK container.
	docker run --rm -v "$(CURDIR)/backend:/src" -w /src $(DOTNET_IMAGE) dotnet test OnBoardMe.sln --nologo -v minimal

test-frontend: frontend/node_modules/.package-lock.json ## Run frontend Vitest tests.
	$(NPM) --prefix frontend test

lint: frontend/node_modules/.package-lock.json ## Lint the frontend.
	$(NPM) --prefix frontend run lint

frontend-build: frontend/node_modules/.package-lock.json ## Build the frontend production bundle.
	$(NPM) --prefix frontend run build

check: test lint frontend-build ## Run unit tests, lint, and frontend build.

test-smoke: cert frontend/node_modules/.package-lock.json ## Run smoke checks against the running stack.
	NODE_EXTRA_CA_CERTS="$(CURDIR)/localhost.crt" SMOKE_BASE_URL="$(BASE_URL)" $(NPM) --prefix frontend run test:smoke

qa-browser: qa/node_modules/.package-lock.json ## Install Chromium for the Playwright QA suite.
	cd qa && ./node_modules/.bin/playwright install chromium

test-qa: qa-browser ## Run the Playwright acceptance suite against the running stack.
	QA_BASE_URL="$(BASE_URL)" $(NPM) --prefix qa test

test-environment: frontend/node_modules/.package-lock.json ## Run isolated Nginx/API/SignalR environment suite.
	cd frontend && ./node_modules/.bin/playwright install chromium --only-shell
	$(NPM) --prefix frontend run test:environment

test-database: frontend/node_modules/.package-lock.json ## Run isolated migrations/backup/restore suite.
	cd frontend && ./node_modules/.bin/playwright install chromium --only-shell
	$(NPM) --prefix frontend run test:database

test-e2e: frontend/node_modules/.package-lock.json ## Run isolated browser end-to-end suite.
	cd frontend && ./node_modules/.bin/playwright install chromium --only-shell
	$(NPM) --prefix frontend run test:e2e

test-all: test test-smoke test-qa test-environment test-database test-e2e ## Run every test suite (requires running stack; slow).

clean: ## Remove local build/test artifacts (keeps containers and .env).
	rm -rf frontend/dist qa/test-results qa/playwright-report qa/.state localhost.crt .local

fclean: clean down-v ## Remove containers, volumes, artifacts, and node_modules (keeps .env).
	rm -rf frontend/node_modules qa/node_modules
