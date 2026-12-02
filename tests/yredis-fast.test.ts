/**
 * Fast tests for yredis core operations and utils (no sleep-based timing tests).
 */

import { WatchError } from 'redis'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
    connect,
    convert_to_bytes,
    get_dict,
    get_val,
    is_valid_identifier,
    later,
    mhkeyget,
    now,
    pop_val,
    remove,
    remove_if,
    set_dict,
    set_val,
    setmax,
    setmin,
    Timeout,
    unique_id,
    update,
    with_connection,
    type RedisClient,
} from '../src/index.js'

describe('utils', () => {
    it('now() is strictly less than later(5)', () => {
        expect(now()).toBeLessThan(later(5))
    })

    it('convert_to_bytes handles Buffer, Uint8Array, string, number, and objects', () => {
        const buf = Buffer.from('test bytes')
        expect(convert_to_bytes(buf)).toBe(buf)

        const bytes = new Uint8Array([116, 101, 115, 116])
        expect(convert_to_bytes(bytes)).toEqual(Buffer.from('test'))

        const str = 'test string'
        expect(convert_to_bytes(str)).toEqual(Buffer.from(str, 'utf-8'))

        const num = 123
        expect(convert_to_bytes(num)).toEqual(Buffer.from('123', 'utf-8'))

        const obj = { toString: () => 'custom' }
        expect(convert_to_bytes(obj)).toEqual(Buffer.from('custom', 'utf-8'))
    })

    it('unique_id produces unique values in fast and uuid modes', () => {
        const fast_ids = new Set(Array.from({ length: 1000 }, () => unique_id(true)))
        expect(fast_ids.size).toBe(1000)

        const slow_ids = new Set(Array.from({ length: 1000 }, () => unique_id(false)))
        expect(slow_ids.size).toBe(1000)
    })

    it('is_valid_identifier validates lower-case identifiers', () => {
        expect(is_valid_identifier('weatherapi')).toBe(true)
        expect(is_valid_identifier('weather_api_2')).toBe(true)
        expect(is_valid_identifier('_abc')).toBe(true)
        expect(is_valid_identifier('_')).toBe(false)
        expect(is_valid_identifier('')).toBe(false)
        expect(is_valid_identifier('1abc')).toBe(false)
        expect(is_valid_identifier('Invalid Apiname')).toBe(false)
        expect(is_valid_identifier('WeatherApi')).toBe(false)
    })

    it('unique_id falls back to random node id when no external MAC address exists', async () => {
        vi.resetModules()
        vi.doMock('node:os', () => ({
            networkInterfaces: () => ({
                lo: [{ internal: true, mac: '00:00:00:00:00:00' }],
                empty: undefined,
            }),
        }))
        try {
            const mod = await import('../src/utils.js')
            const id = mod.unique_id(true)
            expect(id.split(':')).toHaveLength(4)
        } finally {
            vi.doUnmock('node:os')
            vi.resetModules()
        }
    })
})

