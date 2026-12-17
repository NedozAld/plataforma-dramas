import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requirePermission } from "../../plugins/auth.ts";
import { adsAdminRoutes } from "./ads.ts";
import { contentRoutes } from "./content.ts";
import { systemRoutes } from "./system.ts";

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  await app.register(contentRoutes);
  await app.register(systemRoutes);
  await app.register(adsAdminRoutes);

  // Dashboard: solo tablas agregadas (docs/04), nunca las tablas de eventos.
  app.get("/dashboard", {
    preHandler: requirePermission("analytics.view"),
    schema: { querystring: z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }) },
  }, async (req) => {
    const db = app.prisma;
    const days = req.query.days;
    const [dramas, episodes, users, newUsers] = await Promise.all([
      db.drama.groupBy({ by: ["status"], _count: true }),
      db.episode.count({ where: { status: "published" } }),
      db.user.count({ where: { status: "active" } }),
      db.user.count({ where: { createdAt: { gte: new Date(Date.now() - days * 86400_000) } } }),
    ]);
    const daily = await db.$queryRaw<{ day: Date; qualified_views: number; active_viewers: number; completions: number; watched_seconds: bigint }[]>`
      SELECT day, qualified_views, active_viewers, completions, watched_seconds
      FROM daily_platform_statistics WHERE day >= current_date - ${days}::int ORDER BY day`;
    const top = await db.$queryRaw<{ drama_id: string; title: string; slug: string; views: bigint; completions: bigint }[]>`
      SELECT s.drama_id, d.title, d.slug, sum(s.qualified_views) views, sum(s.completions) completions
      FROM daily_drama_statistics s JOIN dramas d ON d.id = s.drama_id
      WHERE s.day >= current_date - ${days}::int
      GROUP BY s.drama_id, d.title, d.slug ORDER BY views DESC LIMIT 10`;
    const sourceErrors = await db.$queryRaw<{ episode_id: string; errors: bigint }[]>`
      SELECT episode_id, sum(source_errors) errors FROM daily_statistics
      WHERE day >= current_date - 7 AND source_errors > 0 GROUP BY episode_id ORDER BY errors DESC LIMIT 10`;
    const totals = daily.reduce(
      (t, d) => ({ views: t.views + d.qualified_views, completions: t.completions + d.completions, seconds: t.seconds + Number(d.watched_seconds) }),
      { views: 0, completions: 0, seconds: 0 },
    );
    return {
      content: { dramas: Object.fromEntries(dramas.map((d) => [d.status, d._count])), publishedEpisodes: episodes },
      users: { active: users, newInPeriod: newUsers },
      playback: {
        qualifiedViews: totals.views,
        completionRate: totals.views ? totals.completions / totals.views : 0,
        avgWatchMinutes: totals.views ? totals.seconds / totals.views / 60 : 0,
      },
      daily: daily.map((d) => ({ day: d.day, views: d.qualified_views, viewers: d.active_viewers, completions: d.completions })),
      topDramas: top.map((t) => ({ ...t, views: Number(t.views), completions: Number(t.completions) })),
      sourceErrors: sourceErrors.map((s) => ({ ...s, errors: Number(s.errors) })),
    };
  });
};
