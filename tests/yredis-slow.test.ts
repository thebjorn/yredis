/**
 * Timing-sensitive tests for rate_limiting_lock and mutex.
 */

import { describe, expect, it } from 'vitest'

import { acquire_mutex, connect, mutex, rate_limiting_lock, sleep, Timeout } from '../src/index.js'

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
        } finally {
            await cn.del('rl-lock.yredis_x2')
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
})
