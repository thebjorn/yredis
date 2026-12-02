# yredis

[![CI](https://github.com/thebjorn/yredis/actions/workflows/ci.yml/badge.svg)](https://github.com/thebjorn/yredis/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-github%20pages-blue)](https://thebjorn.github.io/yredis/)
[![codecov](https://codecov.io/gh/thebjorn/yredis/branch/master/graph/badge.svg)](https://codecov.io/gh/thebjorn/yredis)
[![npm version](https://img.shields.io/npm/v/%40norsktest%2Fyredis)](https://www.npmjs.com/package/@norsktest/yredis)
[![Socket Badge](https://badge.socket.dev/npm/package/@norsktest/yredis)](https://badge.socket.dev/npm/package/@norsktest/yredis)
[![downloads](https://img.shields.io/npm/dt/%40norsktest%2Fyredis)](https://www.npmjs.com/package/@norsktest/yredis)

TypeScript interface to Redis (port of Python [`dkredis`](https://github.com/datakortet/dkredis)), built on [`node-redis`](https://github.com/redis/node-redis) and [`redis-om`](https://github.com/redis/redis-om-node).

Provides convenience helpers for storing JSON values, working with Redis hashes, performing optimistic-locking atomic updates, managing distributed locks (key-compatible with Python `dkredis`), caching function results, and wiring `redis-om` repositories.

## Installation

```bash
pnpm add @norsktest/yredis
```

## Usage

### Connecting

```ts
import { connect } from '@norsktest/yredis'

const cn = await connect()
await cn.set('foo', 'bar')
await cn.get('foo')
await cn.del('foo')
await cn.quit()
```

`connect()` reads `REDIS_HOST`, `REDIS_PORT`, and `REDIS_PASSWORD` from the environment, defaulting to `localhost:6379`.

All module-level helpers accept an optional `cn` connection argument. When `cn` is omitted, a temporary connection is opened and automatically closed after the call. Pass an existing `cn` when performing multiple operations to avoid repeated reconnects.

### Storing JSON values

```ts
import { get_val, pop_val, set_val } from '@norsktest/yredis'

await set_val('mykey', { answer: 42 }, 300) // expires in 5 minutes
await get_val<{ answer: number }>('mykey')  // { answer: 42 }
await pop_val<{ answer: number }>('mykey')  // { answer: 42 }, then deletes key
```

### Dict / hash operations

```ts
import { get_dict, set_dict } from '@norsktest/yredis'

await set_dict('user:1', { name: 'Alice', role: 'admin' }, 600)
await get_dict('user:1') // { name: 'Alice', role: 'admin' }
```

### Atomic updates and conditional delete

`update()` uses `WATCH`/`MULTI`/`EXEC` optimistic locking and retries automatically on `WatchError`:

```ts
import { connect, remove_if, setmax, setmin, update } from '@norsktest/yredis'

const cn = await connect()
await cn.set('counter', '40')
await update('counter', (val) => Number(val) + 2, cn) // 42

await setmax('highscore', '100', cn)
await setmin('lowscore', '5', cn)

await remove_if('mykey', 'expected_value', cn) // atomic Lua GET + DEL
await cn.quit()
```

### Locking primitives

Lock keys use the same prefixes as Python `dkredis` (`dkredis:fetchlock:`, `dkredis:mutex:`, `rl-lock.`) for cross-language lock interoperability.

**`fetch_lock`** — prevents thundering-herd on cache misses. Only one caller receives `true` and fetches fresh data; others receive `false` and should wait on stale cache:

```ts
import { cache, fetch_lock, sleep } from '@norsktest/yredis'

const data = await fetch_lock(
    'weatherapi',
    async (should_fetch) => {
        if (should_fetch) {
            const fresh = await call_external_api()
            await cache.put('weather', fresh, 60)
            return fresh
        }
        await sleep(1)
        return await cache.get_value('weather', null)
    },
    { timeout: 10 },
)
```

`acquire_fetch_lock` is also available for `await using` (`Symbol.asyncDispose`):

```ts
import { acquire_fetch_lock } from '@norsktest/yredis'

await using lock = await acquire_fetch_lock('weatherapi', { timeout: 10 })
if (lock.should_fetch) {
    // fetch and populate cache
}
```

**`rate_limiting_lock`** — sets multiple keys atomically with `MSETNX` to enforce a per-resource cooldown:

```ts
import { rate_limiting_lock } from '@norsktest/yredis'

if (await rate_limiting_lock(['smtp.example.com'], 15)) {
    await send_email()
}
```

**`mutex`** — polling mutex using `SETNX` / `GETSET` with expiry-based recovery:

```ts
import { mutex } from '@norsktest/yredis'

await mutex('mylock', async () => {
    // mutual exclusion zone
}, { seconds: 30, timeout: 60 })
```

### Multi-hash field lookup

```ts
import { mhkeyget } from '@norsktest/yredis'

await mhkeyget('lock.*', 'x')
// { 'lock.a': '1', 'lock.b': '2', 'lock.c': '3' }
```

### Object cache and `cached()` wrapper

```ts
import { cache, cached, DoesNotExist } from '@norsktest/yredis'

try {
    const val = await cache.get('expensive:key')
} catch (err) {
    if (err instanceof DoesNotExist) {
        await cache.put('expensive:key', { ok: true }, 300)
    }
}

const get_user_privileges = cached(
    async (username: string) => fetch_privileges(username),
    {
        cache_key: (username) => `user_privileges_${username}`,
        timeout: 3600,
    },
)
```

### `redis-om` integration

`yredis` wires `connect()` directly to `redis-om` (`Schema`, `Repository`, `OmClient`):

```ts
import { connect, create_repository, EntityId, Schema } from '@norsktest/yredis'

const person_schema = new Schema(
    'person',
    {
        name: { type: 'string' },
        age: { type: 'number' },
    },
    { dataStructure: 'HASH' },
)

const cn = await connect()
const repo = create_repository(person_schema, cn)

const saved = await repo.save({ name: 'Alice', age: 34 })
const fetched = await repo.fetch(saved[EntityId]!)

await cn.quit()
```

> Note: `HASH` repositories (`save`, `fetch`, `remove`, `expire`) work on plain Redis. `JSON` schemas require RedisJSON, and `.createIndex()` / `.search()` require RediSearch (Redis Stack).

## Requirements

- Node.js >= 20
- A running Redis server (`localhost:6379` by default)

## License

MIT
