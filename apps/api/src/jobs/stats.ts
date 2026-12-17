// Agregados diarios (docs/04). Cada día afectado se recalcula entero a partir de las
// reproducciones: es idempotente y no depende de cuántas veces corra el job.
import type { PrismaClient } from "@tramia/db";

async function timezone(db: PrismaClient) {
  const s = await db.setting.findUnique({ where: { key: "analytics.timezone" } });
  return typeof s?.value === "string" ? s.value : "UTC";
}

export async function aggregatePlayback(db: PrismaClient) {
  const tz = await timezone(db);
  // Días con reproducciones aún sin agregar.
  const days = await db.$queryRaw<{ day: string }[]>`
    SELECT DISTINCT ((started_at AT TIME ZONE ${tz})::date)::text AS day
    FROM playback_sessions WHERE aggregated_at IS NULL AND ended_at IS NOT NULL`;
  for (const { day } of days) await recomputeDay(db, day, tz);
  return days.length;
}

export async function recomputeDay(db: PrismaClient, day: string, tz: string) {
  await db.$transaction(async (tx) => {
    const from = `(${"$1"}::date::timestamp AT TIME ZONE ${"$2"})`;
    const to = `((${"$1"}::date + 1)::timestamp AT TIME ZONE ${"$2"})`;
    const inDay = `started_at >= ${from} AND started_at < ${to}`;

    await tx.$executeRawUnsafe(`UPDATE playback_sessions SET aggregated_at = now()
      WHERE aggregated_at IS NULL AND ended_at IS NOT NULL AND ${inDay}`, day, tz);

    await tx.$executeRawUnsafe(`DELETE FROM daily_statistics WHERE day = $1::date`, day, tz);
    await tx.$executeRawUnsafe(`
      INSERT INTO daily_statistics (day, episode_id, drama_id, starts, qualified_views, registered_views, guest_views,
                                    repeat_views, unique_viewers, completions, watched_seconds, source_errors)
      SELECT $1::date, episode_id, (array_agg(drama_id))[1], count(*),
             count(*) FILTER (WHERE qualified AND NOT is_repeat),
             count(*) FILTER (WHERE qualified AND NOT is_repeat AND user_id IS NOT NULL),
             count(*) FILTER (WHERE qualified AND NOT is_repeat AND user_id IS NULL),
             count(*) FILTER (WHERE qualified AND is_repeat),
             count(DISTINCT viewer_key) FILTER (WHERE qualified),
             count(*) FILTER (WHERE completed),
             coalesce(sum(watched_seconds), 0),
             0
      FROM playback_sessions WHERE ended_at IS NOT NULL AND ${inDay}
      GROUP BY episode_id`, day, tz);
    await tx.$executeRawUnsafe(`
      UPDATE daily_statistics s SET source_errors = e.n
      FROM (SELECT episode_id, count(*) n FROM playback_events
            WHERE event_type = 'source_error' AND occurred_at >= ${from} AND occurred_at < ${to}
            GROUP BY episode_id) e
      WHERE s.day = $1::date AND s.episode_id = e.episode_id`, day, tz);

    await tx.$executeRawUnsafe(`DELETE FROM daily_drama_statistics WHERE day = $1::date`, day, tz);
    await tx.$executeRawUnsafe(`
      INSERT INTO daily_drama_statistics (day, drama_id, starts, qualified_views, registered_views, guest_views,
                                          repeat_views, unique_viewers, completions, watched_seconds)
      SELECT $1::date, drama_id, count(*),
             count(*) FILTER (WHERE qualified AND NOT is_repeat),
             count(*) FILTER (WHERE qualified AND NOT is_repeat AND user_id IS NOT NULL),
             count(*) FILTER (WHERE qualified AND NOT is_repeat AND user_id IS NULL),
             count(*) FILTER (WHERE qualified AND is_repeat),
             count(DISTINCT viewer_key) FILTER (WHERE qualified),
             count(*) FILTER (WHERE completed),
             coalesce(sum(watched_seconds), 0)
      FROM playback_sessions WHERE ended_at IS NOT NULL AND ${inDay}
      GROUP BY drama_id`, day, tz);

    await tx.$executeRawUnsafe(`DELETE FROM viewer_daily_activity WHERE day = $1::date`, day, tz);
    await tx.$executeRawUnsafe(`
      INSERT INTO viewer_daily_activity (day, viewer_key, user_id, views)
      SELECT $1::date, viewer_key, (array_agg(user_id) FILTER (WHERE user_id IS NOT NULL))[1],
             count(*) FILTER (WHERE qualified AND NOT is_repeat)
      FROM playback_sessions WHERE ended_at IS NOT NULL AND ${inDay}
      GROUP BY viewer_key`, day, tz);

    await tx.$executeRawUnsafe(`
      INSERT INTO daily_platform_statistics (day, active_viewers, active_users, new_users, qualified_views, guest_views, completions, watched_seconds)
      SELECT $1::date,
             (SELECT count(*) FROM viewer_daily_activity WHERE day = $1::date),
             (SELECT count(DISTINCT user_id) FROM viewer_daily_activity WHERE day = $1::date AND user_id IS NOT NULL),
             (SELECT count(*) FROM users WHERE created_at >= ${from} AND created_at < ${to}),
             coalesce(sum(qualified_views), 0), coalesce(sum(guest_views), 0), coalesce(sum(completions), 0), coalesce(sum(watched_seconds), 0)
      FROM daily_drama_statistics WHERE day = $1::date
      ON CONFLICT (day) DO UPDATE SET active_viewers = EXCLUDED.active_viewers, active_users = EXCLUDED.active_users,
        new_users = EXCLUDED.new_users, qualified_views = EXCLUDED.qualified_views, guest_views = EXCLUDED.guest_views,
        completions = EXCLUDED.completions, watched_seconds = EXCLUDED.watched_seconds`, day, tz);
  });
}

