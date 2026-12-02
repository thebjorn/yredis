/**
 * Core Redis interface built on `node-redis`.
 */

import { createClient, WatchError } from 'redis'

export const DEFAULT_HOST = 'localhost'
export const DEFAULT_PORT = 6379

export const REMOVE_IF_SCRIPT = `
    if redis.call('GET', KEYS[1]) == ARGV[1] then
        return redis.call('DEL', KEYS[1])
    else
        return 0
    end
`

/**
 * A connected `node-redis` client (compatible with `redis-om`).
 */
export type RedisClient = ReturnType<typeof createClient>

/**
 * Connection options for {@link connect}.
 */
export interface ConnectOptions {
    host?: string
    port?: number
    db?: number
    password?: string
    url?: string
}

/**
 * Error thrown when a lock or operation timeout limit is exceeded.
 */
export class Timeout extends Error {
    readonly retry: number

    constructor(retry = 0, message = 'A timeout limit was exceeded.') {
        super(message)
        this.name = 'Timeout'
        this.retry = retry
    }
}

/**
 * Connect to Redis and return a ready `node-redis` client.
 *
 * Reads `REDIS_HOST`, `REDIS_PORT`, and `REDIS_PASSWORD` from the environment
 * when not provided in `options`.
 */
export async function connect(options: ConnectOptions = {}): Promise<RedisClient> {
    const host = options.host ?? process.env.REDIS_HOST ?? DEFAULT_HOST
    const env_port = process.env.REDIS_PORT ? Number(process.env.REDIS_PORT) : DEFAULT_PORT
    const port = options.port ?? env_port
    const database = options.db ?? 0
    const password = options.password ?? process.env.REDIS_PASSWORD

    const client = options.url
        ? createClient({ url: options.url, database, password })
        : createClient({
            socket: { host, port },
            database,
            password,
        })

    client.on('error', () => {
        // Prevent unhandled EventEmitter errors; command promises reject directly.
    })

    await client.connect()
    return client
}

/**
 * Execute `fn` with the supplied connection, or open and close a temporary
 * connection when `cn` is omitted.
 */
export async function with_connection<T>(
    cn: RedisClient | undefined,
    fn: (r: RedisClient) => Promise<T>,
): Promise<T> {
    if (cn) {
        return await fn(cn)
    }

    const r = await connect()
    try {
        return await fn(r)
    } finally {
        await r.quit().catch(() => {
            r.disconnect()
        })
    }
}

/**
 * Atomically update `key` with the result of `fn` using `WATCH`/`MULTI`/`EXEC`
 * optimistic locking, retrying on {@link WatchError}.
 */
export async function update<T = string>(
    key: string,
    fn: (val: string | null) => T | Promise<T>,
    cn?: RedisClient,
): Promise<T> {
    return await with_connection(cn, async (r) => {
        const run_tx = async (client: RedisClient): Promise<T> => {
            while (true) {
                try {
                    await client.watch(key)
                    const current = await client.get(key)
                    const new_val = await fn(current)
                    const stored = Buffer.isBuffer(new_val) ? new_val : String(new_val)
                    await client.multi().set(key, stored).exec()
                    if (Buffer.isBuffer(new_val)) {
                        return new_val.toString('utf-8') as unknown as T
                    }
                    return new_val
                } catch (err) {
                    if (err instanceof WatchError) {
                        continue
                    }
                    throw err
                }
            }
        }

        if (typeof r.executeIsolated === 'function') {
            return await r.executeIsolated(run_tx)
        }
        return await run_tx(r)
    })
}

/**
 * Atomically update `key` with `max(r[key], val)` and return the resulting
 * maximum value.
 */
export async function setmax(key: string, val: string | Buffer, cn?: RedisClient): Promise<
    string
> {
    const target = Buffer.isBuffer(val) ? val.toString('utf-8') : val
    return await update(
        key,
        (current) => (current === null || target > current ? target : current),
        cn,
    )
}

