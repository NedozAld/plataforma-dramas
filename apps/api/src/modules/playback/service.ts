// Reproducción y estadísticas (docs/04). Los heartbeats van a Redis; a PostgreSQL llega
// una fila por reproducción al terminar (o cuando el worker cierra las abandonadas).
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import type { PrismaClient } from "@tramia/db";
import type { AdsDecisionService } from "../ads/service.ts";

const SESSION_TTL_SECONDS = 2 * 3600;
const REPEAT_WINDOW_SECONDS = 30 * 60;
export const OPEN_SESSIONS_KEY = "pb:open";

export type PlaybackState = {
  id: string;
  episodeId: string;
  dramaId: string;
  sourceId: string;
  userId: string;
  viewerKey: string;
  platform: "web" | "ios" | "android";
  startedAt: number;
  lastHeartbeatAt: number;
  startPosition: number;
  maxPosition: number;
  lastPosition: number;
  watched: number;
  duration: number;
  qualified: boolean;
  completed: boolean;
  isRepeat: boolean;
};

export interface QualifyRules {
  qualifySeconds: number;
  qualifyRatio: number;
}

/** Vista válida: ≥ 30 s, o ≥ 50 % si el capítulo dura menos de 60 s. */
export function isQualified(watched: number, duration: number, rules: QualifyRules) {
  return duration < 60 ? watched >= duration * rules.qualifyRatio : watched >= rules.qualifySeconds;
}

/** Finalización: llegó al 90 % y vio al menos la mitad (adelantar hasta el final no cuenta). */
export function isCompleted(maxPosition: number, watched: number, duration: number) {
  return maxPosition >= duration * 0.9 && watched >= duration * 0.5;
}

export class PlaybackService {
  constructor(private db: PrismaClient, private redis: Redis, private ads: AdsDecisionService) {}

  private key = (id: string) => `pb:${id}`;

  async rules(): Promise<QualifyRules> {
    const rows = await this.db.setting.findMany({ where: { key: { in: ["playback.qualify_seconds", "playback.qualify_ratio"] } } });
    const m = new Map(rows.map((r) => [r.key, r.value]));
    return {
      qualifySeconds: Number(m.get("playback.qualify_seconds") ?? 30),
      qualifyRatio: Number(m.get("playback.qualify_ratio") ?? 0.5),
    };
  }

  async start(input: { episodeId: string; sourceId?: string; platform: "web" | "ios" | "android"; positionSeconds: number; viewerKey: string; userId: string | null }) {
    const e = await this.db.episode.findFirst({
      where: { id: input.episodeId, status: "published", season: { status: "published", drama: { status: "published" } } },
      select: { id: true, dramaId: true, durationSeconds: true },
    });
    if (!e || !e.durationSeconds) return null;

    const repeatKey = `pb:recent:${input.viewerKey}:${e.id}`;
    const isRepeat = (await this.redis.exists(repeatKey)) === 1;
    const now = Date.now();
    const st: PlaybackState = {
      id: randomUUID(),
      episodeId: e.id,
      dramaId: e.dramaId,
      sourceId: input.sourceId ?? "",
      userId: input.userId ?? "",
      viewerKey: input.viewerKey,
      platform: input.platform,
      startedAt: now,
      lastHeartbeatAt: now,
      startPosition: input.positionSeconds,
      maxPosition: input.positionSeconds,
      lastPosition: input.positionSeconds,
      watched: 0,
      duration: e.durationSeconds,
      qualified: false,
      completed: false,
      isRepeat,
    };
    await this.write(st);
    await this.redis.zadd(OPEN_SESSIONS_KEY, now, st.id);
    await this.ads.countEpisode(input.viewerKey, "started");
    return { sessionId: st.id, heartbeatSeconds: 15 };
  }

  async heartbeat(id: string, viewerKey: string, positionSeconds: number, watchedDelta: number) {
    const st = await this.read(id);
    if (!st || st.viewerKey !== viewerKey) return null;
    const now = Date.now();
    // Anti-fraude: no se acepta más tiempo visto que el tiempo real transcurrido (+5 s de margen).
    const elapsed = Math.max(0, (now - st.lastHeartbeatAt) / 1000);
    const delta = Math.min(watchedDelta, Math.ceil(elapsed) + 5);
    st.watched = Math.min(st.duration * 3, st.watched + delta);
    st.lastPosition = Math.min(positionSeconds, st.duration);
    st.maxPosition = Math.max(st.maxPosition, st.lastPosition);
    st.lastHeartbeatAt = now;

    const rules = await this.rules();
    const becameQualified = !st.qualified && isQualified(st.watched, st.duration, rules);
    if (becameQualified) {
      st.qualified = true;
      if (!st.isRepeat) await this.ads.countEpisode(viewerKey, "qualified");
      await this.redis.set(`pb:recent:${viewerKey}:${st.episodeId}`, "1", "EX", REPEAT_WINDOW_SECONDS);
    }
    if (!st.completed && isCompleted(st.maxPosition, st.watched, st.duration)) st.completed = true;
    await this.write(st);
    await this.redis.zadd(OPEN_SESSIONS_KEY, now, st.id);
    if (st.userId) await this.saveHistory(st);
    return { qualified: st.qualified, completed: st.completed };
  }

