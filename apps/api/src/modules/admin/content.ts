// Panel: dramas, temporadas, capítulos, fuentes de vídeo y destacados.
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { dramaInput, episodeInput, paginationQuery, seasonInput, uuid, videoSourceInput } from "@tramia/contracts";
import type { Prisma } from "@tramia/db";
import { audit } from "../../lib/audit.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { skipTake } from "../../lib/pagination.ts";
import { requirePermission } from "../../plugins/auth.ts";
import { assetInclude, imageRef } from "../catalog/mappers.ts";

type Tx = Prisma.TransactionClient;
const idParams = z.object({ id: uuid });

/** Recalcula el número de capítulos publicados visibles de un drama. */
async function refreshEpisodeCount(tx: Tx, dramaId: string) {
  const count = await tx.episode.count({ where: { dramaId, status: "published", season: { status: "published" } } });
  await tx.drama.update({ where: { id: dramaId }, data: { publishedEpisodeCount: count } });
  return count;
}

/** Hosts autorizados para fuentes externas (settings → video.external_hosts). */
async function allowedHosts(tx: Tx): Promise<string[]> {
  const s = await tx.setting.findUnique({ where: { key: "video.external_hosts" } });
  return Array.isArray(s?.value) ? (s.value as string[]).map((h) => h.toLowerCase()) : [];
}

