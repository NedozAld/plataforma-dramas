import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { heartbeatBody, playbackEventBody, startPlaybackBody, uuid } from "@tramia/contracts";
import { notFound } from "../../lib/errors.ts";

export const playbackRoutes: FastifyPluginAsyncZod = async (app) => {
  const params = z.object({ id: uuid });
  const limit = { rateLimit: { max: 120, timeWindow: "1 minute" } };

  app.post("/sessions", { schema: { body: startPlaybackBody }, config: limit }, async (req, reply) => {
    const r = await app.playback.start({ ...req.body, viewerKey: req.viewerKey, userId: req.auth?.user.id ?? null });
    if (!r) throw notFound("Capítulo");
    return reply.code(201).send(r);
  });

  app.post("/sessions/:id/heartbeat", { schema: { params, body: heartbeatBody }, config: limit }, async (req) => {
    const r = await app.playback.heartbeat(req.params.id, req.viewerKey, req.body.positionSeconds, req.body.watchedDeltaSeconds);
    if (!r) throw notFound("Reproducción");
    return r;
  });

  app.post("/sessions/:id/events", { schema: { params, body: playbackEventBody }, config: limit }, async (req) => {
    const r = await app.playback.event(req.params.id, req.viewerKey, req.body.type, req.body);
    if (!r) throw notFound("Reproducción");
    return r;
  });
};
