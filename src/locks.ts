/**
 * Distributed locking primitives backed by Redis.
 *
 * Uses the same key prefixes as Python `dkredis` (`dkredis:fetchlock:`,
 * `dkredis:mutex:`, `rl-lock.`) for cross-language lock interoperability.
 */

import { convert_to_bytes, is_valid_identifier, later, now, sleep, unique_id } from './utils.js'
import { remove_if, Timeout, with_connection, type RedisClient } from './yredis.js'

export const FETCH_LOCK_PREFIX = 'dkredis:fetchlock:'
export const MUTEX_PREFIX = 'dkredis:mutex:'
export const RATE_LIMIT_PREFIX = 'rl-lock.'

/**
 * Options for {@link fetch_lock} and {@link acquire_fetch_lock}.
 */
export interface FetchLockOptions {
    timeout?: number
    cn?: RedisClient
}

/**
 * Handle returned by {@link acquire_fetch_lock}. Supports explicit `release()`
 * as well as `await using` via `Symbol.asyncDispose`.
 */
export interface FetchLockHandle {
    readonly should_fetch: boolean
    readonly key: string
    readonly token: string
    release: () => Promise<void>
    [Symbol.asyncDispose]: () => Promise<void>
}

/**
 * Options for {@link mutex} and {@link acquire_mutex}.
 */
export interface MutexOptions {
    seconds?: number
    timeout?: number
    unlock?: boolean
    wait_secs?: number
    cn?: RedisClient
}

/**
 * Handle returned by {@link acquire_mutex}. Supports explicit `release()`
 * as well as `await using` via `Symbol.asyncDispose`.
 */
export interface MutexHandle {
    readonly key: string
    readonly expire: number
    release: () => Promise<void>
    [Symbol.asyncDispose]: () => Promise<void>
}

/**
 * Validate `apiname` and return the Redis key for a fetch lock.
 */
function fetch_lock_key(apiname: string): string {
    if (!is_valid_identifier(apiname)) {
        throw new Error(`\`apiname\` must be a valid lower-case identifier, got ${apiname}`)
    }
    return `${FETCH_LOCK_PREFIX}${apiname}`
}

/**
 * Acquire a thundering-herd fetch lock and return a disposable handle.
 *
 * Prefer {@link fetch_lock} unless you need `await using` or manual release.
 */
export async function acquire_fetch_lock(apiname: string, options: FetchLockOptions = {}): Promise<
    FetchLockHandle
> {
    const { timeout = 5, cn } = options
    const key = fetch_lock_key(apiname)
    const token = unique_id()

    const acquired = await with_connection(cn, async (r) => {
        const res = await r.set(key, token, { EX: timeout, NX: true })
        return Boolean(res)
    })

    let released = false
    const release = async (): Promise<void> => {
        if (!acquired || released) return;
        released = true
        await remove_if(key, token, cn)
    }

    return {
        should_fetch: acquired,
        key,
        token,
        release,
        async [Symbol.asyncDispose](): Promise<void> {
            await release()
        },
    }
}

/**
 * Ensure only one process fetches expired cached data from an external API.
 *
 * Calls `fn(true)` for the lock winner and atomically releases the lock via
 * Lua script in `finally`. Other callers receive `fn(false)` and should wait
 * on stale cache.
 */
export async function fetch_lock<T>(
    apiname: string,
    fn: (should_fetch: boolean) => Promise<T> | T,
    options: FetchLockOptions = {},
): Promise<T> {
    const { timeout = 5, cn } = options
    const key = fetch_lock_key(apiname)
    const token = unique_id()

    return await with_connection(cn, async (r) => {
        const res = await r.set(key, token, { EX: timeout, NX: true })
        const acquired = Boolean(res)

        if (!acquired) {
            return await fn(false)
        }

        try {
            return await fn(true)
        } finally {
            await remove_if(key, token, r)
        }
    })
}

/**
 * Normalize resource inputs (iterables or plain objects) to an array of items.
 */
