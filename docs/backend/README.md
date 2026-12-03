# Back end

The server side of Collab is four small services written in TypeScript on Node.js. The main one is
the REST API in [apps/api](../../apps/api). This page lists what the Back-end criterion asks for, where
each point is in the code, and how to check it.

| Requirement | Where it is | How to check |
|---|---|---|
| Modern server framework | Node.js 22 with **Fastify 5** (`apps/api`). Requests are checked with Zod schemas through `fastify-type-provider-zod`. Real-time sync is a separate **Hocuspocus** server (`apps/collab`), code runs in a BullMQ worker (`apps/runner`). | `pnpm dev:api`, then open http://localhost:3001/docs |
| Database and ORM | **PostgreSQL 16** with the **Prisma** ORM: 10 models, 11 migrations. The schema is in [packages/db/prisma/schema.prisma](../../packages/db/prisma/schema.prisma). Redis is used for the run queue and live events. | `pnpm db:migrate` builds the whole database. Documents: [docs/db](../db) (data dictionary, ER diagram, DDL) |
| Layered architecture and SOLID | See [Layers](#layers) and [SOLID](#solid) below. | `apps/api/src/modules/*` |
| API description | OpenAPI 3.0, made from the code: [docs/api/openapi.yaml](../api/openapi.yaml), 63 endpoints with examples, status codes, error messages and models. Guides in [docs/api](../api/README.md). | `pnpm api:lint` checks the file; a test fails if it is out of date |
| Central error handling | One `setErrorHandler` and one `setNotFoundHandler` in [app.ts](../../apps/api/src/app.ts). Services and the auth check throw `AppError(message, status)` ([errors.ts](../../apps/api/src/lib/errors.ts)); the handler turns it, a validation error, a rate limit or an unknown error into `{ "message": "…" }` with the right status. Unknown errors are logged and answered with a plain 500 that does not show the error text. | `apps/api/src/app.test.ts` (500, 404, 401), `src/http.test.ts` (400, 429) |
| Structured logging | The API logs with pino: one JSON line per event with a request id, method, URL and status; the mailer uses the same logger ([logger.ts](../../apps/api/src/lib/logger.ts)). Tokens and the one-time GitHub `code` and `state` are cut out of URLs before logging ([log-url.ts](../../apps/api/src/lib/log-url.ts)). Errors from browsers are logged as `client error`. `GET /health/ready` checks PostgreSQL and Redis. The collab server and the runner write plain text lines to their container logs. | `pnpm dev:api` and watch the terminal |
| Deployed and open to everyone | Google Cloud, https://35-228-155-63.sslip.io, see [docs/deploy-gcp.md](../deploy-gcp.md) | open the address; `curl https://35-228-155-63.sslip.io/api/health` |
| Unit tests with 70% coverage | 224 tests in the API. Coverage of `apps/api` is **94%** of statements, 89% of branches, 96% of functions. Under 70% the build fails. | `pnpm --filter @collab/api test:coverage` (needs the Docker databases) |

## Layers

Every feature of the API is a folder in `apps/api/src/modules`. Most have three layers:

```
HTTP request
  → *.routes.ts    the HTTP layer: path, input and output schemas, who may call it
  → *.service.ts   the business rules: roles, limits, what happens and in which order
  → Prisma         the data layer, from @collab/db
```

- Routes know nothing about the database: no route file imports Prisma. They check the input, call
  service functions and send the answer. Two tiny modules have no service: `client-errors` only writes
  a log line, and `preview` renders a link preview from the projects service.
- Services do not see the request or the reply. They take plain values, use Prisma and throw `AppError`;
  the status code in `AppError` is the only HTTP detail they know.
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
- **Liskov.** There is almost no inheritance: services are plain functions, and the few classes
  (`GithubApi`, the live-event `Hub`) extend nothing. The one class hierarchy is `AppError extends Error`,
  which works everywhere an `Error` is expected.
- **Interface segregation.** Routes see only the service functions they call, and the web app sees only
  the schemas it needs from `packages/shared`.
- **Dependency inversion**, where it pays off: outside services are passed in, not created inside. The
  GitHub functions take `fetchImpl: typeof fetch`, so tests run them with a fake and never touch the
  network, and limits are parameters with defaults from the environment (`checkProjectLimit(userId, max)`).
  Prisma is used directly on purpose: the tests run against a real database instead of mocks.

## Tests

```bash
pnpm --filter @collab/api test            # 224 tests
pnpm --filter @collab/api test:coverage   # same, with the coverage report in apps/api/coverage
```

The tests of pure helpers in `src/lib` are unit tests. The tests of services are integration tests:
they run against a real PostgreSQL (`collab_test`), not against mocks of Prisma, so they also check the
queries and the migrations. Outside services such as GitHub are replaced with fakes. GitHub Actions runs
everything on every push to `main` and on every pull request, including the coverage threshold.
