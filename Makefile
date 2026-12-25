# signal-stickers — make Signal stickers from pictures, GIFs and Telegram packs, in the browser.
#
#   make setup    install dependencies and the Playwright browsers
#   make run      start the dev server
#   make check    everything to pass before a push
#   make deploy   publish the Telegram Worker to Cloudflare

SHELL   := /bin/bash
BROWSER ?= chromium webkit

.DEFAULT_GOAL := help
.PHONY: help setup run run-worker build site test test-e2e lint fmt check deploy release

help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

setup: ## Install dependencies, browsers and the pre-push hook
	pnpm install --frozen-lockfile
	pnpm exec playwright install chromium webkit
	git config core.hooksPath .githooks

run: ## Start the dev server
	pnpm exec vite

run-worker: ## Run the Telegram Worker locally (needs BOT_TOKEN in .dev.vars)
	mise exec -- wrangler dev --port 5297 --var ALLOWED_ORIGIN:*

build: ## Production build into build/site
	pnpm exec vite build

site: build ## GitHub Pages site (same as build)

test: ## Unit tests
	pnpm exec vitest run

test-e2e: ## Browser tests; BROWSER="chromium" runs one engine
	pnpm exec playwright test $(addprefix --project=,$(BROWSER))

lint: ## Formatting and types (here and in pre-push, not in CI)
	pnpm exec prettier --check .
	pnpm exec tsc
	@git diff --quiet HEAD && git rev-parse 'HEAD^{tree}' >"$$(git rev-parse --git-path lint-ok)" || true

fmt: ## Format in place
	pnpm exec prettier --write .

check: lint test test-e2e ## Everything to pass before a push

deploy: check ## Publish the Telegram Worker to Cloudflare (needs wrangler login)
	mise exec -- wrangler deploy

release: check deploy ## Everything that ships from this Mac; the site ships from CI
