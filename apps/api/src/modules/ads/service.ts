// Decisión de pausas publicitarias (docs/07 §7.4).
//
// - Un anuncio cada N capítulos (ad_settings.episodes_per_break), SOLO entre capítulos.
// - El contador vive en Redis por espectador y sesión de navegación: se conserva al cambiar
//   de drama y caduca tras `session_idle_minutes` de inactividad (nueva sesión = nuevo ciclo).
// - Se reinicia solo cuando el cliente confirma que el anuncio se mostró (impresión real).
// - Un fallo nunca bloquea la reproducción: el cliente continúa con el capítulo.
// - Nada de anuncios simulados: si no hay inventario real, no hay pausa.
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import type { AdBreakDecision } from "@tramia/contracts";
import type { AdSetting, PrismaClient } from "@tramia/db";

const SETTINGS_CACHE_KEY = "ads:settings";

type CycleState = {
  sessionId: string;
  count: number;
  attempts: number;
  lastBreakAt: number;
  pendingBreakId: string;
  pendingBreakAt: number;
};

export class AdsDecisionService {
  constructor(private db: PrismaClient, private redis: Redis) {}

  async settings(): Promise<AdSetting> {
    const cached = await this.redis.get(SETTINGS_CACHE_KEY);
    if (cached) return { ...JSON.parse(cached), updatedAt: new Date() } as AdSetting;
    const s = await this.db.adSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    await this.redis.set(SETTINGS_CACHE_KEY, JSON.stringify(s), "EX", 60);
    return s;
  }

  async invalidateSettings() {
    await this.redis.del(SETTINGS_CACHE_KEY);
  }

  private sessionKey = (vk: string) => `ads:session:${vk}`;
  private persistKey = (vk: string) => `ads:persist:${vk}`;

  /** Lee el ciclo del espectador; si su sesión de navegación caducó, empieza otro. */
  private async load(vk: string, s: AdSetting): Promise<CycleState> {
    const h = await this.redis.hgetall(this.sessionKey(vk));
    if (h.sessionId) {
      return {
        sessionId: h.sessionId,
        count: Number(h.count ?? 0),
        attempts: Number(h.attempts ?? 0),
        lastBreakAt: Number(h.lastBreakAt ?? 0),
        pendingBreakId: h.pendingBreakId ?? "",
        pendingBreakAt: Number(h.pendingBreakAt ?? 0),
      };
    }
    // Nueva sesión de navegación.
    let count = 0;
    if (s.returnBehavior === "keep_cycle") count = Number((await this.redis.get(this.persistKey(vk))) ?? 0);
    return { sessionId: randomUUID(), count, attempts: 0, lastBreakAt: 0, pendingBreakId: "", pendingBreakAt: 0 };
  }

  private async save(vk: string, st: CycleState, s: AdSetting) {
    const key = this.sessionKey(vk);
    await this.redis
      .multi()
      .hset(key, {
        sessionId: st.sessionId,
        count: st.count,
        attempts: st.attempts,
        lastBreakAt: st.lastBreakAt,
        pendingBreakId: st.pendingBreakId,
        pendingBreakAt: st.pendingBreakAt,
      })
      .expire(key, s.sessionIdleMinutes * 60)
      .exec();
    if (s.returnBehavior === "keep_cycle") {
      await this.redis.set(this.persistKey(vk), st.count, "EX", s.persistentTtlHours * 3600);
    }
  }

  /** Suma un capítulo al ciclo (reproducción válida o iniciada, según count_rule). */
  async countEpisode(vk: string, rule: "qualified" | "started") {
    const s = await this.settings();
    if (!s.adsEnabled || s.countRule !== rule) return;
    const st = await this.load(vk, s);
    st.count += 1;
    await this.save(vk, st, s);
  }

