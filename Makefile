# Aurora Realtime — local dev convenience targets.
# All compose commands run from the monorepo root so paths resolve cleanly.

# Default to prod-target images (no host bind-mounts). On macOS, layering
# named volumes over bind-mounts hits a known Docker Desktop quirk that
# refuses to create the mountpoint. Use `make dev-up` if you need the
# hot-reload variant.
COMPOSE := docker compose --project-directory . \
	-f infrastructure/compose/docker-compose.yml

COMPOSE_DEV := docker compose --project-directory . \
	-f infrastructure/compose/docker-compose.yml \
	-f infrastructure/compose/docker-compose.dev.yml

COMPOSE_PROD := docker compose --project-directory . \
	--env-file .env.production \
	-f infrastructure/compose/docker-compose.yml \
	-f infrastructure/compose/docker-compose.prod.yml

.PHONY: help dev up down logs ps build rebuild exec sh psql redis-cli migrate db-generate db-studio clean nuke prod-bootstrap prod-up prod-down prod-logs prod-build demo demo-activity demo-stop dev-up dev-down install doctor support-bundle reset preset chaos verify-phase8

help:
	@echo "Aurora Realtime — make targets"
	@echo "  --- plug & play ---"
	@echo "  make install           one-shot setup: env + build + up + first-run report"
	@echo "  make doctor            healthcheck the running stack + remediations"
	@echo "  make support-bundle    capture state for triage (zip)"
	@echo "  make chaos             run a chaos scenario (ARGS=\"--scenario=…\")"
	@echo "  make reset             stop + drop volumes + .demo.json (full clean slate)"
	@echo "  make preset NAME=dev   swap .env to a preset (dev|staging|production)"
	@echo "  --- regular ops ---"
	@echo "  make dev               start the full stack (detached)"
	@echo "  make up                alias for dev"
	@echo "  make down              stop the stack"
	@echo "  make logs              tail all logs"
	@echo "  make logs SERVICE=api  tail one service"
	@echo "  make ps                list services"
	@echo "  make build             build images"
	@echo "  make rebuild           build --no-cache"
	@echo "  make exec SERVICE=api CMD=\"pnpm db:migrate\""
	@echo "  make sh SERVICE=api    open a shell"
	@echo "  make psql              open psql in the postgres container"
	@echo "  make redis-cli         open redis-cli"
	@echo "  make migrate           apply Drizzle migrations"
	@echo "  make db-generate       regenerate migrations from the Drizzle schema"
	@echo "  make db-studio         launch Drizzle Studio"
	@echo "  make clean             stop and remove volumes"
	@echo "  make nuke              clean + prune images"
	@echo "  --- hot-reload variant ---"
	@echo "  make dev-up            mount source for live edits (slower on macOS)"
	@echo "  make dev-down          stop the dev variant"
	@echo "  --- demo / sandbox ---"
	@echo "  make demo              seed + open reference apps + show URLs"
	@echo "  make demo-activity     spin up synthetic viewers (in docker)"
	@echo "  make demo-stop         stop the activity simulator"
	@echo "  --- production self-hosted ---"
	@echo "  make prod-bootstrap    one-shot installer (env, secrets, migrations, services)"
	@echo "  make prod-up           start the production overlay"
	@echo "  make prod-down         stop the production overlay"
	@echo "  make prod-logs         tail prod logs"
	@echo "  make prod-build        rebuild prod images"

install:
	@./scripts/install/curl-installer.sh

doctor:
	@./scripts/doctor.sh

support-bundle:
	@./scripts/support-bundle.sh

reset:
	$(COMPOSE) down -v
	rm -f .demo.json
	@echo "✓ stack stopped, volumes dropped, .demo.json removed"

# usage: make preset NAME=dev|staging|production
preset:
	@./scripts/install/use-preset.sh $(NAME)

dev: up
up:
	@if [ ! -f .env ]; then \
	  echo "no .env — bootstrapping with the dev preset"; \
	  cp scripts/install/presets/dev.env .env; \
	  chmod 600 .env; \
	fi
	$(COMPOSE) up -d
	@$(COMPOSE) ps

