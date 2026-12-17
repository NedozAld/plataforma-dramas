import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { adBreakRequestBody, adBreakResultBody, clientPlatform, uuid } from "@tramia/contracts";

const adEventBody = z.object({
  events: z
    .array(
      z.object({
        id: uuid, // generado por el cliente: los reenvíos se descartan
        type: z.enum(["request", "filled", "impression", "start", "complete", "skip", "click", "no_fill", "error", "timeout", "blocked"]),
        placement: z.string().max(40),
        adUnitId: uuid.optional(),
        breakId: uuid.optional(),
        pageType: z.string().max(30).optional(),
        errorCode: z.string().max(60).optional(),
      }),
    )
    .min(1)
    .max(50),
  platform: clientPlatform.default("web"),
});

export const adsRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = app.ads;

  app.get("/config", { schema: { querystring: z.object({ platform: clientPlatform.default("web") }) } }, async (req) =>
    service.publicSlots(req.query.platform));

  app.post("/breaks", { schema: { body: adBreakRequestBody }, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) =>
    service.decide({ viewerKey: req.viewerKey, userId: req.auth?.user.id ?? null, nextEpisodeId: req.body.nextEpisodeId, platform: req.body.platform }));

  app.post("/breaks/:id/result", { schema: { params: z.object({ id: uuid }), body: adBreakResultBody } }, async (req) =>
    service.result(req.viewerKey, req.params.id, req.body.status, req.body.adUnitId));

  // Eventos internos que informa el SDK del proveedor en el cliente. No son impresiones facturables.
  app.post("/events", { schema: { body: adEventBody }, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req) => {
    const placements = new Map((await app.prisma.adPlacement.findMany()).map((p) => [p.key, p.id]));
    const unitIds = [...new Set(req.body.events.flatMap((e) => (e.adUnitId ? [e.adUnitId] : [])))];
    const units = new Map(
      (await app.prisma.adUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, providerId: true } })).map((u) => [u.id, u.providerId]),
    );
    const data = req.body.events.flatMap((e) => {
      const placementId = placements.get(e.placement);
      if (!placementId) return [];
      return [{
        id: e.id,
        adBreakId: e.breakId ?? null,
        placementId,
        adUnitId: e.adUnitId && units.has(e.adUnitId) ? e.adUnitId : null,
        providerId: e.adUnitId ? (units.get(e.adUnitId) ?? null) : null,
        platform: req.body.platform,
        eventType: e.type,
        viewerKey: req.viewerKey,
        userId: req.auth?.user.id ?? null,
        pageType: e.pageType ?? null,
        errorCode: e.errorCode ?? null,
      }];
    });
    const r = await app.prisma.adEvent.createMany({ data, skipDuplicates: true });
    return { accepted: r.count, requestId: randomUUID() };
  });
};