  async event(id: string, viewerKey: string, type: "source_error" | "source_switch" | "complete" | "end", data: { positionSeconds?: number; sourceId?: string; errorCode?: string }) {
    const st = await this.read(id);
    if (!st || st.viewerKey !== viewerKey) return null;
    if (type === "source_error" || type === "source_switch") {
      await this.db.playbackEvent.create({
        data: {
          id: randomUUID(),
          sessionId: st.id,
          episodeId: st.episodeId,
          sourceId: data.sourceId ?? (st.sourceId || null),
          eventType: type,
          positionSeconds: data.positionSeconds ?? null,
          errorCode: data.errorCode ?? null,
        },
      });
      if (type === "source_switch" && data.sourceId) {
        st.sourceId = data.sourceId;
        await this.write(st);
      }
      if (type === "source_error" && data.sourceId) {
        await this.db.videoSource.updateMany({ where: { id: data.sourceId }, data: { lastErrorAt: new Date() } });
      }
      return { ok: true };
    }
    if (data.positionSeconds !== undefined) {
      st.lastPosition = Math.min(data.positionSeconds, st.duration);
      st.maxPosition = Math.max(st.maxPosition, st.lastPosition);
    }
    if (type === "complete" && isCompleted(st.maxPosition, st.watched, st.duration)) st.completed = true;
    if (type === "end" || type === "complete") await this.close(st);
    return { ok: true };
  }

  /** Persiste la reproducción en PostgreSQL y la borra de Redis. */
  async close(st: PlaybackState) {
    await this.db.playbackSession.create({
      data: {
        id: st.id,
        startedAt: new Date(st.startedAt),
        episodeId: st.episodeId,
        dramaId: st.dramaId,
        sourceId: st.sourceId || null,
        userId: st.userId || null,
        viewerKey: st.viewerKey,
        platform: st.platform,
        startPositionSeconds: st.startPosition,
        maxPositionSeconds: st.maxPosition,
        watchedSeconds: Math.round(st.watched),
        episodeDurationSeconds: st.duration,
        qualified: st.qualified,
        completed: st.completed,
        isRepeat: st.isRepeat,
        lastHeartbeatAt: new Date(st.lastHeartbeatAt),
        endedAt: new Date(),
      },
    });
    if (st.userId) await this.saveHistory(st);
    await this.redis.multi().del(this.key(st.id)).zrem(OPEN_SESSIONS_KEY, st.id).exec();
  }

  /** Cierra las reproducciones sin heartbeat desde hace `idleSeconds` (la usa el worker). */
  async closeStale(idleSeconds = 120) {
    const ids = await this.redis.zrangebyscore(OPEN_SESSIONS_KEY, 0, Date.now() - idleSeconds * 1000, "LIMIT", 0, 500);
    let closed = 0;
    for (const id of ids) {
      const st = await this.read(id);
      if (st) {
        await this.close(st);
        closed++;
      } else {
        await this.redis.zrem(OPEN_SESSIONS_KEY, id);
      }
    }
    return closed;
  }

  private async saveHistory(st: PlaybackState) {
    const now = new Date();
    await this.db.watchHistory.upsert({
      where: { userId_episodeId: { userId: st.userId, episodeId: st.episodeId } },
      create: {
        userId: st.userId,
        episodeId: st.episodeId,
        dramaId: st.dramaId,
        positionSeconds: st.lastPosition,
        durationSeconds: st.duration,
        completed: st.completed,
        lastWatchedAt: now,
      },
      update: { positionSeconds: st.lastPosition, durationSeconds: st.duration, completed: st.completed, lastWatchedAt: now },
    });
  }

  private async write(st: PlaybackState) {
    await this.redis.set(this.key(st.id), JSON.stringify(st), "EX", SESSION_TTL_SECONDS);
  }

  private async read(id: string): Promise<PlaybackState | null> {
    const raw = await this.redis.get(this.key(id));
    return raw ? (JSON.parse(raw) as PlaybackState) : null;
  }
}
