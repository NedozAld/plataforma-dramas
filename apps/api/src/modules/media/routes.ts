import path from "node:path";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { paginationQuery, uuid } from "@tramia/contracts";
import { audit } from "../../lib/audit.ts";
import { badRequest, notFound } from "../../lib/errors.ts";
import { skipTake } from "../../lib/pagination.ts";
import { requirePermission } from "../../plugins/auth.ts";
import { fileUrl } from "../catalog/mappers.ts";
import { enqueueTranscode } from "./queue.ts";

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif" };
const VIDEO_TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/x-matroska": ".mkv" };

export const mediaRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.prisma;

  async function storageProvider() {
    const p = await db.storageProvider.findUnique({ where: { key: app.storage.providerKey } });
    if (!p) throw new Error(`Falta el proveedor de almacenamiento «${app.storage.providerKey}» (ejecuta el seed).`);
    return p;
  }

  app.post("/upload", { preHandler: requirePermission("media.upload") }, async (req, reply) => {
    const part = await req.file();
    if (!part) throw badRequest("Falta el archivo");
    const isImage = part.mimetype in IMAGE_TYPES;
    const isVideo = part.mimetype in VIDEO_TYPES;
    if (!isImage && !isVideo) throw badRequest(`Tipo de archivo no permitido: ${part.mimetype}`);

    const provider = await storageProvider();
    const asset = await db.mediaAsset.create({
      data: {
        kind: isImage ? "image" : "video",
        status: "pending_upload",
        originalFilename: path.basename(part.filename).slice(0, 255),
        uploadedById: req.auth!.user.id,
      },
    });
    const ext = (isImage ? IMAGE_TYPES : VIDEO_TYPES)[part.mimetype]!;
    const objectKey = `${isImage ? "images" : "videos"}/${asset.id}/original${ext}`;
    try {
      const { sizeBytes } = await app.storage.put(objectKey, part.file);
      if (part.file.truncated) throw badRequest("El archivo supera el tamaño máximo");
      await db.mediaFile.create({
        data: {
          assetId: asset.id,
          storageProviderId: provider.id,
          role: "original",
          objectKey,
          mimeType: part.mimetype,
          format: ext.slice(1),
          sizeBytes: BigInt(sizeBytes),
          // Las imágenes se sirven tal cual; los vídeos originales nunca son públicos.
          isPublic: isImage,
        },
      });
    } catch (error) {
      await app.storage.remove(`${isImage ? "images" : "videos"}/${asset.id}`).catch(() => {});
      await db.mediaAsset.update({ where: { id: asset.id }, data: { status: "failed", errorMessage: String(error).slice(0, 500) } });
      throw error;
    }

    if (isImage) {
      await db.mediaAsset.update({ where: { id: asset.id }, data: { status: "ready", readyAt: new Date() } });
    } else {
      await db.mediaAsset.update({ where: { id: asset.id }, data: { status: "uploaded" } });
      await enqueueTranscode(app, asset.id, req.auth!.user.id);
    }
    await db.$transaction(async (tx) => audit(tx, req, "media.upload", "media_asset", asset.id, null, { objectKey, kind: asset.kind }));
    return reply.code(201).send(await describe(asset.id));
  });

  async function describe(id: string) {
    const a = await db.mediaAsset.findUnique({
      where: { id },
      include: { files: { include: { storage: true } }, jobs: { orderBy: { queuedAt: "desc" }, take: 3 } },
    });
    if (!a) throw notFound("Archivo");
    return {
      id: a.id,
      kind: a.kind,
      status: a.status,
      originalFilename: a.originalFilename,
      width: a.width,
      height: a.height,
      durationSeconds: a.durationSeconds ? Number(a.durationSeconds) : null,
      errorMessage: a.errorMessage,
      createdAt: a.createdAt,
      files: a.files.map((f) => ({
        id: f.id,
        role: f.role,
        format: f.format,
        height: f.height,
        sizeBytes: f.sizeBytes ? Number(f.sizeBytes) : null,
        url: f.isPublic ? fileUrl(f) : null,
      })),
      jobs: a.jobs.map((j) => ({ id: j.id, type: j.jobType, status: j.status, progress: j.progress, error: j.errorMessage })),
    };
  }

  app.get("/", {
    preHandler: requirePermission("media.manage"),
    schema: { querystring: paginationQuery.extend({ kind: z.enum(["image", "video"]).optional(), status: z.string().optional() }) },
  }, async (req) => {
    const where = { kind: req.query.kind, deletedAt: null, ...(req.query.status ? { status: req.query.status as never } : {}) };
    const [total, rows] = await Promise.all([
      db.mediaAsset.count({ where }),
      db.mediaAsset.findMany({ where, orderBy: { createdAt: "desc" }, select: { id: true }, ...skipTake(req.query.page, req.query.pageSize) }),
    ]);
    return { items: await Promise.all(rows.map((r) => describe(r.id))), page: req.query.page, pageSize: req.query.pageSize, total };
  });

  app.get("/:id", { preHandler: requirePermission("media.upload"), schema: { params: z.object({ id: uuid }) } }, async (req) => describe(req.params.id));

  app.post("/:id/retry", { preHandler: requirePermission("media.manage"), schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const a = await db.mediaAsset.findUnique({ where: { id: req.params.id } });
    if (!a || a.kind !== "video") throw notFound("Vídeo");
    if (a.status !== "failed") throw badRequest("Solo se reintentan vídeos con error");
    await db.mediaAsset.update({ where: { id: a.id }, data: { status: "uploaded", errorMessage: null } });
    await enqueueTranscode(app, a.id, req.auth!.user.id);
    return describe(a.id);
  });
};