function normalize_resources(
    resources: Iterable<string | number | Buffer> | Record<string, unknown>,
): Array<string | number | Buffer> {
    if (typeof resources !== 'string' && Symbol.iterator in Object(resources)) {
        return Array.from(resources as Iterable<string | number | Buffer>)
    }
    return Object.keys(resources)
}

/**
 * Lock all given `resources` atomically with `MSETNX` for `seconds` seconds.
 *
 * Returns `true` if all resources were locked, or `false` if any resource
 * is already rate-limited.
 */
export async function rate_limiting_lock(
    resources: Iterable<string | number | Buffer> | Record<string, unknown>,
    seconds = 30,
    cn?: RedisClient,
): Promise<boolean> {
    const items = normalize_resources(resources)
    if (items.length === 0) {
        return true
    }

    const expiry_value = String(later(seconds))
    const key_map: Record<string, string> = {}
    for (const item of items) {
        const encoded = convert_to_bytes(item).toString('utf-8')
        key_map[`${RATE_LIMIT_PREFIX}${encoded}`] = expiry_value
    }

    return await with_connection(cn, async (r) => {
        const locked = await r.mSetNX(key_map)
        if (!locked) {
            return false
        }

        const multi = r.multi()
        const is_int = Number.isInteger(seconds)
        const ms = Math.max(1, Math.round(seconds * 1000))
        for (const key of Object.keys(key_map)) {
            if (is_int) {
                multi.expire(key, seconds)
            } else {
                multi.pExpire(key, ms)
            }
        }
        await multi.exec()
        return true
    })
}

/**
 * Poll until the mutex key is acquired or `timeout` seconds elapse.
 */
async function wait_for_mutex(
    r: RedisClient,
    key: string,
    seconds: number,
    timeout: number,
    wait_secs: number,
): Promise<number> {
    const start = now()

    while (true) {
        if (start + timeout < now()) {
            throw new Timeout()
        }

        let expire = later(seconds)
        if (await r.setNX(key, String(expire))) {
            return expire
        }

        const current = await r.get(key)
        if (current !== null && Number(current) > now()) {
            await sleep(wait_secs)
            continue
        }

        expire = later(timeout)
        const prev = await r.getSet(key, String(expire))
        if (prev === null || Number(prev) < now()) {
            return expire
        }
    }
}

/**
 * Acquire a polling mutex lock and return a disposable handle.
 *
 * Prefer {@link mutex} unless you need `await using` or manual release.
 */
export async function acquire_mutex(name: string, options: MutexOptions = {}): Promise<
    MutexHandle
> {
    const { seconds = 30, timeout: raw_timeout = 60, unlock = true, wait_secs = 3, cn } = options
    const timeout = raw_timeout === 0 ? 60 * 60 : raw_timeout
    const key = `${MUTEX_PREFIX}${name}`

    const expire = await with_connection(cn, async (r) => {
        return await wait_for_mutex(r, key, seconds, timeout, wait_secs)
    })

    let released = false
    const release = async (): Promise<void> => {
        if (!unlock || released || now() >= expire) return;
        released = true
        await with_connection(cn, async (r) => {
            await r.del(key)
        })
    }

    return {
        key,
        expire,
        release,
        async [Symbol.asyncDispose](): Promise<void> {
            await release()
        },
    }
}

/**
 * Lock `name` for `seconds`, polling every `wait_secs` until acquired or
 * `timeout` seconds elapse (throwing {@link Timeout}).
 */
export async function mutex<T>(
    name: string,
    fn: () => Promise<T> | T,
    options: MutexOptions = {},
): Promise<T> {
    const { seconds = 30, timeout: raw_timeout = 60, unlock = true, wait_secs = 3, cn } = options
    const timeout = raw_timeout === 0 ? 60 * 60 : raw_timeout
    const key = `${MUTEX_PREFIX}${name}`

    return await with_connection(cn, async (r) => {
        const expire = await wait_for_mutex(r, key, seconds, timeout, wait_secs)
        try {
            return await fn()
        } finally {
            if (unlock && now() < expire) {
                await r.del(key)
            }
        }
    })
}
