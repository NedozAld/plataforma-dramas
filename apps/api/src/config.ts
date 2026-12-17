import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  // Orígenes del navegador autorizados (web pública y panel), separados por comas.
  CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001"),
  // URL pública con la que se sirven los archivos del almacenamiento local de desarrollo.
  PUBLIC_API_URL: z.string().default("http://localhost:4000"),
  STORAGE_LOCAL_DIR: z.string().default("../../storage"),
  COOKIE_SECURE: z.stringbool().default(false),
  COOKIE_DOMAIN: z.string().optional(),
  UPLOAD_MAX_MB: z.coerce.number().int().default(2048),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Configuración inválida: ${z.prettifyError(parsed.error)}`);
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.COOKIE_SECURE) {
    throw new Error("En producción COOKIE_SECURE debe ser true.");
  }
  return parsed.data;
}