/**
 * Atomically update `key` with `min(r[key], val)` and return the resulting
 * minimum value.
 */
export async function setmin(key: string, val: string | Buffer, cn?: RedisClient): Promise<
    string
> {
    const target = Buffer.isBuffer(val) ? val.toString('utf-8') : val
    return await update(
        key,
        (current) => (current === null || target < current ? target : current),
        cn,
    )
}

/**
 * Store any JSON-serializable value in Redis with an optional TTL in seconds.
 */
export async function set_val(key: string, val: unknown, secs?: number, cn?: RedisClient): Promise<
    void
> {
    await with_connection(cn, async (r) => {
        const payload = JSON.stringify(val)
        if (secs === undefined) {
            await r.set(key, payload)
        } else {
            await r.setEx(key, secs, payload)
        }
    })
}

/**
 * Retrieve and JSON-parse a value from Redis.
 *
 * Returns `missing_value` (default `null`) when the key does not exist.
 */
export async function get_val<T = unknown>(key: string, cn?: RedisClient): Promise<T | null>
export async function get_val<T = unknown, D = null>(
    key: string,
    cn: RedisClient | undefined,
    missing_value: D,
): Promise<T | D>
export async function get_val<T = unknown, D = null>(
    key: string,
    cn?: RedisClient,
    missing_value: D = null as D,
): Promise<T | D> {
    return await with_connection(cn, async (r) => {
        const raw = await r.get(key)
        if (raw === null) {
            return missing_value
        }
        return JSON.parse(raw) as T
    })
}

/**
 * Retrieve a JSON-serialized value and delete the key from Redis.
 */
export async function pop_val<T = unknown>(key: string, cn?: RedisClient): Promise<T | null> {
    return await with_connection(cn, async (r) => {
        const val = await get_val<T>(key, r)
        await r.del(key)
        return val
    })
}

/**
 * Remove a key from Redis.
 */
export async function remove(key: string, cn?: RedisClient): Promise<void> {
    await with_connection(cn, async (r) => {
        await r.del(key)
    })
}

/**
 * Atomically remove `key` only if its current value equals `val` (via Lua).
 *
 * Returns `1` if the key was deleted, or `0` otherwise.
 */
export async function remove_if(key: string, val: string | Buffer, cn?: RedisClient): Promise<
    number
> {
    const expected = Buffer.isBuffer(val) ? val.toString('utf-8') : val
    return await with_connection(cn, async (r) => {
        const res = await r.eval(REMOVE_IF_SCRIPT, {
            keys: [key],
            arguments: [expected],
        })
        return Number(res)
    })
}

/**
 * Store a string-valued dictionary as a Redis hash with an optional TTL.
 */
export async function set_dict(
    key: string,
    dict_val: Record<string, string | number>,
    secs?: number,
    cn?: RedisClient,
): Promise<void> {
    await with_connection(cn, async (r) => {
        await r.hSet(key, dict_val)
        if (secs !== undefined) {
            await r.expire(key, secs)
        }
    })
}

/**
 * Return a Redis hash as a plain object with UTF-8 string keys and values.
 */
export async function get_dict(key: string, cn?: RedisClient): Promise<Record<string, string>> {
    return await with_connection(cn, async (r) => {
        const raw = await r.hGetAll(key)
        return Object.assign({}, raw)
    })
}

/**
 * Fetch a single `field` from all Redis hashes matching `key_pattern`.
 */
export async function mhkeyget(key_pattern: string, field: string, cn?: RedisClient): Promise<
    Record<string, string | null>
> {
    return await with_connection(cn, async (r) => {
        const result: Record<string, string | null> = {}
        const hashes = await r.keys(key_pattern)
        for (const hash_key of hashes) {
            result[hash_key] = (await r.hGet(hash_key, field)) ?? null
        }
        return result
    })
}
