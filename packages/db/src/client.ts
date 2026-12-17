import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";

export interface CreateClientOptions {
  /** Cadena de conexión de PostgreSQL. Por defecto, DATABASE_URL. */
  connectionString?: string;
  /** Máximo de conexiones del pool (la API usa pocas; ver docs/03 §3.13). */
  maxConnections?: number;
  /** statement_timeout en milisegundos: 5 s en la API, 60 s en el worker. */
  statementTimeoutMs?: number;
}

/** Crea un cliente de Prisma sobre el driver estándar `pg` (sin servicios de pago de Prisma). */
export function createPrismaClient(options: CreateClientOptions = {}): PrismaClient {
  const connectionString = options.connectionString ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Falta DATABASE_URL: copia .env.example a .env y rellénalo.");
  }
  const adapter = new PrismaPg({
    connectionString,
    max: options.maxConnections ?? 10,
    statement_timeout: options.statementTimeoutMs ?? 5_000,
  });
  return new PrismaClient({ adapter });
}
