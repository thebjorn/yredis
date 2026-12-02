# Distributed Locking & Interoperability

`yredis` implements the three locking primitives from Python `dkredis` using identical Redis key prefixes so Python and TypeScript processes can coordinate against the same Redis instance.

| Primitive            | Key Prefix           | Mechanism                                |
| -------------------- | -------------------- | ---------------------------------------- |
| `fetch_lock`         | `dkredis:fetchlock:` | `SET key token EX timeout NX` + Lua DEL  |
| `mutex`              | `dkredis:mutex:`     | Polling `SETNX` / `GETSET` with expiry   |
| `rate_limiting_lock` | `rl-lock.`           | Atomic `MSETNX` + `MULTI` `EXPIRE`       |

## `fetch_lock` (thundering-herd protection)

Use `fetch_lock` when an expensive cache entry expires so only one worker refreshes it while concurrent callers wait for the refreshed cache entry:

```ts
import { cache, fetch_lock, sleep } from '@norsktest/yredis'

export async function get_weather() {
    const cached_val = await cache.get_value('weather', null)
    if (cached_val !== null) return cached_val

    return await fetch_lock(
        'weatherapi',
        async (should_fetch) => {
            if (should_fetch) {
                const fresh = await fetch_remote_weather()
                await cache.put('weather', fresh, 60)
                return fresh
            }
            await sleep(1)
            return await cache.get_value('weather', null)
        },
        { timeout: 10 },
    )
}
```

Both `fetch_lock` and `mutex` also expose explicit disposable handles (`acquire_fetch_lock`, `acquire_mutex`) supporting `await using`:

```ts
import { acquire_fetch_lock } from '@norsktest/yredis'

await using lock = await acquire_fetch_lock('weatherapi', { timeout: 10 })
if (lock.should_fetch) {
    // refresh cache; lock is released automatically when leaving scope
}
```

## `rate_limiting_lock`

Locks one or more resources atomically with `MSETNX` for a cooldown window:

```ts
import { rate_limiting_lock } from '@norsktest/yredis'

if (await rate_limiting_lock(['smtp.example.com'], 15)) {
    await send_email()
}
```

## `mutex`

Polls until exclusive access is granted or `timeout` seconds elapse (throwing `Timeout`):

```ts
import { mutex, Timeout } from '@norsktest/yredis'

try {
    await mutex(
        'billing_sync',
        async () => {
            await run_sync()
        },
        { seconds: 30, timeout: 60, wait_secs: 2 },
    )
} catch (err) {
    if (err instanceof Timeout) {
        // another worker held the lock past our timeout
    }
    throw err
}
```