describe('core redis operations', () => {
    let cn: RedisClient

    beforeAll(async () => {
        cn = await connect()
    })

    afterAll(async () => {
        await cn.quit()
    })

    it('mhkeyget fetches a field across matching hash keys', async () => {
        const existing = await cn.keys('yredis:test:lock.*')
        if (existing.length > 0) {
            await cn.del(existing)
        }

        await cn.hSet('yredis:test:lock.a', 'x', '1')
        await cn.hSet('yredis:test:lock.b', 'x', '2')
        await cn.hSet('yredis:test:lock.c', 'x', '3')

        const all_locks = await mhkeyget('yredis:test:lock.*', 'x', cn)
        expect(all_locks).toEqual({
            'yredis:test:lock.a': '1',
            'yredis:test:lock.b': '2',
            'yredis:test:lock.c': '3',
        })

        await cn.del(['yredis:test:lock.a', 'yredis:test:lock.b', 'yredis:test:lock.c'])
    })

    it('update atomically reads, transforms, and writes a value', async () => {
        await cn.set('yredis:test:update', '42')
        const res = await update('yredis:test:update', (x) => Number(x) + 42, cn)
        expect(res).toBe(84)
        expect(await cn.get('yredis:test:update')).toBe('84')
        await cn.del('yredis:test:update')
    })

    it('update retries on WatchError', async () => {
        let attempts = 0
        const exec = vi.fn(async () => {
            attempts += 1
            if (attempts === 1) {
                throw new WatchError()
            }
            return ['OK']
        })
        const set = vi.fn().mockReturnValue({ exec })
        const mock_cn = {
            watch: vi.fn(async () => 'OK'),
            get: vi.fn(async () => '10'),
            multi: vi.fn(() => ({ set })),
        } as unknown as RedisClient

        const res = await update('watched_key', (v) => Number(v) + 5, mock_cn)
        expect(res).toBe(15)
        expect(attempts).toBe(2)
    })

    it('setmax keeps the greater value', async () => {
        await cn.set('yredis:test:setmax', 'hello')
        expect(await setmax('yredis:test:setmax', 'world', cn)).toBe('world')
        expect(await setmax('yredis:test:setmax', 'apple', cn)).toBe('world')
        await cn.del('yredis:test:setmax')
    })

    it('setmin keeps the lesser value', async () => {
        await cn.set('yredis:test:setmin', 'hello')
        expect(await setmin('yredis:test:setmin', 'world', cn)).toBe('hello')
        expect(await setmin('yredis:test:setmin', 'apple', cn)).toBe('apple')
        await cn.del('yredis:test:setmin')
    })

    it('set_val and get_val round-trip JSON values with optional TTL', async () => {
        await set_val('yredis:test:val', { answer: 40, tags: ['a', 'b'] }, 10)
        const stored = await get_val<{ answer: number; tags: string[] }>('yredis:test:val')
        expect(stored).toEqual({ answer: 40, tags: ['a', 'b'] })
        expect(await get_val('yredis:test:missing', cn)).toBeNull()
        expect(await get_val('yredis:test:missing', cn, 99)).toBe(99)
        await remove('yredis:test:val', cn)
    })

    it('pop_val returns the value and removes the key', async () => {
        await set_val('yredis:test:popval', 42, undefined, cn)
        const v = await pop_val<number>('yredis:test:popval', cn)
        expect(v).toBe(42)
        expect(await cn.keys('yredis:test:popval')).toEqual([])
    })

    it('remove_if deletes only when the value matches', async () => {
        await cn.set('yredis:test:removeif', 'token-1')
        expect(await remove_if('yredis:test:removeif', 'wrong-token', cn)).toBe(0)
        expect(await cn.get('yredis:test:removeif')).toBe('token-1')

        expect(await remove_if('yredis:test:removeif', 'token-1', cn)).toBe(1)
        expect(await cn.get('yredis:test:removeif')).toBeNull()
    })

    it('set_dict and get_dict round-trip string hashes', async () => {
        await set_dict('yredis:test:dict', { hello: 'world', role: 'admin' }, 10, cn)
        expect(await get_dict('yredis:test:dict', cn)).toEqual({
            hello: 'world',
            role: 'admin',
        })
        await set_dict('yredis:test:dict:nottl', { k: 'v' }, undefined, cn)
        expect(await get_dict('yredis:test:dict:nottl', cn)).toEqual({ k: 'v' })
        await cn.del(['yredis:test:dict', 'yredis:test:dict:nottl'])
    })

    it('connect supports url and REDIS_PORT env var and handles connection errors', async () => {
        const url_cn = await connect({ url: 'redis://localhost:6379' })
        expect(await url_cn.ping()).toBe('PONG')
        url_cn.emit('error', new Error('simulated socket error'))
        await url_cn.quit()

        const prev_port = process.env.REDIS_PORT
        process.env.REDIS_PORT = '6379'
        try {
            const env_cn = await connect()
            expect(await env_cn.ping()).toBe('PONG')
            await env_cn.quit()
        } finally {
            if (prev_port === undefined) {
                delete process.env.REDIS_PORT
            } else {
                process.env.REDIS_PORT = prev_port
            }
        }

        await expect(connect({ url: 'not-a-valid-url' })).rejects.toThrow()
    })

    it('with_connection falls back to disconnect if quit fails on temporary client', async () => {
        const res = await with_connection(undefined, async (temp_cn) => {
            const disconnect_spy = vi.spyOn(temp_cn, 'disconnect')
            vi.spyOn(temp_cn, 'quit').mockRejectedValueOnce(new Error('quit failed'))
            const pong = await temp_cn.ping()
            expect(pong).toBe('PONG')
            return disconnect_spy
        })
        expect(res).toHaveBeenCalledTimes(1)
    })

    it('update decodes Buffer results and rethrows non-WatchError exceptions', async () => {
        await cn.set('yredis:test:update:buf', 'alpha')
        const buf_res = await update(
            'yredis:test:update:buf',
            () => Buffer.from('beta', 'utf-8'),
            cn,
        )
        expect(buf_res).toBe('beta')
        expect(await cn.get('yredis:test:update:buf')).toBe('beta')
        await cn.del('yredis:test:update:buf')

        const mock_cn = {
            watch: vi.fn(async () => 'OK'),
            get: vi.fn(async () => '10'),
            multi: vi.fn(() => ({
                set: vi
                    .fn()
                    .mockReturnValue({
                        exec: vi.fn(async () => {
                            throw new Error('redis down')
                        }),
                    }),
            })),
        } as unknown as RedisClient

        await expect(update('err_key', (v) => String(v), mock_cn)).rejects.toThrow('redis down')
    })

    it(
        'setmax, setmin, remove_if handle Buffer inputs and missing keys, and mhkeyget handles missing fields',
        async () => {
            await cn.del(['yredis:test:max:new', 'yredis:test:min:new', 'yredis:test:lock.empty'])
            expect(await setmax('yredis:test:max:new', Buffer.from('first'), cn)).toBe('first')
            expect(await setmin('yredis:test:min:new', Buffer.from('first'), cn)).toBe('first')

            await cn.set('yredis:test:removeif:buf', 'tok')
            expect(await remove_if('yredis:test:removeif:buf', Buffer.from('tok'), cn)).toBe(1)

            await cn.hSet('yredis:test:lock.empty', 'other', '1')
            expect(await mhkeyget('yredis:test:lock.empty', 'missing_field', cn)).toEqual({
                'yredis:test:lock.empty': null,
            })

            const err = new Timeout(3, 'custom timeout')
            expect(err.name).toBe('Timeout')
            expect(err.retry).toBe(3)
            expect(err.message).toBe('custom timeout')

            await cn.del(['yredis:test:max:new', 'yredis:test:min:new', 'yredis:test:lock.empty'])
        },
    )
})
