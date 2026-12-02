/**
 * Tests for RedisCache and the cached() function wrapper.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
    cache,
    cached,
    connect,
    DoesNotExist,
    RedisCache,
    sleep,
    type RedisClient,
} from '../src/index.js'

describe('redis-cache', () => {
    let cn: RedisClient

    beforeAll(async () => {
        cn = await connect()
    })

    afterAll(async () => {
        await cn.quit()
    })

    it('cached() caches function return values', async () => {
        let calls = 0
        const compute = cached(
            async () => {
                calls += 1
                return `value-${calls}-${Date.now()}`
            },
            {
                cache_key: `yredis:test:cached:${Date.now()}`,
                timeout: 5,
                cn,
            },
        )

        const first = await compute()
        const second = await compute()
        const third = await compute()

        expect(first).toBe(second)
        expect(second).toBe(third)
        expect(calls).toBe(1)
    })

    it('cached() supports dynamic key functions', async () => {
        let calls = 0
        const run_id = Date.now()
        const greet = cached(
            (name: string) => {
                calls += 1
                return `hello ${name} #${calls}`
            },
            {
                cache_key: (name) => `yredis:test:greet:${run_id}:${name}`,
                timeout: 5,
                cn,
            },
        )

        expect(await greet('alice')).toBe('hello alice #1')
        expect(await greet('alice')).toBe('hello alice #1')
        expect(await greet('bob')).toBe('hello bob #2')
    })

    it('put, get, raw_get, remove, and expiry behave as expected', async () => {
        await cache.put('yredis:test:foo', 42, 1, cn)
        expect(await cache.get<number>('yredis:test:foo', cn)).toBe(42)

        await cache.remove('yredis:test:bar', cn)

        await sleep(1.2)
        expect(await cache.raw_get('yredis:test:foo', cn)).toBeNull()
        await expect(cache.get('yredis:test:foo', cn)).rejects.toBeInstanceOf(DoesNotExist)

        await cache.put('yredis:test:foo', 42, undefined, cn)
        await cache.remove('yredis:test:foo', cn)
        expect(await cache.raw_get('yredis:test:foo', cn)).toBeNull()
    })

    it('supports DurationLike objects and validates minimum duration', async () => {
        const key = 'yredis:test:tstput'
        const val = [42, 'hello']
        await cache.put(key, val, { seconds: 5 }, cn)
        expect(await cache.get(key, cn)).toEqual(val)

        await cache.put(key, val, { to_int: () => 5 }, cn)
        expect(await cache.get(key, cn)).toEqual(val)

        await cache.put(key, val, { days: 1 }, cn)
        expect(await cache.get(key, cn)).toEqual(val)

        await expect(cache.put(key, val, 0, cn)).rejects.toThrow(RangeError)
        await expect(cache.put(key, val, {}, cn)).rejects.toThrow(RangeError)
        await expect(cache.put(key, val, Number.NaN, cn)).rejects.toThrow(RangeError)
        await cache.remove(key, cn)
    })

    it('ping succeeds against a running Redis server', async () => {
        expect(await cache.ping(cn)).toBe('PONG')
    })

    it('get_value returns default on cache miss and rethrows unexpected errors', async () => {
        await cache.remove('yredis:test:missing', cn)
        expect(await cache.get_value('yredis:test:missing', 42, cn)).toBe(42)
        expect(await cache.get_value('yredis:test:missing', undefined, cn)).toBeNull()

        const failing_cn = {
            get: vi.fn(async () => {
                throw new Error('redis read error')
            }),
        } as unknown as RedisClient
        await expect(
            cache.get_value('any_key', 42, failing_cn),
        ).rejects.toThrow('redis read error')
    })

    it(
        'cached() supports default SHA-1 keys, bound RedisCache instances, and rethrows Redis errors',
        async () => {
            let named_calls = 0
            function named_fn(x: number) {
                named_calls += 1
                return x * 10 + named_calls
            }
            const unique_arg = Date.now()
            const wrapped_named = cached(named_fn, { timeout: 5, cn })
            const first = await wrapped_named(unique_arg)
            const second = await wrapped_named(unique_arg)
            expect(first).toBe(second)
            expect(named_calls).toBe(1)

            const wrapped_anon = cached((x: number) => x + 1, { timeout: 5, cn })
            expect(await wrapped_anon(unique_arg)).toBe(unique_arg + 1)

            const bound_cache = new RedisCache(cn)
            expect(await bound_cache.ping()).toBe('PONG')
            await bound_cache.put('yredis:test:bound', { ok: true }, 5)
            expect(await bound_cache.get('yredis:test:bound')).toEqual({ ok: true })
            await bound_cache.remove('yredis:test:bound')

            const failing_cn = {
                get: vi.fn(async () => {
                    throw new Error('cache backend down')
                }),
            } as unknown as RedisClient
            const failing_cached = cached(() => 'never', { cache_key: 'fail_key', cn: failing_cn })
            await expect(failing_cached()).rejects.toThrow('cache backend down')
        },
    )
})
