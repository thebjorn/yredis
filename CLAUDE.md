# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

See [AGENTS.md](./AGENTS.md) for full architecture, commands, interoperability notes, and scope.
See [STYLEGUIDE.md](./STYLEGUIDE.md) for code style and naming conventions (`snake_case` functions/variables, 4-space indent, single quotes, `kebab-case` files, `rainbow-fmt` formatting).

## Quick Reference

```bash
pnpm build          # Compile TypeScript to dist/
pnpm typecheck      # Typecheck without emitting
pnpm test           # Run all tests (requires Redis on localhost:6379)
pnpm test:fast      # Run tests without sleep-based timing tests
pnpm docs:build     # Compile TypeDoc HTML documentation into docs/
pnpm format         # Format with rainbow-fmt
pnpm format:check   # Verify formatting
```

Keep `redis` (`^4.7.1`) aligned with `redis-om` (`^0.4.7`) so `connect()`'s `RedisClient` stays directly type-compatible with `redis-om` `Repository` and `OmClient`.
