/**
 * Verify all public modules and symbols are importable.
 */

import { describe, expect, it } from 'vitest'

import * as yredis from '../src/index.js'
import * as locks from '../src/locks.js'
import * as om from '../src/om.js'
import * as redis_cache from '../src/redis-cache.js'
import * as utils from '../src/utils.js'
import * as core from '../src/yredis.js'

describe('module exports', () => {
    it('exports all submodules from the root entrypoint', () => {
        expect(yredis).toBeDefined()
        expect(core.connect).toBeTypeOf('function')
        expect(locks.fetch_lock).toBeTypeOf('function')
        expect(locks.rate_limiting_lock).toBeTypeOf('function')
        expect(locks.mutex).toBeTypeOf('function')
        expect(redis_cache.cache).toBeDefined()
        expect(redis_cache.cached).toBeTypeOf('function')
        expect(utils.unique_id).toBeTypeOf('function')
        expect(om.Schema).toBeTypeOf('function')
        expect(om.Repository).toBeTypeOf('function')
        expect(om.create_repository).toBeTypeOf('function')
        expect(om.connect_om).toBeTypeOf('function')
    })
})
