# Redis for local development

The official Node.js `redis` client is a production dependency. The app Dockerfile
retains it after pruning development dependencies and checks that it resolves.
Redis runs as its own service, not as a second process inside the app image.
This setup does not yet connect application features to Redis.

## Start and check

```sh
docker compose up -d --wait redis
docker compose exec redis redis-cli ping
```

The check should print `PONG`. For an app running on your host, use the following
in `.env` (also documented in `.env.example`):

```dotenv
REDIS_URL=redis://127.0.0.1:6379
REDIS_PORT=6379
```

If port 6379 is occupied, change `REDIS_PORT` and the port in `REDIS_URL` together.
The published port binds only to loopback. Redis has no password in this
development setup; do not expose it publicly or use this unchanged in production.

## Persistence and lifecycle

Data lives in the Compose-managed `redis-data` volume. Append-only persistence
flushes approximately every second; an abrupt failure can lose the latest second
of writes. No eviction limit is configured, so this is not a production memory
budget or cache eviction policy.

```sh
docker compose logs -f redis
docker compose stop redis
docker compose down
```

Stopping containers or running `down` preserves the data. **Only when you intend
to delete all local Redis data**, run `docker compose down -v`.

## Packaged application

Build the app as usual:

```sh
docker build -t aeoplanets:local .
```

The image includes the Redis client, not a Redis server. When deploying the app
alongside Redis, set `REDIS_URL` to the server's reachable address. Containers on
the same Compose network use `redis://redis:6379`; `127.0.0.1` inside an app
container points to that app container, not the Redis container. Supplying the
URL alone does not enable Redis-backed application behavior.
