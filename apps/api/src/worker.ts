// Proceso de tareas en segundo plano: transcodificación (cola en PostgreSQL) y tareas periódicas.
import { Redis } from "ioredis";
import { createPrismaClient } from "@tramia/db";
import { loadConfig } from "./config.ts";
import { LocalDiskStorage } from "./lib/storage.ts";
import { AdsDecisionService } from "./modules/ads/service.ts";
import { claimNextJob, requeueInterrupted } from "./modules/media/queue.ts";
import { PlaybackService } from "./modules/playback/service.ts";
import { aggregateAds, aggregatePlayback, expireLicenses, maintainPartitions } from "./jobs/stats.ts";
import { transcodeHls } from "./jobs/transcode.ts";

const config = loadConfig();
const db = createPrismaClient({ connectionString: config.DATABASE_URL, statementTimeoutMs: 60_000, maxConnections: 4 });
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const storage = new LocalDiskStorage(config.STORAGE_LOCAL_DIR);
const playback = new PlaybackService(db, redis, new AdsDecisionService(db, redis));

const log = (msg: string) => console.log(`[worker ${new Date().toISOString()}] ${msg}`);

// Transcodificación: un vídeo a la vez (FFmpeg ya usa todos los núcleos).
async function processMedia() {
  const job = await claimNextJob(db);
  if (!job) return null;
  log(`transcodificando ${job.asset_id}`);
  await transcodeHls(db, storage, job.id, job.asset_id, async (p) => {
    await db.videoProcessingJob.update({ where: { id: job.id }, data: { progress: p } });
  });
  return `vídeo listo ${job.asset_id}`;
}

const requeued = await requeueInterrupted(db);
if (requeued.count) log(`${requeued.count} trabajo(s) interrumpido(s) vuelven a la cola`);


/** Ejecuta `fn` cada `ms`, sin solapar ejecuciones y sin que un error pare el worker. */
function every(name: string, ms: number, fn: () => Promise<unknown>) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await fn();
      if (r) log(`${name}: ${JSON.stringify(r)}`);
    } catch (e) {
      log(`${name} falló: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, ms);
}

const timers = [
  every("vídeos", 3_000, processMedia),
  every("cerrar reproducciones abandonadas", 60_000, () => playback.closeStale(120)),
  every("estadísticas de reproducción", 5 * 60_000, () => aggregatePlayback(db)),
  every("estadísticas de publicidad", 15 * 60_000, () => aggregateAds(db)),
  every("particiones", 6 * 3600_000, () => maintainPartitions(db)),
  every("licencias caducadas", 3600_000, () => expireLicenses(db)),
];

log("worker iniciado");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    timers.forEach(clearInterval);
    await db.$disconnect();
    redis.disconnect();
    process.exit(0);
  });
}
