/**
 * yredis - TypeScript interface to Redis (port of dkredis).
 */

export { convert_to_bytes, is_valid_identifier, later, now, sleep, unique_id } from './utils.js'

export {
    connect,
    DEFAULT_HOST,
    DEFAULT_PORT,
    get_dict,
    get_val,
    mhkeyget,
    pop_val,
    remove,
    remove_if,
    REMOVE_IF_SCRIPT,
    set_dict,
    set_val,
    setmax,
    setmin,
    Timeout,
    update,
    with_connection,
    type ConnectOptions,
    type RedisClient,
} from './yredis.js'

export {
    acquire_fetch_lock,
    acquire_mutex,
    fetch_lock,
    FETCH_LOCK_PREFIX,
    mutex,
    MUTEX_PREFIX,
    rate_limiting_lock,
    RATE_LIMIT_PREFIX,
    type FetchLockHandle,
    type FetchLockOptions,
    type MutexHandle,
    type MutexOptions,
} from './locks.js'

export {
    cache,
    cache_serialize,
    cache_unserialize,
    CACHE_KEY_PREFIX,
    cached,
    DEFAULT_CACHE_DURATION,
    DoesNotExist,
    RedisCache,
    type CachedOptions,
    type DurationLike,
} from './redis-cache.js'

export {
    connect_om,
    create_repository,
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
} from './om.js'