/** Estadísticas internas de publicidad de los últimos 2 días (recalculo completo). */
export async function aggregateAds(db: PrismaClient) {
  const tz = await timezone(db);
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM daily_ad_statistics WHERE day >= (now() AT TIME ZONE $1)::date - 1`, tz);
    await tx.$executeRawUnsafe(`
      INSERT INTO daily_ad_statistics (day, provider_id, placement_id, ad_unit_id, platform, breaks_issued, breaks_completed,
        requests, fills, impressions, starts, completions, skips, clicks, no_fills, errors, timeouts, blocked)
      SELECT (occurred_at AT TIME ZONE $1)::date, provider_id, placement_id, ad_unit_id, platform,
             count(DISTINCT ad_break_id) FILTER (WHERE event_type = 'request'),
             count(DISTINCT ad_break_id) FILTER (WHERE event_type = 'impression'),
             count(*) FILTER (WHERE event_type = 'request'),
             count(*) FILTER (WHERE event_type = 'filled'),
             count(*) FILTER (WHERE event_type = 'impression'),
             count(*) FILTER (WHERE event_type = 'start'),
             count(*) FILTER (WHERE event_type = 'complete'),
             count(*) FILTER (WHERE event_type = 'skip'),
             count(*) FILTER (WHERE event_type = 'click'),
             count(*) FILTER (WHERE event_type = 'no_fill'),
             count(*) FILTER (WHERE event_type = 'error'),
             count(*) FILTER (WHERE event_type = 'timeout'),
             count(*) FILTER (WHERE event_type = 'blocked')
      FROM ad_events
      WHERE occurred_at >= ((now() AT TIME ZONE $1)::date - 1)::timestamp AT TIME ZONE $1
        AND ad_unit_id IS NOT NULL AND provider_id IS NOT NULL
      GROUP BY 1, 2, 3, 4, 5`, tz);
  });
}

/** Particiones mensuales: siempre 6 meses por delante; retención de 13 meses. */
export async function maintainPartitions(db: PrismaClient) {
  for (const table of ["playback_sessions", "playback_events", "viewer_daily_activity", "ad_breaks", "ad_events"]) {
    await db.$queryRawUnsafe(`SELECT create_monthly_partitions($1::regclass, now()::date, 7)`, table);
    await db.$queryRawUnsafe(`SELECT drop_monthly_partitions_before($1::regclass, (now() - interval '13 months')::date)`, table);
  }
}

/** Despublica los dramas con la licencia caducada y lo deja en la auditoría. */
export async function expireLicenses(db: PrismaClient) {
  const expired = await db.drama.findMany({ where: { status: "published", licenseExpiresAt: { lt: new Date() } }, select: { id: true, title: true } });
  for (const d of expired) {
    await db.$transaction([
      db.drama.update({ where: { id: d.id }, data: { status: "draft" } }),
      db.featuredItem.deleteMany({ where: { dramaId: d.id } }),
      db.adminAuditLog.create({ data: { action: "drama.license_expired", entityType: "drama", entityId: d.id, after: { title: d.title } } }),
    ]);
  }
  return expired.length;
}
