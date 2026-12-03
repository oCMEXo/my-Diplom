import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("GET /docs", () => {
  it("asks for its files under the path a proxy mounts the API at", async () => {
    const app = await buildApp({ pathPrefix: "/api" });
    try {
      const page = await app.inject({ method: "GET", url: "/docs" });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('href="/api/docs/static/swagger-ui.css"');
      expect(page.body).not.toContain('href="/docs/static/');
    } finally {
      await app.close();
    }
  });
});

describe("API reference pages", () => {
  it("point Swagger UI and Redoc at the server they are opened on", async () => {
    const app = await buildApp({ pathPrefix: "/api" });
    try {
      const spec = await app.inject({ method: "GET", url: "/docs/json" });
      expect(spec.json().servers).toEqual([{ url: "/api", description: "This server" }]);
      expect(spec.json().paths["/projects"].post.summary).toBe("Create a project");
      const reference = await app.inject({ method: "GET", url: "/docs/reference" });
      expect(reference.statusCode).toBe(200);
      expect(reference.headers["content-type"]).toContain("text/html");
      expect(reference.body).toContain('spec-url="/api/docs/json"');
    } finally {
      await app.close();
    }
  });
});

describe("central error handling", () => {
  it("answers an unexpected error with a plain 500 and does not leak its text", async () => {
    const app = await buildApp();
    try {
      app.get("/boom", async () => {
        throw new Error("database password is hunter2");
      });
      const response = await app.inject({ method: "GET", url: "/boom" });
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({ message: "Server error. Please try again." });
    } finally {
      await app.close();
    }
  });

  it("uses the same error body for unknown routes and missing tokens", async () => {
    const app = await buildApp();
    try {
      const missing = await app.inject({ method: "GET", url: "/no-such-route" });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ message: "Not found" });

      const anonymous = await app.inject({ method: "GET", url: "/projects" });
      expect(anonymous.statusCode).toBe(401);
      expect(anonymous.json()).toEqual({ message: "Missing bearer token" });
    } finally {
      await app.close();
    }
  });

  it("serves the API reference with a pinned script and a content security policy", async () => {
    const app = await buildApp();
    try {
      const page = await app.inject({ method: "GET", url: "/docs/reference" });
      expect(page.body).toMatch(/integrity="sha384-[A-Za-z0-9+/=]+"/);
      expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    } finally {
      await app.close();
    }
  });
});

describe("GET /health", () => {
  it("returns ok", async () => {
    const app = await buildApp();
    try {
      const response = await app.inject({ method: "GET", url: "/health" });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ status: "ok" });
    } finally {
      await app.close();
    }
  });
});
