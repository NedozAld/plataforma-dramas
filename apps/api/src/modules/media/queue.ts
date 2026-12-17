// Cola de procesamiento de vídeo sobre PostgreSQL (tabla video_processing_jobs).
// El worker toma los trabajos con FOR UPDATE SKIP LOCKED: varios workers no cogen el mismo.
// Sustituye a BullMQ: menos piezas y funciona con cualquier servidor compatible con Redis.
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@tramia/db";

/** Registra el trabajo; el índice único parcial impide dos transcodificaciones activas del mismo vídeo. */
export async function enqueueTranscode(app: FastifyInstance, assetId: string, userId: string) {
  const job = await app.prisma.videoProcessingJob.create({
    data: { assetId, jobType: "transcode_hls", requestedById: userId },
  });
  return job.id;
}

/** Reserva el siguiente trabajo pendiente o devuelve null. */
export async function claimNextJob(db: PrismaClient): Promise<{ id: string; asset_id: string } | null> {
  const rows = await db.$queryRaw<{ id: string; asset_id: string }[]>`
    UPDATE video_processing_jobs SET status = 'running', started_at = now()
    WHERE id = (
      SELECT id FROM video_processing_jobs
      WHERE status = 'queued' AND job_type = 'transcode_hls'
      ORDER BY queued_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1)
    RETURNING id, asset_id`;
  return rows[0] ?? null;
}

/** Al arrancar: los trabajos que quedaron «running» por un worker caído vuelven a la cola. */
export async function requeueInterrupted(db: PrismaClient) {
  return db.videoProcessingJob.updateMany({ where: { status: "running" }, data: { status: "queued", startedAt: null } });
}
