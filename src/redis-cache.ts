/**
 * Object cache implementation using Redis as a backend.
 */

import { createHash } from 'node:crypto'

import { with_connection, type RedisClient } from './yredis.js'

export const CACHE_KEY_PREFIX = 'obj-cache:'
export const DEFAULT_CACHE_DURATION = 30 * 60

/**
 * Object representing a duration in seconds (compatible with custom duration
 * types or timedelta-like objects).
 */
export type DurationLike = { to_int: () => number } | { days?: number; seconds?: number }

/**
 * Error thrown by {@link RedisCache.get} when a key is not in the cache.
 */
export class DoesNotExist extends Error {
    constructor(message = 'Value not in cache (possibly due to expiration).') {
        super(message)
        this.name = 'DoesNotExist'
    }
}

/**
 * Serialize a value as JSON for storage in the Redis cache.
 */
export function cache_serialize(val: unknown): string {
    return JSON.stringify(val)
}

/**
 * Deserialize a JSON string retrieved from the Redis cache.
 */
export function cache_unserialize<T = unknown>(val: string): T {
    return JSON.parse(val) as T
}

/**
 * Normalize a duration argument to a positive integer number of seconds.
 */
function resolve_duration(duration?: number | DurationLike): number {
    let seconds: number

    if (duration === undefined) {
        seconds = DEFAULT_CACHE_DURATION
    } else if (typeof duration === 'number') {
        seconds = Math.trunc(duration)
    } else if ('to_int' in duration) {
        seconds = Math.trunc(duration.to_int())
    } else {
        const days = duration.days ?? 0
        const secs = duration.seconds ?? 0
        seconds = Math.trunc(days * 24 * 60 * 60 + secs)
    }

    if (!Number.isFinite(seconds) || seconds < 1) {
        throw new RangeError(`cache duration must be >= 1 second, got ${seconds}`)
    }
    return seconds
}

/**
 * Redis-backed JSON value cache.
 */
export class RedisCache {
    static readonly DoesNotExist = DoesNotExist
    readonly DoesNotExist = DoesNotExist

    private readonly default_cn?: RedisClient

    constructor(cn?: RedisClient) {
        this.default_cn = cn
    }

    /**
     * Compute the Redis key: `obj-cache:` + MD5 hex digest of serialized key.
     */
    redis_key(key: unknown): string {
        const serialized = cache_serialize(key)
        const digest = createHash('md5').update(serialized).digest('hex')
        return `${CACHE_KEY_PREFIX}${digest}`
    }

    /**
     * Ping the backing Redis server.
     */
    async ping(cn?: RedisClient): Promise<string> {
        return await with_connection(cn ?? this.default_cn, async (r) => {
            return await r.ping()
        })
    }

    /**
     * Remove `key` from the cache.
     */
    async remove(key: unknown, cn?: RedisClient): Promise<void> {
        await with_connection(cn ?? this.default_cn, async (r) => {
            await r.del(this.redis_key(key))
        })
    }

    /**
     * Store `value` under `key` for `duration` seconds (default 30 minutes).
     */
    async put(
        key: unknown,
        value: unknown,
        duration?: number | DurationLike,
        cn?: RedisClient,
    ): Promise<void> {
        const secs = resolve_duration(duration)
        const rkey = this.redis_key(key)
        const payload = cache_serialize(value)

        await with_connection(cn ?? this.default_cn, async (r) => {
            await r.set(rkey, payload, { EX: secs })
        })
    }

    /**
     * Fetch the raw serialized string stored under `key`, or `null` if missing.
     */
    async raw_get(key: unknown, cn?: RedisClient): Promise<string | null> {
        return await with_connection(cn ?? this.default_cn, async (r) => {
            return await r.get(this.redis_key(key))
        })
    }

    /**
     * Fetch and deserialize the value for `key`, throwing {@link DoesNotExist}
     * if missing or expired.
     */
    async get<T = unknown>(key: unknown, cn?: RedisClient): Promise<T> {
        const raw = await this.raw_get(key, cn)
        if (raw === null) {
            throw new DoesNotExist()
        }
        return cache_unserialize<T>(raw)
    }

    /**
     * Fetch the value for `key`, returning `default_value` (default `null`)
     * when missing or expired.
     */
    async get_value<T = unknown>(key: unknown, default_value?: null, cn?: RedisClient): Promise<
        T | null
    >
    async get_value<T = unknown, D = null>(
        key: unknown,
        default_value: D,
        cn?: RedisClient,
    ): Promise<T | D>
    async get_value<T = unknown, D = null>(
        key: unknown,
        default_value: D = null as D,
        cn?: RedisClient,
    ): Promise<T | D> {
        try {
            return await this.get<T>(key, cn)
        } catch (err) {
            if (err instanceof DoesNotExist) {
                return default_value
            }
            throw err
        }
    }
}

/**
 * Default {@link RedisCache} instance.
 */
export const cache = new RedisCache()

/**
 * Options for the {@link cached} function wrapper.
 */
export interface CachedOptions<TArgs extends unknown[]> {
    cache_key?: string | ((...args: TArgs) => string)
    timeout?: number
    cn?: RedisClient
}

/**
 * Wrap a function so its return value is cached in Redis for `timeout` seconds
 * (default 3600).
 */
export function cached<TArgs extends unknown[], TReturn>(
    fn: (...args: TArgs) => Promise<TReturn> | TReturn,
    options: CachedOptions<TArgs> = {},
): (...args: TArgs) => Promise<TReturn> {
    const { cache_key, timeout = 3600, cn } = options

    return async (...args: TArgs): Promise<TReturn> => {
        let key: string
        if (typeof cache_key === 'string') {
            key = cache_key
        } else if (typeof cache_key === 'function') {
            key = cache_key(...args)
        } else {
            const raw_key = `${fn.name || 'anonymous'}:${JSON.stringify(args)}`
            key = createHash('sha1').update(raw_key).digest('hex')
        }

        try {
            return await cache.get<TReturn>(key, cn)
        } catch (err) {
            if (!(err instanceof DoesNotExist)) {
                throw err
            }
            const data = await fn(...args)
            await cache.put(key, data, timeout, cn)
            return data
        }
    }
}
