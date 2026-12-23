import { Hono } from "hono";

type Env = {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
};

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({
      status: "ok",
      service: "mgcm-fotografia",
      database: "connected",
      storage: "configured"
    });
  } catch {
    return c.json({
      status: "degraded",
      service: "mgcm-fotografia",
      database: "unavailable"
    }, 503);
  }
});

app.get("/api/status", (c) => c.json({
  application: "MGCM Fotografia",
  environment: "initial",
  message: "A estrutura inicial está instalada. Configure o banco D1 para ativar a API."
}));

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;