down:
	$(COMPOSE) down

logs:
ifdef SERVICE
	$(COMPOSE) logs -f $(SERVICE)
else
	$(COMPOSE) logs -f
endif

ps:
	$(COMPOSE) ps

build:
	$(COMPOSE) build

rebuild:
	$(COMPOSE) build --no-cache

exec:
	$(COMPOSE) exec $(SERVICE) $(CMD)

sh:
	$(COMPOSE) exec $(SERVICE) sh

psql:
	$(COMPOSE) exec postgres psql -U $${POSTGRES_USER:-aurora} -d $${POSTGRES_DB:-aurora}

redis-cli:
	$(COMPOSE) exec redis redis-cli

migrate:
	$(COMPOSE) exec api pnpm --filter @aurora/db db:migrate

db-generate:
	$(COMPOSE) exec api pnpm --filter @aurora/db db:generate

db-studio:
	$(COMPOSE) exec api pnpm --filter @aurora/db db:studio

openapi:
	$(COMPOSE) exec api pnpm --filter @aurora/api openapi:export

seed-demo:
	pnpm seed:demo

clean:
	$(COMPOSE) down -v

nuke: clean
	docker system prune -f

dev-up:
	@test -f .env || (echo "Missing .env — copy from .env.example" && exit 1)
	$(COMPOSE_DEV) up -d
	@$(COMPOSE_DEV) ps

dev-down:
	$(COMPOSE_DEV) down

demo:
	@test -f .demo.json || pnpm seed:demo
	@echo ""
	@echo "  reference apps : http://localhost:5180/"
	@echo "    webinar       : http://localhost:5180/webinar/"
	@echo "    LMS           : http://localhost:5180/lms-classroom/"
	@echo "    support       : http://localhost:5180/support-widget/"
	@echo "    creator       : http://localhost:5180/creator-livestream/"
	@echo "  embed app      : http://localhost:5175/"
	@echo "  webhook insp.  : http://localhost:4040/"
	@echo "  operator cons. : http://localhost:3000/admin/"
	@echo ""
	@echo "  Append the URL params printed by \`pnpm seed:demo\` to any of the above."

# Run the activity simulator inside docker. Extra args go through ARGS=…
# Example: make demo-activity ARGS="--viewers=20 --duration=300"
demo-activity:
	$(COMPOSE) --profile demo run --rm activity $(ARGS)

demo-stop:
	$(COMPOSE) --profile demo stop activity || true
	$(COMPOSE) --profile demo rm -f activity || true

# Run a chaos scenario. Default: reconnect-storm. Pass ARGS="--scenario=all"
# to run every scenario sequentially.
chaos:
	pnpm --filter @licam/loadtest-chaos dev -- $(ARGS)

# Aggregate Phase 8 readiness check — verify + the chaos scenarios that
# don't require docker manipulation in CI. Skip redis-restart + worker-kill
# unless you opt in (those need privileged docker access).
verify-phase8:
	@echo "=== verify (format + lint + typecheck + tests) ==="
	pnpm verify
	@echo "=== chaos: reconnect-storm ==="
	$(MAKE) chaos ARGS="--scenario=reconnect-storm"
	@echo "=== chaos: ws-flap ==="
	$(MAKE) chaos ARGS="--scenario=ws-flap"
	@echo "=== doctor ==="
	$(MAKE) doctor

prod-bootstrap:
	./scripts/install/bootstrap.sh

prod-up:
	@test -f .env.production || (echo "Missing .env.production — run scripts/install/bootstrap.sh" && exit 1)
	$(COMPOSE_PROD) up -d
	@$(COMPOSE_PROD) ps

prod-down:
	$(COMPOSE_PROD) down

prod-logs:
ifdef SERVICE
	$(COMPOSE_PROD) logs -f $(SERVICE)
else
	$(COMPOSE_PROD) logs -f
endif

prod-build:
	$(COMPOSE_PROD) build
