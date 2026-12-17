import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import { Redis } from "ioredis";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { ZodError } from "zod";
import { createPrismaClient, type PrismaClient } from "@tramia/db";
import type { Config } from "./config.ts";
import { HttpError } from "./lib/errors.ts";
import { LocalDiskStorage, type Storage } from "./lib/storage.ts";
import authPlugin from "./plugins/auth.ts";
import { adminAuthRoutes, authRoutes } from "./modules/auth/routes.ts";
import { catalogRoutes } from "./modules/catalog/routes.ts";
import { libraryRoutes } from "./modules/library/routes.ts";
import { playbackRoutes } from "./modules/playback/routes.ts";
import { adsRoutes } from "./modules/ads/routes.ts";
import { mediaRoutes } from "./modules/media/routes.ts";
import { adminRoutes } from "./modules/admin/index.ts";
import { AdsDecisionService } from "./modules/ads/service.ts";
import { PlaybackService } from "./modules/playback/service.ts";

declare module "fastify" {
  interface FastifyInstance {
    config: Config;
    prisma: PrismaClient;
    redis: Redis;
    storage: Storage;
    ads: AdsDecisionService;
    playback: PlaybackService;
  }
}

export type App = FastifyInstance;

export interface BuildOptions {
  prisma?: PrismaClient;
  redis?: Redis;
  logger?: boolean;
}

export async function buildApp(config: Config, options: BuildOptions = {}) {
  const app = Fastify({
    logger: options.logger ?? (config.NODE_ENV === "development"
      ? { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } }
      : config.NODE_ENV !== "test"),
    trustProxy: config.NODE_ENV === "production",
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const prisma = options.prisma ?? createPrismaClient({ connectionString: config.DATABASE_URL });
  const redis = options.redis ?? new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  app.decorate("config", config);
  app.decorate("prisma", prisma);
  app.decorate("redis", redis);
  app.decorate("storage", new LocalDiskStorage(config.STORAGE_LOCAL_DIR));
  const ads = new AdsDecisionService(prisma, redis);
  app.decorate("ads", ads);
  app.decorate("playback", new PlaybackService(prisma, redis, ads));
  app.addHook("onClose", async () => {
    if (!options.prisma) await prisma.$disconnect();
    if (!options.redis) redis.disconnect();
  });

  await app.register(helmet, {
    // La API solo devuelve JSON y archivos; la CSP de las páginas la ponen las apps Next.js.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(cors, {
    origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()),
    credentials: true,
    allowedHeaders: ["content-type", "x-tramia-client", "x-viewer-key", "authorization"],
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute", redis });
  await app.register(multipart, { limits: { fileSize: config.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });
  await app.register(authPlugin);

  app.setErrorHandler((rawError, req, reply) => {
    const error = rawError as Error & { statusCode?: number; code?: string; validation?: unknown };
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message, details: error.details });
    }
    if (error instanceof ZodError || (error as { validation?: unknown }).validation) {
      return reply.code(400).send({ error: "validation", message: "Datos no válidos", details: (error as Error).message });
    }
    const prismaCode = (error as { code?: string }).code;
    if (prismaCode === "P2002") return reply.code(409).send({ error: "conflict", message: "Ya existe un registro con esos datos" });
    if (prismaCode === "P2025") return reply.code(404).send({ error: "not_found", message: "Recurso no encontrado" });
    if (prismaCode === "P2003") return reply.code(409).send({ error: "conflict", message: "El registro está en uso o hace referencia a otro que no existe" });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: "request", message: error.message });
    void prismaCode;
    req.log.error(error);
    return reply.code(500).send({ error: "internal", message: "Error interno" });
  });

  app.get("/health", async () => {
    await prisma.$queryRaw`SELECT 1`;
    await redis.ping();
    return { ok: true };
  });

  // Archivos del almacenamiento local de desarrollo. En producción los sirve el CDN.
  app.get("/media/*", async (req, reply) => {
    const key = (req.params as { "*": string })["*"];
    const file = await app.storage.open(key);
    if (!file) return reply.code(404).send({ error: "not_found" });
    reply.header("cache-control", "public, max-age=3600");
    reply.type(file.contentType);
    return reply.send(file.stream);
  });

  await app.register(authRoutes, { prefix: "/v1/auth" });
  await app.register(catalogRoutes, { prefix: "/v1" });
  await app.register(libraryRoutes, { prefix: "/v1/me" });
  await app.register(playbackRoutes, { prefix: "/v1/playback" });
  await app.register(adsRoutes, { prefix: "/v1/ads" });
  await app.register(adminAuthRoutes, { prefix: "/v1/admin/auth" });
  await app.register(mediaRoutes, { prefix: "/v1/admin/media" });
  await app.register(adminRoutes, { prefix: "/v1/admin" });

  return app;
}
