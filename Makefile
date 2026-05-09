# Aurora Realtime — local dev convenience targets.
# All compose commands run from the monorepo root so paths resolve cleanly.

COMPOSE := docker compose --project-directory . \
	-f infrastructure/compose/docker-compose.yml \
	-f infrastructure/compose/docker-compose.dev.yml

.PHONY: help dev up down logs ps build rebuild exec sh psql redis-cli migrate db-generate db-studio clean nuke

help:
	@echo "Aurora Realtime — make targets"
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

dev: up
up:
	@test -f .env || (echo "Missing .env — copy from .env.example" && exit 1)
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
