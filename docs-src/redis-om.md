# Redis OM Integration

`yredis` aligns its `redis` dependency (`^4.7.1`) with `redis-om` (`^0.4.7`) so connections returned by `connect()` can be passed directly into `redis-om` repositories without type casts.

## Using `create_repository`

```ts
import { connect, create_repository, EntityId, Schema } from '@norsktest/yredis'

const user_schema = new Schema(
    'user',
    {
        name: { type: 'string' },
        email: { type: 'string' },
        active: { type: 'boolean' },
    },
    { dataStructure: 'HASH' },
)

const cn = await connect()
const users = create_repository(user_schema, cn)

const created = await users.save({
    name: 'Alice',
    email: 'alice@example.com',
    active: true,
})

const fetched = await users.fetch(created[EntityId]!)
await users.expire(created[EntityId]!, 3600)
await cn.quit()
```

## Using `connect_om`

If you prefer working directly with a `redis-om` `Client` (`OmClient`), `connect_om()` applies the same `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` defaults as `connect()`:

```ts
import { connect_om } from '@norsktest/yredis'

const om_client = await connect_om()
const users = om_client.fetchRepository(user_schema)
// ...
await om_client.close()
```

## Redis server feature notes

- `HASH` schemas (`save`, `fetch`, `remove`, `expire`) work on any standard Redis server.
- `JSON` schemas require the **RedisJSON** module.
- Secondary indexing and queries (`createIndex()`, `search()`) require the **RediSearch** module (bundled in Redis Stack).
