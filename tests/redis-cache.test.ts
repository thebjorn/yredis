/**
 * Tests for RedisCache and the cached() function wrapper.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { cache, cached, connect, DoesNotExist, sleep, type RedisClient } from '../src/index.js'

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

        await expect(cache.put(key, val, 0, cn)).rejects.toThrow(RangeError)
        await cache.remove(key, cn)
    })

    it('ping succeeds against a running Redis server', async () => {
        expect(await cache.ping(cn)).toBe('PONG')
    })

    it('get_value returns default on cache miss', async () => {
        await cache.remove('yredis:test:missing', cn)
        expect(await cache.get_value('yredis:test:missing', 42, cn)).toBe(42)
        expect(await cache.get_value('yredis:test:missing', undefined, cn)).toBeNull()
    })
})
