/**
 * Integration tests for redis-om helpers wired to yredis connections.
 */

import { describe, expect, it } from 'vitest'

import { connect, connect_om, create_repository, EntityId, Schema } from '../src/index.js'

const person_schema = new Schema(
    'yredis_test_person',
    {
        name: { type: 'string' },
        age: { type: 'number' },
        active: { type: 'boolean' },
    },
    { dataStructure: 'HASH' },
)

describe('redis-om integration', () => {
    it('saves, fetches, expires, and removes HASH entities via create_repository', async () => {
        const cn = await connect()
        const repo = create_repository(person_schema, cn)

        try {
            const saved = await repo.save({
                name: 'Alice',
                age: 34,
                active: true,
            })
            const id = saved[EntityId]
            expect(id).toBeTypeOf('string')

            const fetched = await repo.fetch(id!)
            expect(fetched.name).toBe('Alice')
            expect(fetched.age).toBe(34)
            expect(fetched.active).toBe(true)

            await repo.expire(id!, 60)
            await repo.remove(id!)

            const after_remove = await repo.fetch(id!)
            expect(after_remove.name).toBeUndefined()
        } finally {
            await cn.quit()
        }
    })

    it('connect_om opens a ready OmClient using yredis defaults', async () => {
        const om_client = await connect_om()
        try {
            expect(om_client.isOpen()).toBe(true)
            const repo = om_client.fetchRepository(person_schema)
            const saved = await repo.save('custom-id-1', {
                name: 'Bob',
                age: 29,
                active: false,
            })
            expect(saved[EntityId]).toBe('custom-id-1')

            const fetched = await repo.fetch('custom-id-1')
            expect(fetched.name).toBe('Bob')
            await repo.remove('custom-id-1')
        } finally {
            await om_client.close()
        }
    })
})
