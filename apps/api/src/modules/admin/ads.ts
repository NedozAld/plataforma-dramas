// Panel «Gestión de publicidad» (docs/07 §7.6).
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { adPlacementInput, adProviderInput, adSettingsInput, adUnitInput, uuid } from "@tramia/contracts";
import type { Prisma } from "@tramia/db";
import { audit } from "../../lib/audit.ts";
import { badRequest, notFound } from "../../lib/errors.ts";
import { requirePermission } from "../../plugins/auth.ts";

// Formatos con riesgo de política o de mala experiencia: no se aceptan en el modelo.
const FORBIDDEN_UNIT_HINTS = /popunder|pop-under|onclick|social.?bar|in-?page.?push|smartlink|direct.?link/i;

export const adsAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;
  const view = requirePermission("ads.view");
  const manage = requirePermission("ads.manage");

  app.get("/ads/overview", { preHandler: view }, async () => {
    const [settings, providers, placements, units] = await Promise.all([
      db.adSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
      db.adProvider.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { units: true } } } }),
      db.adPlacement.findMany({ orderBy: { id: "asc" }, include: { units: { orderBy: { priority: "asc" }, include: { adUnit: { include: { provider: true } } } } } }),
      db.adUnit.findMany({ orderBy: { createdAt: "desc" }, include: { provider: true } }),
    ]);
    return {
      settings,
      providers: providers.map((p) => ({ ...p, units: p._count.units })),
      placements: placements.map((p) => ({
        ...p,
        units: p.units.map((u) => ({ adUnitId: u.adUnitId, priority: u.priority, isActive: u.isActive, name: u.adUnit.name, format: u.adUnit.format, provider: u.adUnit.provider.name, providerStatus: u.adUnit.provider.status })),
      })),
      units: units.map((u) => ({ ...u, provider: { id: u.provider.id, key: u.provider.key, name: u.provider.name, status: u.provider.status } })),
    };
  });

  app.put("/ads/settings", { preHandler: manage, schema: { body: adSettingsInput } }, async (req) => {
    const row = await db.$transaction(async (tx) => {
      if (req.body.adsEnabled) {
        // No se activa la publicidad sin inventario real de un proveedor aprobado.
        const ready = await tx.adPlacementUnit.count({
          where: { isActive: true, placement: { isActive: true }, adUnit: { isActive: true, provider: { status: "approved" } } },
        });
        if (ready === 0) throw badRequest("Activa antes al menos una ubicación con unidades de un proveedor aprobado");
      }
      const before = await tx.adSetting.findUnique({ where: { id: 1 } });
      const s = await tx.adSetting.upsert({ where: { id: 1 }, create: { id: 1, ...req.body, updatedById: req.auth!.user.id }, update: { ...req.body, updatedById: req.auth!.user.id } });
      await audit(tx, req, "ads.settings.update", "ad_settings", 1, before, req.body);
      return s;
    });
    await app.ads.invalidateSettings();
    return row;
  });

  app.post("/ads/providers", { preHandler: manage, schema: { body: adProviderInput } }, async (req, reply) =>
    reply.code(201).send(await db.$transaction(async (tx) => {
      const p = await tx.adProvider.create({ data: { ...req.body, publicConfig: req.body.publicConfig as Prisma.InputJsonValue, credentialsRef: req.body.credentialsRef ?? null, notes: req.body.notes ?? null } });
      await audit(tx, req, "ads.provider.create", "ad_provider", p.id, null, req.body);
      return p;
    })));

  app.put("/ads/providers/:id", { preHandler: manage, schema: { params: z.object({ id: z.coerce.number().int() }), body: adProviderInput } }, async (req) => {
    const p = await db.$transaction(async (tx) => {
      const before = await tx.adProvider.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound("Proveedor");
      const p = await tx.adProvider.update({ where: { id: before.id }, data: { ...req.body, publicConfig: req.body.publicConfig as Prisma.InputJsonValue, credentialsRef: req.body.credentialsRef ?? null, notes: req.body.notes ?? null } });
      await audit(tx, req, "ads.provider.update", "ad_provider", p.id, before, req.body);
      return p;
    });
    await app.ads.invalidateSettings();
    return p;
  });

  app.post("/ads/units", { preHandler: manage, schema: { body: adUnitInput } }, async (req, reply) => {
    if (FORBIDDEN_UNIT_HINTS.test(`${req.body.key} ${req.body.name} ${req.body.unitRef}`)) {
      throw badRequest("Ese tipo de formato (popunder, social bar, push, smartlink...) no está permitido en la plataforma");
    }
    if (req.body.format === "vast_preroll" && !/^https:\/\//.test(req.body.unitRef)) throw badRequest("Un tag VAST debe ser una URL https");
    return reply.code(201).send(await db.$transaction(async (tx) => {
      const u = await tx.adUnit.create({ data: req.body });
      await audit(tx, req, "ads.unit.create", "ad_unit", u.id, null, req.body);
      return u;
    }));
  });

  app.put("/ads/units/:id", { preHandler: manage, schema: { params: z.object({ id: uuid }), body: adUnitInput } }, async (req) => {
    if (FORBIDDEN_UNIT_HINTS.test(`${req.body.key} ${req.body.name} ${req.body.unitRef}`)) throw badRequest("Formato no permitido");
    return db.$transaction(async (tx) => {
      const before = await tx.adUnit.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound("Unidad");
      const u = await tx.adUnit.update({ where: { id: before.id }, data: req.body });
      await audit(tx, req, "ads.unit.update", "ad_unit", u.id, before, req.body);
      return u;
    });
  });

  app.put("/ads/placements/:key", { preHandler: manage, schema: { params: z.object({ key: z.string().max(40) }), body: adPlacementInput } }, async (req) => {
    const r = await db.$transaction(async (tx) => {
      const p = await tx.adPlacement.findUnique({ where: { key: req.params.key } });
      if (!p) throw notFound("Ubicación");
      const units = await tx.adUnit.findMany({ where: { id: { in: req.body.units.map((u) => u.adUnitId) } } });
      for (const u of units) {
        if (!p.allowedFormats.includes(u.format)) throw badRequest(`La unidad «${u.name}» (${u.format}) no es válida en «${p.name}»`);
      }
      if (units.length !== req.body.units.length) throw badRequest("Alguna unidad no existe");
      await tx.adPlacementUnit.deleteMany({ where: { placementId: p.id } });
      await tx.adPlacementUnit.createMany({ data: req.body.units.map((u) => ({ placementId: p.id, adUnitId: u.adUnitId, priority: u.priority, isActive: u.isActive })) });
      await tx.adPlacement.update({ where: { id: p.id }, data: { isActive: req.body.isActive } });
      await audit(tx, req, "ads.placement.update", "ad_placement", p.id, null, req.body);
      return { ok: true };
    });
    return r;
  });

  // Estadísticas internas (lo que informó el SDK) frente a oficiales (informes del proveedor).
  app.get("/ads/stats", { preHandler: view, schema: { querystring: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) } }, async (req) => {
    const days = req.query.days;
    const internal = await db.$queryRaw<{ day: Date; breaks_issued: bigint; breaks_completed: bigint; requests: bigint; fills: bigint; impressions: bigint; clicks: bigint; errors: bigint; no_fills: bigint }[]>`
      SELECT day, sum(breaks_issued) breaks_issued, sum(breaks_completed) breaks_completed, sum(requests) requests,
             sum(fills) fills, sum(impressions) impressions, sum(clicks) clicks, sum(errors) errors, sum(no_fills) no_fills
      FROM daily_ad_statistics WHERE day >= current_date - ${days}::int GROUP BY day ORDER BY day`;
    const official = await db.$queryRaw<{ day: Date; impressions: bigint; clicks: bigint; revenue: string; currency: string }[]>`
      SELECT day, sum(impressions) impressions, sum(clicks) clicks, sum(revenue)::text revenue, currency
      FROM ad_provider_reports WHERE day >= current_date - ${days}::int GROUP BY day, currency ORDER BY day`;
    const breaks = await db.$queryRaw<{ status: string; n: bigint }[]>`
      SELECT status::text, count(*) n FROM ad_breaks WHERE created_at >= now() - make_interval(days => ${days}::int) GROUP BY status`;
    const num = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v]));
    return { internal: internal.map(num), official: official.map(num), breaks: breaks.map(num) };
  });
};
