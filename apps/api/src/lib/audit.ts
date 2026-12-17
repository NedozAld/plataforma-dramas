import type { FastifyRequest } from "fastify";
import type { Prisma } from "@tramia/db";

type Tx = Prisma.TransactionClient;

/** Registra un cambio administrativo. Debe llamarse dentro de la misma transacción que el cambio. */
export async function audit(
  tx: Tx,
  req: FastifyRequest,
  action: string,
  entityType: string,
  entityId: string | number | null,
  before?: unknown,
  after?: unknown,
) {
  await tx.adminAuditLog.create({
    data: {
      actorUserId: req.auth?.user.id ?? null,
      actorSessionId: req.auth?.sessionId ?? null,
      action,
      entityType,
      entityId: entityId === null ? null : String(entityId),
      before: toJson(before),
      after: toJson(after),
      ip: req.ip,
      userAgent: req.headers["user-agent"]?.slice(0, 500) ?? null,
      requestId: req.id,
    },
  });
}

// BigInt y Date no son JSON: se convierten antes de guardarlos.
function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as Prisma.InputJsonValue;
}
