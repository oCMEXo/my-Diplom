import Fastify, { type FastifyError, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import rateLimit from "@fastify/rate-limit";
import { withoutToken } from "./lib/log-url.js";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { env } from "./env.js";
import { authenticatePlugin } from "./plugins/authenticate.js";
import { AppError } from "./lib/errors.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { projectsRoutes } from "./modules/projects/projects.routes.js";
import { inviteRoutes } from "./modules/projects/invite.routes.js";
import { filesRoutes } from "./modules/files/files.routes.js";
import { versionsRoutes } from "./modules/versions/versions.routes.js";
import { messagesRoutes } from "./modules/messages/messages.routes.js";
import { realtimeRoutes } from "./modules/realtime/realtime.routes.js";
import { runsRoutes } from "./modules/runs/runs.routes.js";
import { importRoutes } from "./modules/import/import.routes.js";
import { githubRoutes } from "./modules/github/github.routes.js";
import { branchesRoutes } from "./modules/branches/branches.routes.js";
import { terminalRoutes } from "./modules/terminal/terminal.routes.js";
import { exportRoutes } from "./modules/export/export.routes.js";
import { searchRoutes } from "./modules/search/search.routes.js";
import { previewRoutes } from "./modules/preview/preview.routes.js";
import { classesRoutes } from "./modules/classes/classes.routes.js";
import { closeTerminalTickets } from "./lib/terminal-tickets.js";
import { codeMatches, runMode } from "./lib/run-access.js";
import { errorResponseSchema, featuresSchema, healthSchema, readinessSchema, runAccessSchema } from "@collab/shared";
import { z } from "zod";
import { closeRunQueue } from "./lib/queue.js";
import { closeAccessChanges } from "./lib/access-changes.js";
import { mailConfigured } from "./lib/mailer.js";
import { githubSignInEnabled } from "./modules/auth/github-signin.service.js";
import { closeHealthChecks, readiness } from "./lib/health.js";
import { clientErrorsRoutes } from "./modules/client-errors/client-errors.routes.js";
import { transformObject } from "./openapi/document.js";
import { REDOC_POLICY, redocPage } from "./openapi/redoc.js";

export interface AppOptions {
  rateLimit?: { perMinute: number; authPerMinute: number };
  trustProxy?: boolean;
  runEnabled?: boolean;
  runAccessCode?: string;
  pathPrefix?: string;
}

const AUTH_LIMITED_URLS = new Set([
  "/auth/register",
  "/auth/login",
  "/auth/guest",
  "/auth/refresh",
  "/auth/upgrade",
  "/auth/delete-account",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/verify-email",
  "/auth/resend-verification",
  "/auth/github/exchange",
  "/projects/:projectId/members",
  "/run-access",
  "/client-errors",
]);

export async function buildApp(options: AppOptions = {}) {
  const limits = options.rateLimit ?? { perMinute: env.RATE_LIMIT_PER_MINUTE, authPerMinute: env.RATE_LIMIT_AUTH_PER_MINUTE };
  const runEnabled = options.runEnabled ?? env.RUN_ENABLED;
  const runAccessCode = "runAccessCode" in options ? options.runAccessCode : env.RUN_ACCESS_CODE;
  const trustProxy = options.trustProxy ?? env.TRUST_PROXY;
  const app = Fastify({
    logger: {
      serializers: {
        req: (request: FastifyRequest) => ({
          method: request.method,
          url: withoutToken(request.url),
          remoteAddress: request.ip,
        }),
      },
    },
    trustProxy,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: "Not found" }));

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    if (error.validation) {
      return reply.code(400).send({ message: "Please check the form: some fields are not valid." });
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    request.log.error(error);
    return reply.code(500).send({ message: "Server error. Please try again." });
  });

  await app.register(cors, { origin: env.CORS_ORIGIN.split(",").map((origin) => origin.trim()), credentials: true });
  if (limits.perMinute > 0) {
    const authMax = limits.authPerMinute > 0 ? limits.authPerMinute : limits.perMinute;
    app.addHook("onRoute", (route) => {
      if (AUTH_LIMITED_URLS.has(route.url) && route.method === "POST") {
        route.config = { ...route.config, rateLimit: { max: authMax, timeWindow: "1 minute" } };
      }
    });
    await app.register(rateLimit, {
      max: limits.perMinute,
      timeWindow: "1 minute",
      errorResponseBuilder: (_request, context) => ({
        statusCode: 429,
        message: `Too many requests. Wait ${Math.ceil(context.ttl / 1000)} s and try again.`,
      }),
    });
  }
  await app.register(websocket);
  await app.register(authenticatePlugin);

  await app.register(swagger, {
    openapi: {
      info: { title: "Collab API", version: "1.0.0" },
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject,
  });
  const pathPrefix = options.pathPrefix ?? env.API_PATH_PREFIX;
  await app.register(swaggerUi, {
    routePrefix: "/docs",
    indexPrefix: pathPrefix,
    transformSpecification: (spec) => ({ ...spec, servers: [{ url: pathPrefix || "/", description: "This server" }] }),
  });
  app.get("/docs/reference", { schema: { hide: true } }, async (_request, reply) =>
    reply
      .type("text/html; charset=utf-8")
      .header("Content-Security-Policy", REDOC_POLICY)
      .send(redocPage(`${pathPrefix}/docs/json`)),
  );

  app.get("/health", { schema: { tags: ["health"], response: { 200: healthSchema } } }, async () => ({ status: "ok" as const }));
  app.get("/health/ready", { schema: { tags: ["health"], response: { 200: readinessSchema, 503: readinessSchema } } }, async (_request, reply) => {
    const result = await readiness();
    return reply.code(result.status === "ok" ? 200 : 503).send(result);
  });

  app.get(
    "/features",
    { schema: { tags: ["runs"], response: { 200: featuresSchema } } },
    async () => ({ run: runMode(runEnabled, runAccessCode), passwordReset: mailConfigured(), githubSignIn: githubSignInEnabled() }),
  );
  app.withTypeProvider<ZodTypeProvider>().post("/run-access", { schema: { tags: ["runs"], body: runAccessSchema, response: { 204: z.null(), 403: errorResponseSchema } } }, async (request, reply) => {
    if (!runEnabled) throw new AppError("Running code is turned off on this server", 403);
    if (runAccessCode && !codeMatches(runAccessCode, request.body.code)) throw new AppError("Wrong access code", 403);
    return reply.code(204).send(null);
  });

  await app.register(authRoutes, { prefix: "/auth" });
  await app.register(projectsRoutes, { prefix: "/projects" });
  await app.register(filesRoutes, { prefix: "/projects" });
  await app.register(versionsRoutes, { prefix: "/projects" });
  await app.register(inviteRoutes);
  await app.register(classesRoutes);
  await app.register(searchRoutes, { prefix: "/projects" });
  await app.register(messagesRoutes, { prefix: "/projects" });
  if (runEnabled) {
    await app.register(runsRoutes, { prefix: "/projects", accessCode: runAccessCode });
    await app.register(terminalRoutes, { prefix: "/projects", accessCode: runAccessCode });
  } else {
    for (const url of ["/projects/:projectId/files/:fileId/run", "/projects/:projectId/terminal"]) {
      app.post(url, { preHandler: [app.authenticate] }, async () => {
        throw new AppError("Running code is turned off on this server", 403);
      });
    }
  }
  await app.register(importRoutes, { prefix: "/projects" });
  await app.register(githubRoutes, { prefix: "/projects" });
  await app.register(branchesRoutes, { prefix: "/projects" });
  await app.register(exportRoutes, { prefix: "/projects" });
  await app.register(realtimeRoutes);
  await app.register(previewRoutes, { trustProxy });
  await app.register(clientErrorsRoutes);

  app.addHook("onClose", closeRunQueue);
  app.addHook("onClose", closeTerminalTickets);
  app.addHook("onClose", closeAccessChanges);
  app.addHook("onClose", closeHealthChecks);

  return app;
}
