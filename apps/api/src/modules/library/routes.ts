import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { paginationQuery, uuid } from "@tramia/contracts";
import { notFound } from "../../lib/errors.ts";
import { skipTake } from "../../lib/pagination.ts";
import { requireUser } from "../../plugins/auth.ts";
import { cardInclude, episodeInclude, publishedDrama, toCard, toEpisodeSummary } from "../catalog/mappers.ts";

/** Biblioteca del usuario registrado: favoritos y «continuar viendo». */
export const libraryRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;

  app.get("/favorites", { schema: { querystring: paginationQuery } }, async (req) => {
    const { user } = requireUser(req);
    const where = { userId: user.id, drama: publishedDrama };
    const [total, rows] = await Promise.all([
      db.favorite.count({ where }),
      db.favorite.findMany({ where, include: { drama: { include: cardInclude } }, orderBy: { createdAt: "desc" }, ...skipTake(req.query.page, req.query.pageSize) }),
    ]);
    return { items: rows.map((f) => toCard(f.drama)), page: req.query.page, pageSize: req.query.pageSize, total };
  });

  app.get("/favorites/:dramaId", { schema: { params: z.object({ dramaId: uuid }) } }, async (req) => {
    const { user } = requireUser(req);
    const f = await db.favorite.findUnique({ where: { userId_dramaId: { userId: user.id, dramaId: req.params.dramaId } } });
    return { favorite: Boolean(f) };
  });

  app.put("/favorites/:dramaId", { schema: { params: z.object({ dramaId: uuid }) } }, async (req) => {
    const { user } = requireUser(req);
    const drama = await db.drama.findFirst({ where: { id: req.params.dramaId, ...publishedDrama } });
    if (!drama) throw notFound("Drama");
    await db.favorite.upsert({
      where: { userId_dramaId: { userId: user.id, dramaId: drama.id } },
      create: { userId: user.id, dramaId: drama.id },
      update: {},
    });
    return { favorite: true };
  });

  app.delete("/favorites/:dramaId", { schema: { params: z.object({ dramaId: uuid }) } }, async (req) => {
    const { user } = requireUser(req);
    await db.favorite.deleteMany({ where: { userId: user.id, dramaId: req.params.dramaId } });
    return { favorite: false };
  });

  // Último capítulo visto de cada drama, sin terminar o con siguiente disponible.
  app.get("/continue-watching", async (req) => {
    const { user } = requireUser(req);
    const rows = await db.$queryRaw<{ episode_id: string; position_seconds: number; duration_seconds: number }[]>`
      SELECT DISTINCT ON (h.drama_id) h.episode_id, h.position_seconds, h.duration_seconds
      FROM watch_history h
      JOIN dramas d ON d.id = h.drama_id AND d.status = 'published'
      JOIN episodes e ON e.id = h.episode_id AND e.status = 'published'
      WHERE h.user_id = ${user.id}::uuid AND NOT h.completed
      ORDER BY h.drama_id, h.last_watched_at DESC`;
    if (rows.length === 0) return [];
    const episodes = await db.episode.findMany({
      where: { id: { in: rows.map((r) => r.episode_id) } },
      include: { ...episodeInclude, season: { include: { drama: { include: cardInclude } } } },
    });
    const byId = new Map(episodes.map((e) => [e.id, e]));
    return rows
      .flatMap((r) => {
        const e = byId.get(r.episode_id);
        if (!e) return [];
        return [{
          drama: toCard(e.season.drama),
          episode: toEpisodeSummary(e),
          positionSeconds: r.position_seconds,
          progress: Math.min(1, r.position_seconds / Math.max(1, r.duration_seconds)),
        }];
      })
      .slice(0, 20);
  });

  app.delete("/history", async (req) => {
    const { user } = requireUser(req);
    const r = await db.watchHistory.deleteMany({ where: { userId: user.id } });
    return { deleted: r.count };
  });
};