  /** Decide si antes del capítulo `nextEpisodeId` va una pausa. Idempotente entre pestañas. */
  async decide(input: { viewerKey: string; userId: string | null; nextEpisodeId: string; platform: "web" | "ios" | "android" }): Promise<AdBreakDecision> {
    const s = await this.settings();
    if (!s.adsEnabled) return { show: false, reason: "disabled" };

    const vk = input.viewerKey;
    // Bloqueo corto: dos pestañas pidiendo a la vez no generan dos pausas.
    const lockKey = `ads:lock:${vk}`;
    const locked = await this.redis.set(lockKey, "1", "EX", 5, "NX");
    if (!locked) return { show: false, reason: "busy" };
    try {
      const st = await this.load(vk, s);
      const now = Date.now();

      // Pausa pendiente reciente: se devuelve la misma (recarga o segunda pestaña).
      if (st.pendingBreakId && now - st.pendingBreakAt < (s.breakTimeoutSeconds + 30) * 1000) {
        const units = await this.inventory(input.platform);
        if (units.length) return { show: true, breakId: st.pendingBreakId, timeoutSeconds: s.breakTimeoutSeconds, units };
      }

      if (st.count < s.episodesPerBreak) {
        await this.save(vk, st, s);
        return { show: false, reason: "not_due" };
      }
      if (st.lastBreakAt && now - st.lastBreakAt < s.minSecondsBetweenBreaks * 1000) {
        return { show: false, reason: "too_soon" };
      }
      if (st.attempts >= s.maxAttemptsPerCycle) {
        // Se agotaron los intentos de este ciclo: empieza otro sin anuncio.
        st.count = 0;
        st.attempts = 0;
        await this.save(vk, st, s);
        return { show: false, reason: "max_attempts" };
      }

      const units = await this.inventory(input.platform);
      if (units.length === 0) return { show: false, reason: "no_inventory" };

      const placement = await this.db.adPlacement.findUniqueOrThrow({ where: { key: "episode_transition" } });
      const episode = await this.db.episode.findUnique({ where: { id: input.nextEpisodeId }, select: { dramaId: true } });
      if (!episode) return { show: false, reason: "unknown_episode" };

      const breakId = randomUUID();
      st.attempts += 1;
      await this.db.adBreak.create({
        data: {
          id: breakId,
          viewerKey: vk,
          userId: input.userId,
          adSessionId: st.sessionId,
          platform: input.platform,
          placementId: placement.id,
          triggerEpisodeId: input.nextEpisodeId,
          dramaId: episode.dramaId,
          counterValue: st.count,
          attemptNumber: st.attempts,
        },
      });
      st.pendingBreakId = breakId;
      st.pendingBreakAt = now;
      await this.save(vk, st, s);
      return { show: true, breakId, timeoutSeconds: s.breakTimeoutSeconds, units };
    } finally {
      await this.redis.del(lockKey);
    }
  }

  /** Resultado informado por el cliente tras intentar mostrar la pausa. */
  async result(viewerKey: string, breakId: string, status: "completed" | "skipped" | "no_fill" | "error" | "timeout" | "blocked", adUnitId?: string) {
    const s = await this.settings();
    const st = await this.load(viewerKey, s);
    const brk = await this.db.adBreak.findFirst({ where: { id: breakId, viewerKey } });
    if (!brk || brk.status !== "pending") return { ok: false };

    await this.db.adBreak.updateMany({
      where: { id: breakId, createdAt: brk.createdAt },
      data: { status, resolvedAt: new Date(), servedUnitId: adUnitId ?? null },
    });

    // «completed» y «skipped» significan que el anuncio se llegó a mostrar: el ciclo termina.
    const shown = status === "completed" || status === "skipped";
    if (shown || s.onFailure === "reset") {
      st.count = 0;
      st.attempts = 0;
      if (shown) st.lastBreakAt = Date.now();
    } else if (st.attempts >= s.maxAttemptsPerCycle) {
      st.count = 0;
      st.attempts = 0;
    }
    st.pendingBreakId = "";
    st.pendingBreakAt = 0;
    await this.save(viewerKey, st, s);
    return { ok: true };
  }

  /** Unidades activas de la pausa entre capítulos, de proveedores aprobados. */
  async inventory(platform: "web" | "ios" | "android") {
    const rows = await this.db.adPlacementUnit.findMany({
      where: {
        isActive: true,
        placement: { key: "episode_transition", isActive: true },
        adUnit: { isActive: true, platform, provider: { status: "approved" } },
      },
      orderBy: { priority: "asc" },
      include: { adUnit: { include: { provider: true } } },
    });
    return rows.map((r) => ({ adUnitId: r.adUnit.id, provider: r.adUnit.provider.key, format: r.adUnit.format, unitRef: r.adUnit.unitRef }));
  }

  /** Configuración pública de los espacios en página. Sin secretos: solo IDs públicos. */
  async publicSlots(platform: "web" | "ios" | "android") {
    const s = await this.settings();
    if (!s.adsEnabled) return { enabled: false, slots: [] };
    const placements = await this.db.adPlacement.findMany({
      where: { kind: "slot", isActive: true },
      include: {
        units: {
          where: { isActive: true, adUnit: { isActive: true, platform, provider: { status: "approved" } } },
          orderBy: { priority: "asc" },
          include: { adUnit: { include: { provider: true } } },
        },
      },
    });
    return {
      enabled: true,
      slots: placements
        .filter((p) => p.units.length)
        .map((p) => ({
          placement: p.key,
          units: p.units.map((u) => ({ adUnitId: u.adUnit.id, provider: u.adUnit.provider.key, format: u.adUnit.format, unitRef: u.adUnit.unitRef })),
        })),
    };
  }
}
