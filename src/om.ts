/**
 * `redis-om` integration helpers wired to `yredis` connections.
 */

import {
    Client as OmClient,
    EntityId,
    EntityKeyName,
    Repository,
    Schema,
    type DataStructure,
    type Entity,
    type EntityData,
    type EntityDataValue,
    type FieldDefinition,
    type FieldType,
    type Point,
    type RedisClientConnection,
    type RedisConnection,
    type SchemaDefinition,
    type SchemaOptions,
    type Search,
} from 'redis-om'

import { connect, type ConnectOptions, type RedisClient } from './yredis.js'

export {
    EntityId,
    EntityKeyName,
    OmClient,
    Repository,
    Schema,
    type DataStructure,
    type Entity,
    type EntityData,
    type EntityDataValue,
    type FieldDefinition,
    type FieldType,
    type Point,
    type RedisClientConnection,
    type RedisConnection,
    type SchemaDefinition,
    type SchemaOptions,
    type Search,
}

/**
 * Create a `redis-om` {@link Repository} bound to an existing `yredis`
 * {@link RedisClient} connection.
 *
 * The caller retains ownership of `cn` and is responsible for closing it.
 */
export function create_repository<T extends Entity = Entity>(
    schema: Schema<T>,
    cn: RedisClient,
): Repository<T> {
    return new Repository<T>(schema, cn)
}

/**
 * Connect to Redis using `yredis` environment defaults (`REDIS_HOST`,
 * `REDIS_PORT`, `REDIS_PASSWORD`) and return a ready `redis-om`
 * {@link OmClient}.
 */
export async function connect_om(options: ConnectOptions = {}): Promise<OmClient> {
    const cn = await connect(options)
    return new OmClient().use(cn)
}
