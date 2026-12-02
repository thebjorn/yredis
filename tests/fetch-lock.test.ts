/**
 * Tests for fetch_lock and acquire_fetch_lock.
 */

import { describe, expect, it, vi } from 'vitest'

import {
    acquire_fetch_lock,
    connect,
    fetch_lock,
    sleep,
    unique_id,
    type RedisClient,
} from '../src/index.js'

function create_redis_mock(set_result: string | null) {
    return {
        set: vi.fn(async () => set_result),
        eval: vi.fn(async () => 1),
    } as unknown as RedisClient &
        {
            set: ReturnType<typeof vi.fn>
            eval: ReturnType<typeof vi.fn>
        }
}

describe('fetch_lock (unit)', () => {
    it('acquires lock, passes true, and releases with Lua eval', async () => {
        const redis_mock = create_redis_mock('OK')

        const result = await fetch_lock(
            'weatherapi',
            (should_fetch) => {
                expect(redis_mock.set).toHaveBeenCalledWith(
                    'dkredis:fetchlock:weatherapi',
                    expect.any(String),
                    { EX: 5, NX: true },
                )
                expect(should_fetch).toBe(true)
                return 'fetched'
            },
            { cn: redis_mock },
        )

        expect(result).toBe('fetched')
        expect(redis_mock.eval).toHaveBeenCalledTimes(1)
    })

    it('passes false and skips release when lock is already held', async () => {
        const redis_mock = create_redis_mock(null)

        const result = await fetch_lock(
            'weatherapi',
            (should_fetch) => {
                expect(redis_mock.set).toHaveBeenCalledWith(
                    'dkredis:fetchlock:weatherapi',
                    expect.any(String),
                    { EX: 5, NX: true },
                )
                expect(should_fetch).toBe(false)
                return 'stale'
            },
            { cn: redis_mock },
        )

        expect(result).toBe('stale')
        expect(redis_mock.eval).not.toHaveBeenCalled()
    })

    it('rejects invalid apiname values', async () => {
        const redis_mock = create_redis_mock('OK')

        await expect(
            fetch_lock('Invalid Apiname', () => undefined, { cn: redis_mock }),
        ).rejects.toThrow('`apiname` must be a valid lower-case identifier, got Invalid Apiname')
    })

    it('acquire_fetch_lock release() is a no-op when not acquired or called twice', async () => {
        const unacquired_mock = create_redis_mock(null)
        const unacquired = await acquire_fetch_lock('weatherapi', { cn: unacquired_mock })
        expect(unacquired.should_fetch).toBe(false)
        await unacquired.release()
        expect(unacquired_mock.eval).not.toHaveBeenCalled()

        const acquired_mock = create_redis_mock('OK')
        const acquired = await acquire_fetch_lock('weatherapi', { cn: acquired_mock })
        expect(acquired.should_fetch).toBe(true)
        await acquired.release()
        await acquired.release()
        expect(acquired_mock.eval).toHaveBeenCalledTimes(1)
    })
})

describe('fetch_lock (integration)', () => {
    it('propagates exceptions and still releases the lock', async () => {
        const cn = await connect()
        const key = 'dkredis:fetchlock:raises'
        await cn.del(key)

        try {
            await expect(
                fetch_lock(
                    'raises',
                    (should_fetch) => {
                        expect(should_fetch).toBe(true)
                        throw new Error('the fetch failed')
                    },
                    { timeout: 30, cn },
                ),
            ).rejects.toThrow('the fetch failed')

            expect(await cn.exists(key)).toBe(0)
        } finally {
            await cn.quit()
        }
    })

    it('supports acquire_fetch_lock with await using', async () => {
        const cn = await connect()
        const key = 'dkredis:fetchlock:disposable_test'
        await cn.del(key)

        try {
            {
                await using lock = await acquire_fetch_lock('disposable_test', {
                    timeout: 30,
                    cn,
                })
                expect(lock.should_fetch).toBe(true)
                expect(await cn.exists(key)).toBe(1)
            }
            expect(await cn.exists(key)).toBe(0)
        } finally {
            await cn.quit()
        }
    })

    it('prevents thundering herd across concurrent callers', async () => {
        const worker = async (n: number): Promise<number> => {
            return await fetch_lock(
                'gallopping_test',
                async (should_fetch) => {
                    if (should_fetch) {
                        await sleep(0.2)
                        return n
                    }
                    return 0
                },
                { timeout: 4 },
            )
        }

        const first_round = await Promise.all([1, 2, 3, 4, 5].map(worker))
        const first_winners = first_round.filter((v) => v > 0)
        expect(first_winners).toHaveLength(1)

        const second_round = await Promise.all([1, 2, 3, 4, 5].map(worker))
        const second_winners = second_round.filter((v) => v > 0)
        expect(second_winners).toHaveLength(1)
    })

    it('generates 10000 unique fast IDs without collision', () => {
        const seen = new Set<string>()
        for (let i = 0; i < 10000; i += 1) {
            seen.add(unique_id())
        }
        expect(seen.size).toBe(10000)
    })
})
