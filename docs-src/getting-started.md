# Getting Started

`yredis` is a TypeScript interface to Redis built on `node-redis` and `redis-om`, ported from Python's `dkredis`.

## Installation

```bash
pnpm add @norsktest/yredis
```

## Connection & Environment Variables

`connect()` reads environment variables when explicit options are not supplied:

| Environment Variable | Default     | Description               |
| -------------------- | ----------- | ------------------------- |
| `REDIS_HOST`         | `localhost` | Redis server hostname     |
| `REDIS_PORT`         | `6379`      | Redis server port         |
| `REDIS_PASSWORD`     | *(none)*    | Optional Redis password   |

```ts
import { connect, get_val, set_val } from '@norsktest/yredis'

const cn = await connect()
await set_val('session:1', { user: 'alice', role: 'admin' }, 300, cn)
const session = await get_val<{ user: string; role: string }>('session:1', cn)
await cn.quit()
```

### Automatic connection management

Every helper accepts an optional `cn` argument. When `cn` is omitted, `with_connection()` opens a short-lived connection and closes it automatically in `finally`:

```ts
import { get_val, set_val } from '@norsktest/yredis'

await set_val('greeting', 'hello', 60)
const val = await get_val<string>('greeting')
```

Pass an existing `cn` whenever executing multiple operations in sequence to reuse a single socket.
