# Back end

The server side of Collab is four small services written in TypeScript on Node.js. The main one is
the REST API in [apps/api](../../apps/api). This page lists what the Back-end criterion asks for, where
each point is in the code, and how to check it.

| Requirement | Where it is | How to check |
|---|---|---|
| Modern server framework | Node.js 22 with **Fastify 5** (`apps/api`). Requests are checked with Zod schemas through `fastify-type-provider-zod`. Real-time sync is a separate **Hocuspocus** server (`apps/collab`), code runs in a BullMQ worker (`apps/runner`). | `pnpm dev:api`, then open http://localhost:3001/docs |
| Database and ORM | **PostgreSQL 16** with the **Prisma** ORM: 10 models, 12 migrations. The schema is in [packages/db/prisma/schema.prisma](../../packages/db/prisma/schema.prisma). Redis is used for the run queue and live events. | `pnpm db:migrate` builds the whole database. Documents: [docs/db](../db) (data dictionary, ER diagram, DDL) |
| Layered architecture and SOLID | See [Layers](#layers) and [SOLID](#solid) below. | `apps/api/src/modules/*` |
| API description | OpenAPI 3.0, made from the code: [docs/api/openapi.yaml](../api/openapi.yaml), 63 endpoints with examples, status codes, error messages and models. Guides in [docs/api](../api/README.md). | `pnpm api:lint` checks the file; a test fails if it is out of date |
| Central error handling | One `setErrorHandler` in [app.ts](../../apps/api/src/app.ts). Services throw `AppError(message, status)` ([errors.ts](../../apps/api/src/lib/errors.ts)); the handler turns it, a validation error or an unknown error into `{ "message": "…" }` with the right status. Unknown errors are logged and answered with a plain 500. | `apps/api/src/app.test.ts`, `src/http.test.ts` |
| Structured logging | Fastify's logger (pino) writes one JSON line per event with a request id, method, URL and status. Access tokens in URLs are cut out before logging ([log-url.ts](../../apps/api/src/lib/log-url.ts)). Errors from browsers are logged as `client error`. `GET /health/ready` checks PostgreSQL and Redis. | `pnpm dev:api` and watch the terminal |
| Deployed and open to everyone | Google Cloud, https://35-228-155-63.sslip.io, see [docs/deploy-gcp.md](../deploy-gcp.md) | open the address; `curl https://35-228-155-63.sslip.io/api/health` |
| Unit tests with 70% coverage | 218 tests in the API (and 430 in the repo). Coverage of `apps/api` is **94%** of statements, 89% of branches, 96% of functions. Under 70% the build fails. | `pnpm --filter @collab/api test:coverage` (needs the Docker databases) |

## Layers

Every feature of the API is a folder in `apps/api/src/modules` with the same three layers:

```
HTTP request
  → *.routes.ts    the HTTP layer: path, input and output schemas, who may call it
  → *.service.ts   the business rules: roles, limits, what happens and in which order
  → Prisma         the data layer, from @collab/db
```

- Routes know nothing about the database. They check the input, call one service function and send
  the answer.
- Services know nothing about HTTP. They take plain values, use Prisma and throw `AppError`.
- Shared parts are in `src/lib`: roles and access (`authorization.ts`), limits (`limits.ts`), passwords
  and tokens, the GitHub client, the live-event hub.
- Types and Zod schemas shared with the web app are in `packages/shared`, so the API, the collab server
  and the browser agree on the same shapes.

## SOLID

- **Single responsibility.** One module per feature (auth, projects, files, versions, messages, classes,
  runs, import, github…). `limits.ts` only counts limits, `authorization.ts` only checks roles.
- **Open/closed.** A new endpoint is a new route in a module. Roles are an ordered list
  (`viewer < editor < owner`), so a new role is one more entry, not new `if`s everywhere. Errors are
  added by throwing `AppError`; the handler does not change.
- **Liskov.** There is almost no inheritance: services and helpers are plain functions. The one class
  hierarchy is `AppError extends Error`, which works everywhere an `Error` is expected.
- **Interface segregation.** Routes see only the service functions they call, and the web app sees only
  the schemas it needs from `packages/shared`.
- **Dependency inversion.** Outside services are passed in, not created inside: the GitHub functions
  take `fetchImpl: typeof fetch`, so tests run them with a fake and never touch the network.
  Limits are parameters with defaults from the environment (`checkProjectLimit(userId, max)`).

## Tests

```bash
pnpm --filter @collab/api test            # 218 tests
pnpm --filter @collab/api test:coverage   # same, with the coverage report in apps/api/coverage
```

The tests of services run against a real PostgreSQL (`collab_test`), not against mocks of Prisma, so
they also check the queries and the migrations. Outside services such as GitHub are replaced with
fakes. GitHub Actions runs everything on every push, including the coverage threshold.
