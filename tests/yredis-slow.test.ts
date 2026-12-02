/**
 * Timing-sensitive tests for rate_limiting_lock and mutex.
 */

import { describe, expect, it, vi } from 'vitest'

import {
    acquire_mutex,
    connect,
    later,
    mutex,
    rate_limiting_lock,
    sleep,
    Timeout,
    type RedisClient,
} from '../src/index.js'

describe('rate_limiting_lock', () => {
    it('enforces cooldown and releases after expiry', async () => {
        const cn = await connect()
        await cn.del('rl-lock.yredis_x2')

        try {
            expect(await rate_limiting_lock([], 0.5, cn)).toBe(true)
            expect(await rate_limiting_lock({ yredis_x2: 1 }, 1, cn)).toBe(true)
            expect(await rate_limiting_lock(['yredis_x2'], 0.5, cn)).toBe(false)

            await sleep(1.2)
            expect(await rate_limiting_lock(['yredis_x2'], 2, cn)).toBe(true)

            await cn.del('rl-lock.yredis_frac')
            expect(await rate_limiting_lock(['yredis_frac'], 0.5, cn)).toBe(true)
            expect(await rate_limiting_lock(['yredis_frac'], 0.5, cn)).toBe(false)
            await sleep(0.7)
            expect(await rate_limiting_lock(['yredis_frac'], 0.5, cn)).toBe(true)
        } finally {
            await cn.del(['rl-lock.yredis_x2', 'rl-lock.yredis_frac'])
            await cn.quit()
        }
    })
})

describe('mutex', () => {
    it('acquires and unlocks cleanly', async () => {
        const cn = await connect()
        await cn.del('dkredis:mutex:yredis_d')

        try {
            const result = await mutex(
                'yredis_d',
                async () => {
                    expect(await cn.exists('dkredis:mutex:yredis_d')).toBe(1)
                    return 'done'
                },
                { seconds: 5, cn },
            )
            expect(result).toBe('done')
            expect(await cn.exists('dkredis:mutex:yredis_d')).toBe(0)
        } finally {
            await cn.quit()
        }
    })

    it('throws Timeout when lock cannot be acquired in time', async () => {
        const cn = await connect()
        await cn.del('dkredis:mutex:yredis_timeout')

        try {
            await using _held = await acquire_mutex('yredis_timeout', {
                seconds: 10,
                cn,
            })

            await expect(
                mutex('yredis_timeout', () => 'never', {
                    seconds: 5,
                    timeout: 0.3,
                    wait_secs: 0.1,
                    cn,
                }),
            ).rejects.toBeInstanceOf(Timeout)
        } finally {
            await cn.del('dkredis:mutex:yredis_timeout')
            await cn.quit()
        }
    })

    it('recovers an expired mutex lock via getSet and retries on lost race', async () => {
        const cn = await connect()
        const key = 'dkredis:mutex:yredis_expired'
        await cn.set(key, String(later(-10)))

        try {
            const val = await mutex('yredis_expired', () => 'recovered', {
                seconds: 5,
                timeout: 0,
                cn,
            })
            expect(val).toBe('recovered')
            expect(await cn.exists(key)).toBe(0)
        } finally {
            await cn.del(key)
            await cn.quit()
        }

        // Simulate a race where getSet sees a fresh lock set by another worker, then succeeds.
        let get_set_calls = 0
        const mock_cn = {
            setNX: vi.fn(async () => false),
            get: vi.fn(async () => String(later(-5))),
            getSet: vi.fn(async () => {
                get_set_calls += 1
                return get_set_calls === 1 ? String(later(60)) : String(later(-5))
            }),
            del: vi.fn(async () => 1),
        } as unknown as RedisClient

        const raced = await mutex('raced_lock', () => 'won', {
            seconds: 5,
            timeout: 10,
            cn: mock_cn,
        })
        expect(raced).toBe('won')
        expect(get_set_calls).toBe(2)
        expect(mock_cn.del).toHaveBeenCalledTimes(1)
    })

    it(
        'respects unlock: false, idempotent release(), and propagates errors while unlocking',
        async () => {
            const cn = await connect()
            const key = 'dkredis:mutex:yredis_nounlock'
            await cn.del(key)

            try {
                const handle = await acquire_mutex('yredis_nounlock', {
                    seconds: 5,
                    timeout: 0,
                    unlock: false,
                    cn,
                })
                await handle.release()
                expect(await cn.exists(key)).toBe(1)

                await cn.del(key)
                await expect(
                    mutex(
                        'yredis_nounlock',
                        () => {
                            throw new Error('boom')
                        },
                        { seconds: 5, cn },
                    ),
                ).rejects.toThrow('boom')
                expect(await cn.exists(key)).toBe(0)

                await mutex('yredis_nounlock', () => 'kept', {
                    seconds: 5,
                    unlock: false,
                    cn,
                })
                expect(await cn.exists(key)).toBe(1)
            } finally {
                await cn.del(key)
                await cn.quit()
            }
        },
    )
})
