# AGENTS.md

This file provides guidance for coding agents working in this repository.

## Package Overview

`@norsktest/yredis` (`yredis`) is a TypeScript port of Python's `dkredis` (`/srv/lib/core/dkredis`), built on `node-redis` (`redis`) and `redis-om` (`redis-om-node`). It provides convenience helpers for JSON value storage, Redis hashes, optimistic-locking atomic updates, distributed locking primitives, a Redis-backed object cache, and `redis-om` schema/repository wiring.

## Scope

### In scope

- Core Redis helpers (`connect`, `with_connection`, `set_val`, `get_val`, `pop_val`, `set_dict`, `get_dict`, `update`, `setmax`, `setmin`, `remove`, `remove_if`, `mhkeyget`, `Timeout`).
- Distributed locking primitives (`fetch_lock`, `acquire_fetch_lock`, `rate_limiting_lock`, `mutex`, `acquire_mutex`) using Python `dkredis`-compatible key prefixes.
- Redis-backed JSON cache (`RedisCache`, `cache`, `cached`, `DoesNotExist`).
- Thin `redis-om` integration (`create_repository`, `connect_om`, and re-exported `Schema`, `Repository`, `OmClient`, `EntityId`, `EntityKeyName`).
- Utility helpers (`now`, `later`, `unique_id`, `is_valid_identifier`, `convert_to_bytes`, `sleep`).

### Out of scope

- Python `pickle` wire serialization (replaced by JSON).
- Django-specific facades from `dkredis/rediscache.py` (`djangocache`, `Cached` model mixin).

## Commands

```bash
# Install dependencies
pnpm install

# Build TypeScript to dist/
pnpm build

# Typecheck without emitting
pnpm typecheck

# Run full test suite (requires Redis on localhost:6379)
pnpm test

# Run fast tests only (excludes sleep-based lock timing tests)
pnpm test:fast

# Run tests with coverage
pnpm test:coverage

# Build compiled API docs into docs/ (published to GitHub Pages)
pnpm docs:build

# Format and verify formatting against STYLEGUIDE.md / rainbow.yaml
pnpm format
pnpm format:check
```

Tests require a running Redis instance on `localhost:6379` (configurable via `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`). On Windows with WSL, start it with `/srv/bin/start-redis.bat` if needed.

## Architecture

### Key modules

- **`src/yredis.ts`** — Core `node-redis` wrapper. `connect()` reads `REDIS_HOST`, `REDIS_PORT`, and `REDIS_PASSWORD` from `process.env` (defaulting to `localhost:6379`) and returns a connected `RedisClient`. `with_connection(cn, fn)` reuses caller-supplied connections without closing them, or opens and cleanly closes a temporary connection when `cn` is omitted. Provides `set_val`/`get_val`/`pop_val` (JSON), `set_dict`/`get_dict` (Redis hashes), `update` (`WATCH`/`MULTI`/`EXEC` via `executeIsolated` with `WatchError` retry), `setmax`/`setmin`, `remove`, `remove_if` (atomic Lua conditional delete), `mhkeyget`, and `Timeout`.
- **`src/locks.ts`** — Distributed locking primitives:
  - `fetch_lock(apiname, fn, options)` / `acquire_fetch_lock(apiname, options)` — prevents thundering-herd on cache misses using `SET key token EX timeout NX` and atomic Lua `remove_if` on release. Supports callback style and `await using` (`Symbol.asyncDispose`).
  - `rate_limiting_lock(resources, seconds, cn)` — sets multiple keys atomically with `MSETNX` and applies TTLs in a `MULTI` pipeline.
  - `mutex(name, fn, options)` / `acquire_mutex(name, options)` — polling mutex using `SETNX` / `GETSET` with expiry-based recovery and `Timeout`.
- **`src/redis-cache.ts`** — JSON object cache (`RedisCache` / default `cache` instance, `DoesNotExist`) and `cached()` function wrapper.
- **`src/om.ts`** — `redis-om` integration: `create_repository(schema, cn)`, `connect_om(options)`, plus re-exports of `Schema`, `Repository`, `OmClient`, `EntityId`, `EntityKeyName`, and core types.
- **`src/utils.ts`** — Small helpers: `now()`, `later(n)`, `unique_id(fast)`, `is_valid_identifier(s)`, `convert_to_bytes(val)`, `sleep(seconds)`.
- **`src/index.ts`** — Barrel entrypoint re-exporting the public API.

### Cross-language interoperability with Python `dkredis`

- Lock key prefixes match Python `dkredis` verbatim so Python and TypeScript processes share locks against the same Redis instance:
  - Fetch locks: `dkredis:fetchlock:<apiname>`
  - Mutexes: `dkredis:mutex:<name>`
  - Rate-limiting locks: `rl-lock.<resource>`
  - Object cache keys: `obj-cache:<md5>`
- Note on values: `set_val`/`get_val`/`pop_val` and `cache` use JSON serialization, whereas Python `dkredis`'s `set_pyval`/`cache` use `pickle` protocol 1. Values stored by `set_val`/`cache` are not wire-compatible with Python pickle values; raw strings, hashes (`set_dict`/`get_dict`), and locks are directly interoperable.
- Note on `mutex` unlock: Python `dkredis` had an inverted expiry check (`expire < now()`); `yredis` checks `now() < expire` so unlocking releases active locks without deleting a lock that already expired and was acquired by another process.

### Dependencies and version alignment

- `redis` is pinned to `^4.7.1` to match `redis-om@^0.4.7`'s dependency (`redis: ^4.6.4`). Keep both on compatible major versions so `connect()`'s `RedisClient` remains directly type-compatible with `new Repository(schema, cn)` and `OmClient.use(cn)` without type casts.
- `node-redis` v4 uses RESP2 by default, matching `dkredis`'s `protocol=2` compatibility with older Redis servers.
- `redis-om` `HASH` CRUD (`save`, `fetch`, `remove`, `expire`) works on plain Redis. `JSON` schemas require RedisJSON, and `.createIndex()`/`.search()` require RediSearch (Redis Stack).

## Code Style and Formatting

Follow [STYLEGUIDE.md](./STYLEGUIDE.md) strictly:

- 4-space indentation, LF line endings, single quotes, no unnecessary semicolons.
- `snake_case` for variables, functions, and methods (except where external libraries/JS runtime dictate camelCase, e.g., `node-redis` command names or `toString()`).
- `PascalCase` for classes, interfaces, and types; `UPPER_SNAKE_CASE` for constants; `kebab-case` for file names.
- Keep functions short (< 50 lines, ideally < 30 lines) and document public APIs with JSDoc.
- Always run `pnpm format` (uses `rainbow-fmt` with `rainbow.yaml`) and `pnpm build` + `pnpm test` before finishing changes.
