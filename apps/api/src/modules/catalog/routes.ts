import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { catalogQuery, slug, uuid, type DramaDetail, type EpisodePlayback, type Paginated, type DramaCard } from "@tramia/contracts";
import { Prisma } from "@tramia/db";
import { notFound } from "../../lib/errors.ts";
import { skipTake } from "../../lib/pagination.ts";
import { assetInclude, cardInclude, episodeInclude, fileUrl, imageRef, publishedDrama, toCard, toEpisodeSummary } from "./mappers.ts";

export const catalogRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;

  app.get("/genres", async () =>
    db.genre.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, slug: true, name: true } }));

  app.get("/categories", async () =>
    db.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, slug: true, name: true } }));

  /** Dramas más vistos en los últimos `days` días (solo tablas agregadas, nunca eventos). */
  async function popularIds(days: number, limit: number): Promise<string[]> {
    const rows = await db.$queryRaw<{ drama_id: string }[]>`
      SELECT s.drama_id FROM daily_drama_statistics s
      JOIN dramas d ON d.id = s.drama_id AND d.status = 'published'
      WHERE s.day >= current_date - ${days}::int
      GROUP BY s.drama_id ORDER BY sum(s.qualified_views) DESC LIMIT ${limit}`;
    return rows.map((r) => r.drama_id);
  }

  async function cardsByIds(ids: string[]): Promise<DramaCard[]> {
    if (ids.length === 0) return [];
    const rows = await db.drama.findMany({ where: { id: { in: ids }, ...publishedDrama }, include: cardInclude });
    const byId = new Map(rows.map((r) => [r.id, toCard(r)]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  app.get("/home", async () => {
    const now = new Date();
    const featured = await db.featuredItem.findMany({
      where: { placement: "home_hero", startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], drama: publishedDrama },
      orderBy: { position: "asc" },
      take: 6,
      include: {
        drama: {
          include: {
            ...cardInclude,
            images: { where: { kind: { in: ["poster", "backdrop"] } }, include: { asset: { include: assetInclude } } },
          },
        },
      },
    });
    const recent = await db.drama.findMany({ where: publishedDrama, include: cardInclude, orderBy: { publishedAt: "desc" }, take: 18 });
    const popular = await cardsByIds(await popularIds(30, 18));
    const genres = await db.genre.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 6 });
    const rows = [];
    for (const g of genres) {
      const dramas = await db.drama.findMany({
        where: { ...publishedDrama, genres: { some: { genreId: g.id } } },
        include: cardInclude,
        orderBy: { publishedAt: "desc" },
        take: 18,
      });
      if (dramas.length) rows.push({ title: g.name, href: `/catalogo?genero=${g.slug}`, items: dramas.map(toCard) });
    }
    return {
      hero: featured.map((f) => {
        const backdrop = f.drama.images.find((i) => i.kind === "backdrop");
        return { ...toCard(f.drama), backdrop: imageRef(backdrop?.asset, f.drama.title) };
      }),
      rows: [
        ...(popular.length ? [{ title: "Lo más visto", href: "/catalogo?orden=popular", items: popular }] : []),
        ...(recent.length ? [{ title: "Novedades", href: "/catalogo", items: recent.map(toCard) }] : []),
        ...rows,
      ],
    };
  });

  app.get("/dramas", { schema: { querystring: catalogQuery } }, async (req): Promise<Paginated<DramaCard>> => {
    const { page, pageSize, q, genre, category, sort } = req.query;
    const where: Prisma.DramaWhereInput = {
      ...publishedDrama,
      ...(genre ? { genres: { some: { genre: { slug: genre } } } } : {}),
      ...(category ? { categories: { some: { category: { slug: category } } } } : {}),
    };

    if (q) {
      // Texto completo (español, sin tildes) + trigramas para errores de escritura y búsquedas parciales.
      const ids = await db.$queryRaw<{ id: string }[]>`
        SELECT d.id FROM dramas d
        WHERE d.status = 'published' AND (
          d.search_vector @@ websearch_to_tsquery('spanish', f_unaccent(${q}))
          OR f_unaccent(d.title) ILIKE '%' || f_unaccent(${q}) || '%'
          OR similarity(f_unaccent(d.title), f_unaccent(${q})) > 0.3)
        ORDER BY ts_rank(d.search_vector, websearch_to_tsquery('spanish', f_unaccent(${q}))) DESC,
                 similarity(f_unaccent(d.title), f_unaccent(${q})) DESC
        LIMIT 500`;
      where.id = { in: ids.map((r) => r.id) };
      const all = await db.drama.findMany({ where, include: cardInclude });
      const order = new Map(ids.map((r, i) => [r.id, i]));
      all.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
      const { skip, take } = skipTake(page, pageSize);
      return { items: all.slice(skip, skip + take).map(toCard), page, pageSize, total: all.length };
    }

    if (sort === "popular") {
      const ranked = await popularIds(30, 500);
      const filtered = await db.drama.findMany({ where: { ...where, id: { in: ranked } }, select: { id: true } });
      const allowed = new Set(filtered.map((f) => f.id));
      const ids = ranked.filter((id) => allowed.has(id));
      const rest = await db.drama.findMany({ where: { ...where, id: { notIn: ids } }, select: { id: true }, orderBy: { publishedAt: "desc" } });
      const all = [...ids, ...rest.map((r) => r.id)];
      const { skip, take } = skipTake(page, pageSize);
      return { items: await cardsByIds(all.slice(skip, skip + take)), page, pageSize, total: all.length };
    }

    const [total, rows] = await Promise.all([
      db.drama.count({ where }),
      db.drama.findMany({
        where,
        include: cardInclude,
        orderBy: sort === "title" ? { title: "asc" } : { publishedAt: "desc" },
        ...skipTake(page, pageSize),
      }),
    ]);
    return { items: rows.map(toCard), page, pageSize, total };
  });

  app.get("/dramas/:slug", { schema: { params: z.object({ slug }) } }, async (req, reply) => {
    const d = await db.drama.findFirst({
      where: { slug: req.params.slug, ...publishedDrama },
      include: {
        ...cardInclude,
        images: { where: { kind: { in: ["poster", "backdrop"] } }, include: { asset: { include: assetInclude } } },
        categories: { include: { category: true } },
        seasons: {
          where: { status: "published" },
          orderBy: { sortOrder: "asc" },
          include: { episodes: { where: { status: "published" }, orderBy: { episodeNumber: "asc" }, include: episodeInclude } },
        },
      },
    });
    if (!d) {
      const old = await db.dramaSlugHistory.findUnique({ where: { oldSlug: req.params.slug }, include: { drama: true } });
      if (old && old.drama.status === "published") return reply.code(301).send({ redirect: old.drama.slug });
      throw notFound("Drama");
    }
    const backdrop = d.images.find((i) => i.kind === "backdrop");
    const detail: DramaDetail = {
      ...toCard(d),
      originalTitle: d.originalTitle,
      description: d.description,
      countryCode: d.countryCode,
      releaseYear: d.releaseYear,
      maturity: d.maturity,
      orientation: d.orientation,
      backdrop: imageRef(backdrop?.asset, d.title),
      categories: d.categories.filter((c) => c.category.isActive).map((c) => ({ slug: c.category.slug, name: c.category.name })),
      seasons: d.seasons.map((s) => ({ id: s.id, number: s.seasonNumber, title: s.title, episodes: s.episodes.map(toEpisodeSummary) })),
    };
    return detail;
  });

  app.get("/episodes/:id/play", { schema: { params: z.object({ id: uuid }) } }, async (req): Promise<EpisodePlayback> => {
    const e = await db.episode.findFirst({
      where: { id: req.params.id, status: "published", season: { status: "published", drama: publishedDrama } },
      include: {
        ...episodeInclude,
        season: { include: { drama: true } },
        sources: {
          where: { isActive: true },
          orderBy: { priority: "asc" },
          include: { mediaFile: { include: { storage: true, asset: true } } },
        },
      },
    });
    if (!e) throw notFound("Capítulo");

    // Orden de reproducción: temporadas por sort_order y capítulos por número.
    const siblings = await db.episode.findMany({
      where: { dramaId: e.dramaId, status: "published", season: { status: "published" } },
      select: { id: true, episodeNumber: true, season: { select: { sortOrder: true } } },
    });
    siblings.sort((a, b) => a.season.sortOrder - b.season.sortOrder || a.episodeNumber - b.episodeNumber);
    const idx = siblings.findIndex((s) => s.id === e.id);
    const next = siblings[idx + 1];
    const prev = siblings[idx - 1];

    let resumeAtSeconds = 0;
    if (req.auth) {
      const h = await db.watchHistory.findUnique({ where: { userId_episodeId: { userId: req.auth.user.id, episodeId: e.id } } });
      if (h && !h.completed && h.positionSeconds > 5) resumeAtSeconds = h.positionSeconds;
    }

    return {
      episode: {
        ...toEpisodeSummary(e),
        dramaId: e.dramaId,
        dramaSlug: e.season.drama.slug,
        dramaTitle: e.season.drama.title,
        seasonNumber: e.season.seasonNumber,
      },
      sources: e.sources.flatMap((s) => {
        if (s.sourceType === "external" && s.sourceUrl) {
          return [{ id: s.id, url: s.sourceUrl, format: s.format, quality: s.quality, label: s.label }];
        }
        // Fuente propia: solo si el archivo está listo.
        if (s.mediaFile && s.mediaFile.asset.status === "ready") {
          return [{ id: s.id, url: fileUrl(s.mediaFile), format: s.format, quality: s.quality, label: s.label }];
        }
        return [];
      }),
      next: next ? { id: next.id, number: next.episodeNumber } : null,
      previous: prev ? { id: prev.id, number: prev.episodeNumber } : null,
      resumeAtSeconds,
    };
  });
};