function hostAllowed(url: string, hosts: string[]) {
  const host = new URL(url).hostname.toLowerCase();
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

export const contentRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;

  // ───────── Dramas ─────────

  app.get("/dramas", {
    preHandler: requirePermission("drama.update"),
    schema: { querystring: paginationQuery.extend({ q: z.string().max(100).optional(), status: z.enum(["draft", "published", "archived"]).optional() }) },
  }, async (req) => {
    const { q, status, page, pageSize } = req.query;
    const where: Prisma.DramaWhereInput = {
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      db.drama.count({ where }),
      db.drama.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        include: { images: { where: { kind: "poster" }, include: { asset: { include: assetInclude } } }, _count: { select: { seasons: true } } },
        ...skipTake(page, pageSize),
      }),
    ]);
    return {
      items: rows.map((d) => ({
        id: d.id, slug: d.slug, title: d.title, status: d.status, publishedEpisodeCount: d.publishedEpisodeCount,
        seasonCount: d._count.seasons, updatedAt: d.updatedAt, rightsHolder: d.rightsHolder,
        poster: imageRef(d.images[0]?.asset),
      })),
      page, pageSize, total,
    };
  });

  async function dramaDetail(id: string) {
    const d = await db.drama.findUnique({
      where: { id },
      include: {
        genres: { include: { genre: true } },
        categories: { include: { category: true } },
        images: { include: { asset: { include: assetInclude } }, orderBy: [{ kind: "asc" }, { position: "asc" }] },
        seasons: {
          orderBy: { sortOrder: "asc" },
          include: {
            episodes: {
              orderBy: { episodeNumber: "asc" },
              include: { _count: { select: { sources: { where: { isActive: true } } } } },
            },
          },
        },
      },
    });
    if (!d) throw notFound("Drama");
    const { searchVector: _sv, ...rest } = d as typeof d & { searchVector?: unknown };
    return {
      ...rest,
      genres: d.genres.map((g) => ({ id: g.genreId, slug: g.genre.slug, name: g.genre.name, isPrimary: g.isPrimary })),
      categories: d.categories.map((c) => ({ id: c.categoryId, slug: c.category.slug, name: c.category.name })),
      images: d.images.map((i) => ({ id: i.id, kind: i.kind, position: i.position, altText: i.altText, assetId: i.assetId, image: imageRef(i.asset) })),
      seasons: d.seasons.map((s) => ({
        ...s,
        episodes: s.episodes.map(({ _count, ...e }) => ({ ...e, activeSources: _count.sources })),
      })),
    };
  }

  app.get("/dramas/:id", { preHandler: requirePermission("drama.update"), schema: { params: idParams } }, async (req) => dramaDetail(req.params.id));

  function dramaData(input: z.infer<typeof dramaInput>) {
    return {
      slug: input.slug,
      title: input.title,
      originalTitle: input.originalTitle ?? null,
      synopsis: input.synopsis,
      description: input.description ?? null,
      countryCode: input.countryCode ?? null,
      releaseYear: input.releaseYear ?? null,
      orientation: input.orientation,
      maturity: input.maturity,
      rightsHolder: input.rightsHolder ?? null,
      licenseReference: input.licenseReference ?? null,
      licenseExpiresAt: input.licenseExpiresAt ? new Date(input.licenseExpiresAt) : null,
    };
  }

  async function setTaxonomy(tx: Tx, dramaId: string, input: z.infer<typeof dramaInput>) {
    const genreIds = [...new Set(input.genreIds)];
    const primary = input.primaryGenreId && genreIds.includes(input.primaryGenreId) ? input.primaryGenreId : genreIds[0];
    await tx.dramaGenre.deleteMany({ where: { dramaId } });
    await tx.dramaGenre.createMany({ data: genreIds.map((genreId) => ({ dramaId, genreId, isPrimary: genreId === primary })) });
    await tx.dramaCategory.deleteMany({ where: { dramaId } });
    await tx.dramaCategory.createMany({ data: [...new Set(input.categoryIds)].map((categoryId) => ({ dramaId, categoryId })) });
  }

  app.post("/dramas", { preHandler: requirePermission("drama.create"), schema: { body: dramaInput } }, async (req, reply) => {
    const id = await db.$transaction(async (tx) => {
      if (await tx.dramaSlugHistory.findUnique({ where: { oldSlug: req.body.slug } })) throw conflict("Ese slug lo usó otro drama");
      const d = await tx.drama.create({ data: { ...dramaData(req.body), createdById: req.auth!.user.id, updatedById: req.auth!.user.id } });
      await setTaxonomy(tx, d.id, req.body);
      await audit(tx, req, "drama.create", "drama", d.id, null, req.body);
      return d.id;
    });
    return reply.code(201).send(await dramaDetail(id));
  });

  app.put("/dramas/:id", { preHandler: requirePermission("drama.update"), schema: { params: idParams, body: dramaInput } }, async (req) => {
    await db.$transaction(async (tx) => {
      const before = await tx.drama.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound("Drama");
      if (before.status === "published" && !req.body.rightsHolder) throw badRequest("Un drama publicado necesita titular de derechos");
      if (before.slug !== req.body.slug) {
        const taken = await tx.dramaSlugHistory.findUnique({ where: { oldSlug: req.body.slug } });
        if (taken && taken.dramaId !== before.id) throw conflict("Ese slug lo usó otro drama");
        if (taken) await tx.dramaSlugHistory.delete({ where: { oldSlug: req.body.slug } });
        // El slug anterior sigue funcionando con una redirección 301.
        await tx.dramaSlugHistory.upsert({ where: { oldSlug: before.slug }, create: { oldSlug: before.slug, dramaId: before.id }, update: { dramaId: before.id } });
      }
      await tx.drama.update({ where: { id: before.id }, data: { ...dramaData(req.body), updatedById: req.auth!.user.id } });
      await setTaxonomy(tx, before.id, req.body);
      await audit(tx, req, "drama.update", "drama", before.id, before, req.body);
    });
    return dramaDetail(req.params.id);
  });

  app.post("/dramas/:id/publish", { preHandler: requirePermission("drama.publish"), schema: { params: idParams } }, async (req) => {
    await db.$transaction(async (tx) => {
      const d = await tx.drama.findUnique({
        where: { id: req.params.id },
        include: { images: { where: { kind: "poster" }, include: { asset: true } }, _count: { select: { genres: true } } },
      });
      if (!d) throw notFound("Drama");
      const problems: string[] = [];
      if (!d.rightsHolder) problems.push("Falta el titular de derechos");
      if (d.licenseExpiresAt && d.licenseExpiresAt < new Date()) problems.push("La licencia ha caducado");
      if (!d.images.some((i) => i.asset.status === "ready")) problems.push("Falta el póster");
      if (d._count.genres === 0) problems.push("Falta al menos un género");
      const episodes = await tx.episode.count({ where: { dramaId: d.id, status: "published", season: { status: "published" } } });
      if (episodes === 0) problems.push("Falta al menos un capítulo publicado en una temporada publicada");
      if (problems.length) throw badRequest("No se puede publicar", problems);
      await tx.drama.update({ where: { id: d.id }, data: { status: "published", publishedAt: d.publishedAt ?? new Date(), archivedAt: null, updatedById: req.auth!.user.id } });
      await refreshEpisodeCount(tx, d.id);
      await audit(tx, req, "drama.publish", "drama", d.id);
    });
    return dramaDetail(req.params.id);
  });

  app.post("/dramas/:id/unpublish", { preHandler: requirePermission("drama.publish"), schema: { params: idParams } }, async (req) => {
    await db.$transaction(async (tx) => {
      await tx.drama.update({ where: { id: req.params.id }, data: { status: "draft", updatedById: req.auth!.user.id } });
      await audit(tx, req, "drama.unpublish", "drama", req.params.id);
    });
    return dramaDetail(req.params.id);
  });

  app.post("/dramas/:id/archive", { preHandler: requirePermission("drama.archive"), schema: { params: idParams } }, async (req) => {
    await db.$transaction(async (tx) => {
      await tx.drama.update({ where: { id: req.params.id }, data: { status: "archived", archivedAt: new Date(), updatedById: req.auth!.user.id } });
      await tx.featuredItem.deleteMany({ where: { dramaId: req.params.id } });
      await audit(tx, req, "drama.archive", "drama", req.params.id);
    });
    return dramaDetail(req.params.id);
  });

  // Imágenes del drama (póster, fondo, galería, promo) a partir de assets ya subidos.
  app.post("/dramas/:id/images", {
    preHandler: requirePermission("drama.update"),
    schema: { params: idParams, body: z.object({ assetId: uuid, kind: z.enum(["poster", "backdrop", "gallery", "promo"]), altText: z.string().max(200).nullish() }) },
  }, async (req) => {
    await db.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.findUnique({ where: { id: req.body.assetId } });
      if (!asset || asset.kind !== "image" || asset.status !== "ready") throw badRequest("La imagen no existe o no está lista");
      // Póster y fondo son únicos: se sustituye el anterior.
      if (req.body.kind === "poster" || req.body.kind === "backdrop") {
        await tx.dramaImage.deleteMany({ where: { dramaId: req.params.id, kind: req.body.kind } });
      }
      const position = await tx.dramaImage.count({ where: { dramaId: req.params.id, kind: req.body.kind } });
      await tx.dramaImage.upsert({
        where: { dramaId_assetId: { dramaId: req.params.id, assetId: asset.id } },
        create: { dramaId: req.params.id, assetId: asset.id, kind: req.body.kind, position, altText: req.body.altText ?? null },
        update: { kind: req.body.kind, altText: req.body.altText ?? null },
      });
      await audit(tx, req, "drama.image.set", "drama", req.params.id, null, req.body);
    });
    return dramaDetail(req.params.id);
  });

  app.delete("/dramas/:id/images/:imageId", {
    preHandler: requirePermission("drama.update"),
    schema: { params: z.object({ id: uuid, imageId: uuid }) },
  }, async (req) => {
    await db.$transaction(async (tx) => {
      const img = await tx.dramaImage.findFirst({ where: { id: req.params.imageId, dramaId: req.params.id } });
      if (!img) throw notFound("Imagen");
      const drama = await tx.drama.findUniqueOrThrow({ where: { id: req.params.id } });
      if (img.kind === "poster" && drama.status === "published") throw badRequest("Un drama publicado necesita póster: sustitúyelo en vez de quitarlo");
      await tx.dramaImage.delete({ where: { id: img.id } });
      await audit(tx, req, "drama.image.remove", "drama", req.params.id, img);
    });
    return dramaDetail(req.params.id);
  });

  // ───────── Temporadas ─────────

  app.post("/dramas/:id/seasons", { preHandler: requirePermission("season.manage"), schema: { params: idParams, body: seasonInput } }, async (req, reply) => {
    const season = await db.$transaction(async (tx) => {
      const max = await tx.season.aggregate({ where: { dramaId: req.params.id }, _max: { sortOrder: true } });
      const s = await tx.season.create({
        data: { dramaId: req.params.id, seasonNumber: req.body.seasonNumber, title: req.body.title ?? null, synopsis: req.body.synopsis ?? null, sortOrder: (max._max.sortOrder ?? 0) + 1 },
      });
      await audit(tx, req, "season.create", "season", s.id, null, req.body);
      return s;
    });
    return reply.code(201).send(season);
  });

  app.put("/seasons/:id", { preHandler: requirePermission("season.manage"), schema: { params: idParams, body: seasonInput } }, async (req) =>
    db.$transaction(async (tx) => {
      const before = await tx.season.findUniqueOrThrow({ where: { id: req.params.id } });
      const s = await tx.season.update({ where: { id: before.id }, data: { seasonNumber: req.body.seasonNumber, title: req.body.title ?? null, synopsis: req.body.synopsis ?? null } });
      await audit(tx, req, "season.update", "season", s.id, before, req.body);
      return s;
    }));

  app.post("/seasons/:id/:action", {
    preHandler: requirePermission("season.manage"),
    schema: { params: z.object({ id: uuid, action: z.enum(["publish", "unpublish"]) }) },
  }, async (req) =>
    db.$transaction(async (tx) => {
      const publish = req.params.action === "publish";
      const s = await tx.season.update({
        where: { id: req.params.id },
        data: publish ? { status: "published", publishedAt: new Date() } : { status: "draft" },
      });
      const count = await refreshEpisodeCount(tx, s.dramaId);
      const drama = await tx.drama.findUniqueOrThrow({ where: { id: s.dramaId } });
      if (!publish && drama.status === "published" && count === 0) throw badRequest("Es la última temporada con capítulos de un drama publicado: despublica primero el drama");
      await audit(tx, req, `season.${req.params.action}`, "season", s.id);
      return s;
    }));

  // Reordenar: el único (drama_id, sort_order) es diferible, así que se puede intercambiar en una transacción.
  app.put("/dramas/:id/seasons/order", {
    preHandler: requirePermission("season.manage"),
    schema: { params: idParams, body: z.object({ seasonIds: z.array(uuid).min(1).max(200) }) },
  }, async (req) => {
    await db.$transaction(async (tx) => {
      const seasons = await tx.season.findMany({ where: { dramaId: req.params.id }, select: { id: true } });
      const ids = new Set(seasons.map((s) => s.id));
      if (seasons.length !== req.body.seasonIds.length || !req.body.seasonIds.every((id) => ids.has(id))) throw badRequest("La lista debe contener todas las temporadas del drama");
      for (const [i, id] of req.body.seasonIds.entries()) await tx.season.update({ where: { id }, data: { sortOrder: i + 1 } });
      await audit(tx, req, "season.reorder", "drama", req.params.id, null, req.body);
    });
    return dramaDetail(req.params.id);
  });

  app.delete("/seasons/:id", { preHandler: requirePermission("season.manage"), schema: { params: idParams } }, async (req) =>
    db.$transaction(async (tx) => {
      const s = await tx.season.findUniqueOrThrow({ where: { id: req.params.id }, include: { _count: { select: { episodes: true } } } });
      if (s._count.episodes > 0) throw badRequest("Solo se pueden borrar temporadas sin capítulos");
      await tx.season.delete({ where: { id: s.id } });
      await audit(tx, req, "season.delete", "season", s.id, s);
      return { ok: true };
    }));

  // ───────── Capítulos ─────────

  app.post("/seasons/:id/episodes", { preHandler: requirePermission("episode.create"), schema: { params: idParams, body: episodeInput } }, async (req, reply) => {
    const e = await db.$transaction(async (tx) => {
      const season = await tx.season.findUnique({ where: { id: req.params.id } });
      if (!season) throw notFound("Temporada");
      const ep = await tx.episode.create({
        data: {
          seasonId: season.id,
          dramaId: season.dramaId,
          episodeNumber: req.body.episodeNumber,
          title: req.body.title ?? null,
          synopsis: req.body.synopsis ?? null,
          durationSeconds: req.body.durationSeconds ?? null,
          thumbnailAssetId: req.body.thumbnailAssetId ?? null,
          createdById: req.auth!.user.id,
          updatedById: req.auth!.user.id,
        },
      });
      await audit(tx, req, "episode.create", "episode", ep.id, null, req.body);
      return ep;
    });
    return reply.code(201).send(e);
  });

  async function episodeDetail(id: string) {
    const e = await db.episode.findUnique({
      where: { id },
      include: {
        season: { include: { drama: { select: { id: true, title: true, slug: true, status: true } } } },
        thumbnail: { include: assetInclude },
        sources: { orderBy: { priority: "asc" }, include: { mediaFile: { include: { asset: true } } } },
      },
    });
    if (!e) throw notFound("Capítulo");
    return {
      ...e,
      thumbnail: imageRef(e.thumbnail),
      sources: e.sources.map((s) => ({
        id: s.id, sourceType: s.sourceType, provider: s.provider, sourceUrl: s.sourceUrl, mediaFileId: s.mediaFileId,
        format: s.format, quality: s.quality, label: s.label, isActive: s.isActive, priority: s.priority,
        lastErrorAt: s.lastErrorAt, assetStatus: s.mediaFile?.asset.status ?? null, assetId: s.mediaFile?.assetId ?? null,
      })),
    };
  }

  app.get("/episodes/:id", { preHandler: requirePermission("episode.update"), schema: { params: idParams } }, async (req) => episodeDetail(req.params.id));

  app.put("/episodes/:id", { preHandler: requirePermission("episode.update"), schema: { params: idParams, body: episodeInput } }, async (req) => {
    await db.$transaction(async (tx) => {
      const before = await tx.episode.findUniqueOrThrow({ where: { id: req.params.id } });
      if (before.status === "published" && !req.body.durationSeconds) throw badRequest("Un capítulo publicado necesita duración");
      await tx.episode.update({
        where: { id: before.id },
        data: {
          episodeNumber: req.body.episodeNumber,
          title: req.body.title ?? null,
          synopsis: req.body.synopsis ?? null,
          durationSeconds: req.body.durationSeconds ?? null,
          thumbnailAssetId: req.body.thumbnailAssetId ?? null,
          updatedById: req.auth!.user.id,
        },
      });
      await audit(tx, req, "episode.update", "episode", before.id, before, req.body);
    });
    return episodeDetail(req.params.id);
  });

  app.post("/episodes/:id/publish", { preHandler: requirePermission("episode.publish"), schema: { params: idParams } }, async (req) => {
    await db.$transaction(async (tx) => {
      const e = await tx.episode.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { sources: { where: { isActive: true }, include: { mediaFile: { include: { asset: true } } } } },
      });
      const problems: string[] = [];
      if (!e.durationSeconds) problems.push("Falta la duración");
      const playable = e.sources.filter((s) => s.sourceType === "external" || s.mediaFile?.asset.status === "ready");
      if (playable.length === 0) problems.push("Falta al menos una fuente activa lista para reproducir");
      if (problems.length) throw badRequest("No se puede publicar", problems);
      await tx.episode.update({ where: { id: e.id }, data: { status: "published", publishedAt: e.publishedAt ?? new Date(), updatedById: req.auth!.user.id } });
      await refreshEpisodeCount(tx, e.dramaId);
      await audit(tx, req, "episode.publish", "episode", e.id);
    });
    return episodeDetail(req.params.id);
  });

  app.post("/episodes/:id/unpublish", { preHandler: requirePermission("episode.publish"), schema: { params: idParams } }, async (req) => {
    await db.$transaction(async (tx) => {
      const e = await tx.episode.update({ where: { id: req.params.id }, data: { status: "draft", updatedById: req.auth!.user.id } });
      const count = await refreshEpisodeCount(tx, e.dramaId);
      const drama = await tx.drama.findUniqueOrThrow({ where: { id: e.dramaId } });
      if (drama.status === "published" && count === 0) throw badRequest("Es el último capítulo publicado: despublica primero el drama");
      await audit(tx, req, "episode.unpublish", "episode", e.id);
    });
    return episodeDetail(req.params.id);
  });

  app.delete("/episodes/:id", { preHandler: requirePermission("episode.update"), schema: { params: idParams } }, async (req) =>
    db.$transaction(async (tx) => {
      const e = await tx.episode.findUniqueOrThrow({ where: { id: req.params.id } });
      if (e.status === "published") throw badRequest("Despublica el capítulo antes de borrarlo");
      await tx.episode.delete({ where: { id: e.id } });
      await audit(tx, req, "episode.delete", "episode", e.id, e);
      return { ok: true };
    }));

  // ───────── Fuentes de vídeo ─────────

  app.post("/episodes/:id/sources", { preHandler: requirePermission("source.manage"), schema: { params: idParams, body: videoSourceInput } }, async (req, reply) => {
    await db.$transaction(async (tx) => {
      const e = await tx.episode.findUnique({ where: { id: req.params.id } });
      if (!e) throw notFound("Capítulo");
      const max = await tx.videoSource.aggregate({ where: { episodeId: e.id }, _max: { priority: true } });
      const priority = (max._max.priority ?? 0) + 1;
      const b = req.body;
      if (b.sourceType === "external") {
        const hosts = await allowedHosts(tx);
        if (!hostAllowed(b.sourceUrl, hosts)) {
          throw badRequest(`El host ${new URL(b.sourceUrl).hostname} no está autorizado. Añádelo en Configuración → Hosts de vídeo externos.`);
        }
        const s = await tx.videoSource.create({
          data: { episodeId: e.id, sourceType: "external", provider: b.provider, sourceUrl: b.sourceUrl, format: b.format, quality: b.quality, label: b.label ?? null, isActive: b.isActive, priority, createdById: req.auth!.user.id, updatedById: req.auth!.user.id },
        });
        await audit(tx, req, "source.create", "video_source", s.id, null, b);
      } else {
        const file = await tx.mediaFile.findUnique({ where: { id: b.mediaFileId }, include: { asset: true } });
        if (!file || file.asset.kind !== "video") throw badRequest("El archivo de vídeo no existe");
        if (!(file.role === "hls_master" || (file.role === "original" && file.format === "mp4"))) throw badRequest("Usa la versión HLS del vídeo");
        const s = await tx.videoSource.create({
          data: { episodeId: e.id, sourceType: "own", provider: "own", mediaFileId: file.id, format: b.format, quality: b.quality, label: b.label ?? null, isActive: b.isActive, priority, createdById: req.auth!.user.id, updatedById: req.auth!.user.id },
        });
        // La duración del capítulo se toma del vídeo si aún no la tiene.
        if (!e.durationSeconds && file.asset.durationSeconds) {
          await tx.episode.update({ where: { id: e.id }, data: { durationSeconds: Math.round(Number(file.asset.durationSeconds)) } });
        }
        await audit(tx, req, "source.create", "video_source", s.id, null, b);
      }
    });
    return reply.code(201).send(await episodeDetail(req.params.id));
  });

  app.patch("/sources/:id", {
    preHandler: requirePermission("source.manage"),
    schema: { params: idParams, body: z.object({ isActive: z.boolean().optional(), label: z.string().max(40).nullish(), quality: z.enum(["auto", "2160p", "1080p", "720p", "540p", "480p", "360p"]).optional() }) },
  }, async (req) => {
    const episodeId = await db.$transaction(async (tx) => {
      const before = await tx.videoSource.findUniqueOrThrow({ where: { id: req.params.id }, include: { episode: true } });
      if (req.body.isActive === false && before.episode.status === "published") {
        const others = await tx.videoSource.count({ where: { episodeId: before.episodeId, isActive: true, id: { not: before.id } } });
        if (others === 0) throw badRequest("Es la última fuente activa de un capítulo publicado: despublícalo primero");
      }
      await tx.videoSource.update({ where: { id: before.id }, data: { ...req.body, updatedById: req.auth!.user.id } });
      await audit(tx, req, "source.update", "video_source", before.id, before, req.body);
      return before.episodeId;
    });
    return episodeDetail(episodeId);
  });

  app.put("/episodes/:id/sources/order", {
    preHandler: requirePermission("source.manage"),
    schema: { params: idParams, body: z.object({ sourceIds: z.array(uuid).min(1).max(50) }) },
  }, async (req) => {
    await db.$transaction(async (tx) => {
      const sources = await tx.videoSource.findMany({ where: { episodeId: req.params.id }, select: { id: true } });
      const ids = new Set(sources.map((s) => s.id));
      if (sources.length !== req.body.sourceIds.length || !req.body.sourceIds.every((id) => ids.has(id))) throw badRequest("La lista debe contener todas las fuentes del capítulo");
      for (const [i, id] of req.body.sourceIds.entries()) await tx.videoSource.update({ where: { id }, data: { priority: i + 1 } });
      await audit(tx, req, "source.reorder", "episode", req.params.id, null, req.body);
    });
    return episodeDetail(req.params.id);
  });

  app.delete("/sources/:id", { preHandler: requirePermission("source.manage"), schema: { params: idParams } }, async (req) => {
    const episodeId = await db.$transaction(async (tx) => {
      const s = await tx.videoSource.findUniqueOrThrow({ where: { id: req.params.id }, include: { episode: true } });
      if (s.episode.status === "published" && s.isActive) {
        const others = await tx.videoSource.count({ where: { episodeId: s.episodeId, isActive: true, id: { not: s.id } } });
        if (others === 0) throw badRequest("Es la última fuente activa de un capítulo publicado");
      }
      await tx.videoSource.delete({ where: { id: s.id } });
      await audit(tx, req, "source.delete", "video_source", s.id, s);
      return s.episodeId;
    });
    return episodeDetail(episodeId);
  });

  // ───────── Destacados ─────────

  app.get("/featured", { preHandler: requirePermission("drama.feature") }, async () =>
    db.featuredItem.findMany({ orderBy: [{ placement: "asc" }, { position: "asc" }], include: { drama: { select: { id: true, title: true, slug: true, status: true } } } }));

  app.post("/featured", {
    preHandler: requirePermission("drama.feature"),
    schema: { body: z.object({ dramaId: uuid, placement: z.string().regex(/^[a-z_]+$/).max(40).default("home_hero"), position: z.number().int().min(0).default(0), endsAt: z.iso.datetime().nullish() }) },
  }, async (req, reply) => {
    const f = await db.$transaction(async (tx) => {
      const d = await tx.drama.findUnique({ where: { id: req.body.dramaId } });
      if (!d || d.status !== "published") throw badRequest("Solo se destacan dramas publicados");
      const item = await tx.featuredItem.upsert({
        where: { placement_dramaId: { placement: req.body.placement, dramaId: d.id } },
        create: { placement: req.body.placement, dramaId: d.id, position: req.body.position, endsAt: req.body.endsAt ? new Date(req.body.endsAt) : null, createdById: req.auth!.user.id },
        update: { position: req.body.position, endsAt: req.body.endsAt ? new Date(req.body.endsAt) : null },
      });
      await audit(tx, req, "featured.set", "featured_item", item.id, null, req.body);
      return item;
    });
    return reply.code(201).send(f);
  });

  app.delete("/featured/:id", { preHandler: requirePermission("drama.feature"), schema: { params: idParams } }, async (req) =>
    db.$transaction(async (tx) => {
      const f = await tx.featuredItem.delete({ where: { id: req.params.id } });
      await audit(tx, req, "featured.remove", "featured_item", f.id, f);
      return { ok: true };
    }));
};
